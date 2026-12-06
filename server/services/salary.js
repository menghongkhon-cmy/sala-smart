const mongoose = require('mongoose');
const Expense = require('../models/Expense');
const SalaryPayment = require('../models/SalaryPayment');
const User = require('../models/User');
const Counter = require('../models/Counter');

const PAYABLE_ROLES = ['teacher', 'admin', 'owner', 'accountant', 'staff'];
const SALARY_ALREADY_PAID_MESSAGE = 'គ្រូ ឬបុគ្គលិកនេះបានបើកប្រាក់ខែសម្រាប់ខែនេះរួចហើយ (Salary already paid for this month)';

function createHttpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

async function ensureSalaryReceiptCounter() {
  const latestPayment = await SalaryPayment.findOne({
    receiptNo: /^SAL-\d+$/,
  }).sort({ receiptNo: -1 }).select('receiptNo').lean();
  const latestSequence = latestPayment ? Number(latestPayment.receiptNo.slice(4)) : 0;
  if (!Number.isSafeInteger(latestSequence)) {
    throw new Error('Unable to determine the latest salary receipt number');
  }

  const filter = { _id: 'salary_receipt' };
  const update = { $max: { seq: latestSequence } };
  try {
    await Counter.updateOne(filter, update, { upsert: true });
  } catch (error) {
    if (error.code !== 11000) throw error;
    await Counter.updateOne(filter, update);
  }
}

async function getSalaryPayments(user) {
  if (!user.schoolId) {
    throw createHttpError(403, 'Your account is not assigned to a school');
  }

  const filter = { schoolId: user.schoolId };
  if (user.role === 'teacher') filter.teacherId = user._id;

  return SalaryPayment.find(filter)
    .populate('teacherId', 'name email role bankName bankAccountNumber')
    .populate('paidBy', 'name')
    .sort({ paidAt: -1 })
    .lean();
}

async function createSalaryPayment(user, body = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw createHttpError(400, 'Salary payment details are required');
  }
  const { teacherId, month, amountCents, method, note = '' } = body;
  if (!mongoose.Types.ObjectId.isValid(teacherId)) {
    throw createHttpError(400, 'A valid teacher or staff member is required');
  }
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month || '')) {
    throw createHttpError(400, 'Month must be a valid YYYY-MM value');
  }
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
    throw createHttpError(400, 'Salary amount must be a positive whole number of cents');
  }
  if (!['bank', 'cash', 'qr', 'acleda'].includes(method)) {
    throw createHttpError(400, 'Payment method must be bank, cash, qr, or acleda');
  }
  if (typeof note !== 'string' || note.length > 300) {
    throw createHttpError(400, 'Salary note must be 300 characters or fewer');
  }
  if (!user.schoolId) {
    throw createHttpError(403, 'Your account is not assigned to a school');
  }

  let session;
  let salaryPaymentId;
  try {
    await ensureSalaryReceiptCounter();
    session = await mongoose.startSession();
    await session.withTransaction(async () => {
      const recipient = await User.findOne({
        _id: teacherId,
        schoolId: user.schoolId,
        role: { $in: PAYABLE_ROLES },
        active: { $ne: false },
      }).session(session);
      if (!recipient) {
        throw createHttpError(404, 'Teacher or staff member not found in your school');
      }

      const existingPayment = await SalaryPayment.findOne({
        teacherId: recipient._id,
        month,
      }).select('_id').session(session);
      if (existingPayment) {
        throw createHttpError(400, SALARY_ALREADY_PAID_MESSAGE);
      }

      const counter = await Counter.findOneAndUpdate(
        { _id: 'salary_receipt' },
        { $inc: { seq: 1 } },
        { new: true, session }
      );
      if (!counter) throw new Error('Salary receipt counter was not initialized');
      const receiptNo = `SAL-${String(counter.seq).padStart(6, '0')}`;
      const paidAt = new Date();
      const [salaryPayment] = await SalaryPayment.create([{
        receiptNo,
        schoolId: user.schoolId,
        teacherId: recipient._id,
        recipientType: recipient.role === 'teacher' ? 'teacher' : 'staff',
        bankName: recipient.bankName || '',
        bankAccountNumber: recipient.bankAccountNumber || '',
        paidBy: user._id,
        month,
        amountCents,
        method,
        status: 'paid',
        note: note.trim(),
        paidAt,
      }], { session });
      const [expense] = await Expense.create([{
        category: 'salary',
        schoolId: user.schoolId,
        amountCents,
        date: paidAt,
        note: `${receiptNo} - ${recipient.name}${note.trim() ? `: ${note.trim()}` : ''}`.slice(0, 300),
        createdBy: user._id,
        salaryPaymentId: salaryPayment._id,
      }], { session });
      salaryPayment.expenseId = expense._id;
      await salaryPayment.save({ session });
      salaryPaymentId = salaryPayment._id;
    });

    const payment = await SalaryPayment.findById(salaryPaymentId)
      .populate('teacherId', 'name email role bankName bankAccountNumber')
      .populate('paidBy', 'name')
      .lean();
    if (!payment) throw new Error('Created salary payment could not be loaded');
    return { success: true, payment };
  } catch (error) {
    const duplicateTeacherMonth = error.code === 11000 && (
      (error.keyPattern?.teacherId && error.keyPattern?.month)
      || (error.keyValue?.teacherId && error.keyValue?.month)
      || error.message?.includes('teacherId_1_month_1')
    );
    if (duplicateTeacherMonth) {
      error.status = 400;
      error.message = SALARY_ALREADY_PAID_MESSAGE;
    }
    throw error;
  } finally {
    if (session) await session.endSession();
  }
}

async function createSalaryPaymentsBulk(user, body = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw createHttpError(400, 'Bulk salary payment details are required');
  }
  const { items, month, paymentMethod } = body;
  if (!Array.isArray(items) || items.length < 1 || items.length > 50) {
    throw createHttpError(400, 'Select between 1 and 50 teachers or staff members');
  }
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month || '')) {
    throw createHttpError(400, 'Month must be a valid YYYY-MM value');
  }
  if (!['bank', 'cash', 'qr', 'acleda'].includes(paymentMethod)) {
    throw createHttpError(400, 'Payment method must be bank, cash, qr, or acleda');
  }
  if (!user.schoolId) {
    throw createHttpError(403, 'Your account is not assigned to a school');
  }

  const seenTeacherIds = new Set();
  const normalizedItems = items.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw createHttpError(400, 'Each salary payment item must include a teacher or staff member');
    }
    if (!mongoose.Types.ObjectId.isValid(item.teacherId)) {
      throw createHttpError(400, 'A valid teacher or staff member is required for every item');
    }
    const teacherId = String(item.teacherId).toLowerCase();
    if (seenTeacherIds.has(teacherId)) {
      throw createHttpError(400, 'A teacher or staff member can only be selected once');
    }
    seenTeacherIds.add(teacherId);

    if (typeof item.amount !== 'number' || !Number.isFinite(item.amount) || item.amount <= 0) {
      throw createHttpError(400, 'Each salary amount must be a positive number');
    }
    const amountCents = Math.round(item.amount * 100);
    if (!Number.isSafeInteger(amountCents) || Math.abs(item.amount * 100 - amountCents) > 1e-7) {
      throw createHttpError(400, 'Each salary amount must have no more than two decimal places');
    }
    const note = item.note === undefined ? '' : item.note;
    if (typeof note !== 'string' || note.length > 300) {
      throw createHttpError(400, 'Salary note must be 300 characters or fewer');
    }
    return { teacherId, amountCents, note: note.trim() };
  });
  const totalAmountCents = normalizedItems.reduce((total, item) => total + item.amountCents, 0);
  if (!Number.isSafeInteger(totalAmountCents)) {
    throw createHttpError(400, 'Combined salary amount is too large');
  }

  let session;
  let paymentIds = [];
  try {
    await ensureSalaryReceiptCounter();
    session = await mongoose.startSession();
    await session.withTransaction(async () => {
      const teacherIds = normalizedItems.map(item => new mongoose.Types.ObjectId(item.teacherId));
      const recipients = await User.find({
        _id: { $in: teacherIds },
        schoolId: user.schoolId,
        role: { $in: PAYABLE_ROLES },
        active: { $ne: false },
      })
        .select('name role bankName bankAccountNumber')
        .session(session)
        .lean();
      const recipientsById = new Map(recipients.map(recipient => [String(recipient._id).toLowerCase(), recipient]));
      if (recipientsById.size !== normalizedItems.length) {
        throw createHttpError(404, 'One or more selected teachers or staff members are not available in your school');
      }

      const existingPayments = await SalaryPayment.find({
        teacherId: { $in: teacherIds },
        month,
      })
        .select('teacherId')
        .session(session)
        .lean();
      if (existingPayments.length) {
        throw createHttpError(400, SALARY_ALREADY_PAID_MESSAGE);
      }

      const counter = await Counter.findOneAndUpdate(
        { _id: 'salary_receipt' },
        { $inc: { seq: normalizedItems.length } },
        { new: true, session }
      );
      if (!counter) throw new Error('Salary receipt counter was not initialized');

      const firstSequence = counter.seq - normalizedItems.length + 1;
      const paidAt = new Date();
      const salaryPayments = [];
      const expenses = [];
      paymentIds = [];
      normalizedItems.forEach((item, index) => {
        const recipient = recipientsById.get(item.teacherId);
        const salaryPaymentId = new mongoose.Types.ObjectId();
        const expenseId = new mongoose.Types.ObjectId();
        const receiptNo = `SAL-${String(firstSequence + index).padStart(6, '0')}`;
        paymentIds.push(salaryPaymentId);
        salaryPayments.push({
          _id: salaryPaymentId,
          receiptNo,
          schoolId: user.schoolId,
          teacherId: recipient._id,
          recipientType: recipient.role === 'teacher' ? 'teacher' : 'staff',
          bankName: recipient.bankName || '',
          bankAccountNumber: recipient.bankAccountNumber || '',
          paidBy: user._id,
          month,
          amountCents: item.amountCents,
          method: paymentMethod,
          status: 'paid',
          note: item.note,
          paidAt,
          expenseId,
        });
        expenses.push({
          _id: expenseId,
          category: 'salary',
          schoolId: user.schoolId,
          amountCents: item.amountCents,
          date: paidAt,
          note: `${receiptNo} - ${recipient.name}${item.note ? `: ${item.note}` : ''}`.slice(0, 300),
          createdBy: user._id,
          salaryPaymentId,
        });
      });

      await SalaryPayment.insertMany(salaryPayments, { session, ordered: true });
      await Expense.insertMany(expenses, { session, ordered: true });
    });

    const records = await SalaryPayment.find({ _id: { $in: paymentIds } })
      .populate('teacherId', 'name email role bankName bankAccountNumber')
      .populate('paidBy', 'name')
      .lean();
    const recordsById = new Map(records.map(record => [String(record._id), record]));
    const orderedRecords = paymentIds.map(paymentId => recordsById.get(String(paymentId)));
    if (orderedRecords.some(record => !record)) {
      throw new Error('Created salary payment records could not be loaded');
    }
    return {
      createdCount: orderedRecords.length,
      totalAmount: totalAmountCents / 100,
      records: orderedRecords,
    };
  } catch (error) {
    const duplicateTeacherMonth = error.code === 11000 && (
      (error.keyPattern?.teacherId && error.keyPattern?.month)
      || (error.keyValue?.teacherId && error.keyValue?.month)
      || error.message?.includes('teacherId_1_month_1')
    );
    if (duplicateTeacherMonth) {
      error.status = 400;
      error.message = SALARY_ALREADY_PAID_MESSAGE;
    }
    throw error;
  } finally {
    if (session) await session.endSession();
  }
}

module.exports = {
  PAYABLE_ROLES,
  createSalaryPayment,
  createSalaryPaymentsBulk,
  getSalaryPayments,
};
