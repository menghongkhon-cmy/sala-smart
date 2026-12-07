const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Payment = require('../models/Payment');
const Invoice = require('../models/Invoice');
const PaymentRequest = require('../models/PaymentRequest');
const Counter = require('../models/Counter');
const Student = require('../models/Student');
const Class = require('../models/Class');
const StudentFeeCharge = require('../models/StudentFeeCharge');
const { auth, requireAdmin, requireOwner, requireRole } = require('../middleware/auth');

const ALLOWED_RECEIPT_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function parseUsdAmount(value) {
  const amountUsd = Number(value);
  const amountCents = Math.round(amountUsd * 100);
  if (!Number.isFinite(amountUsd) || amountUsd <= 0
    || !Number.isSafeInteger(amountCents)
    || Math.abs(amountUsd - amountCents / 100) > 1e-7) {
    return null;
  }
  return { amountUsd: amountCents / 100, amountCents };
}

function getId(value) {
  return value?._id ? value._id.toString() : value?.toString();
}

function centsToUsd(cents) {
  return Math.round(cents || 0) / 100;
}

router.get('/admin/overview', auth, requireRole('owner', 'admin', 'accountant'), async (req, res) => {
  try {
    if (!req.user.schoolId) {
      return res.status(403).json({ error: 'Your account is not assigned to a school' });
    }
    const month = typeof req.query.month === 'string' ? req.query.month.trim() : '';
    if (month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      return res.status(400).json({ error: 'Month must use YYYY-MM format' });
    }

    const classes = await Class.find({ schoolId: req.user.schoolId })
      .populate('teacherId', 'name')
      .sort({ gradeLevel: 1, section: 1 })
      .lean();
    const classIds = classes.map(classDoc => classDoc._id);
    const students = await Student.find({ classId: { $in: classIds } })
      .select('nameKh nameEn code classId status')
      .lean();
    const studentIds = students.map(student => student._id);
    const monthStart = month ? new Date(`${month}-01T00:00:00.000Z`) : null;
    const monthEnd = month ? new Date(monthStart) : null;
    if (monthEnd) monthEnd.setUTCMonth(monthEnd.getUTCMonth() + 1);
    const dateFilter = month ? { $gte: monthStart, $lt: monthEnd } : null;
    const invoiceFilter = { classId: { $in: classIds } };
    const chargeFilter = { schoolId: req.user.schoolId };
    if (month) {
      invoiceFilter.month = month;
      chargeFilter.$or = [
        { extraClassId: { $exists: false }, createdAt: dateFilter },
        { extraClassId: { $exists: true }, month },
      ];
    }
    const [invoices, requests, charges, payments] = await Promise.all([
      Invoice.find(invoiceFilter)
        .select('number studentId classId month amountCents discountCents paidCents')
        .lean(),
      PaymentRequest.find({ schoolId: req.user.schoolId })
        .populate('parentId', 'name')
        .populate({
          path: 'studentId',
          select: 'code nameKh nameEn classId',
          populate: { path: 'classId', select: 'name gradeLevel section' },
        })
        .populate({
          path: 'invoiceId',
          select: 'number month amountCents discountCents paidCents pendingPaymentCents classId',
          populate: { path: 'classId', select: 'name gradeLevel section' },
        })
        .populate({
          path: 'studentFeeChargeId',
          populate: [
            { path: 'classId', select: 'name gradeLevel section' },
            { path: 'assignedByTeacherId', select: 'name' },
          ],
        })
        .sort({ requestedAt: -1 })
        .lean(),
      StudentFeeCharge.find(chargeFilter)
        .populate('studentId', 'code nameKh nameEn')
        .populate('classId', 'name gradeLevel section')
        .populate('assignedByTeacherId', 'name')
        .sort({ createdAt: -1 })
        .lean(),
      Payment.find({
        studentId: { $in: studentIds },
        status: { $in: ['paid', 'verified'] },
        voided: { $ne: true },
        ...(month ? { paidAt: dateFilter } : {}),
      })
        .populate('studentId', 'code nameKh nameEn classId')
        .populate('invoiceId', 'number month amountCents discountCents paidCents classId')
        .populate({
          path: 'studentFeeChargeId',
          select: 'itemNameKm itemNameEn category totalAmountUsd paidAmountUsd remainingAmountUsd classId assignedByTeacherId',
          populate: [
            { path: 'classId', select: 'name gradeLevel section' },
            { path: 'assignedByTeacherId', select: 'name' },
          ],
        })
        .sort({ paidAt: -1 })
        .lean(),
    ]);

    const includedInvoiceIds = new Set(invoices.map(invoice => getId(invoice._id)));
    const includedChargeIds = new Set(charges.map(charge => getId(charge._id)));
    const studentsByClass = new Map();
    students.forEach(student => {
      const classId = getId(student.classId);
      if (!studentsByClass.has(classId)) studentsByClass.set(classId, []);
      studentsByClass.get(classId).push(student);
    });
    const invoicesByClass = new Map();
    invoices.forEach(invoice => {
      const classId = getId(invoice.classId);
      if (!invoicesByClass.has(classId)) invoicesByClass.set(classId, []);
      invoicesByClass.get(classId).push(invoice);
    });
    const chargesByClass = new Map();
    charges.forEach(charge => {
      const classId = getId(charge.classId);
      if (!chargesByClass.has(classId)) chargesByClass.set(classId, []);
      chargesByClass.get(classId).push(charge);
    });
    const classBreakdown = classes.map(classDoc => {
      const classId = getId(classDoc._id);
      const classInvoices = invoicesByClass.get(classId) || [];
      const classCharges = chargesByClass.get(classId) || [];
      const tuitionCollectedCents = classInvoices.reduce(
        (sum, invoice) => sum + (invoice.paidCents || 0),
        0
      );
      const tuitionRemainingCents = classInvoices.reduce(
        (sum, invoice) => sum + Math.max(
          0,
          invoice.amountCents - (invoice.discountCents || 0) - (invoice.paidCents || 0)
        ),
        0
      );
      const categoryTotals = {
        uniform: { collectedCents: 0, remainingCents: 0 },
        material: { collectedCents: 0, remainingCents: 0 },
        exam: { collectedCents: 0, remainingCents: 0 },
        extra_class: { collectedCents: 0, remainingCents: 0 },
      };
      const transactions = [];

      classCharges.forEach(charge => {
        const categoryTotal = categoryTotals[charge.category];
        if (!categoryTotal) return;
        const paidAmount = Number(charge.paidAmountUsd || 0);
        const remainingAmount = Number(charge.remainingAmountUsd || 0);
        const itemDescription = charge.itemNameKm === charge.itemNameEn
          ? charge.itemNameKm || ''
          : `${charge.itemNameKm || ''}${charge.itemNameEn ? ` / ${charge.itemNameEn}` : ''}`.trim();
        categoryTotal.collectedCents += Math.round(paidAmount * 100);
        categoryTotal.remainingCents += Math.round(remainingAmount * 100);
        transactions.push({
          transactionType: 'charge',
          date: charge.createdAt,
          studentName: charge.studentId?.nameKh || charge.studentId?.nameEn || charge.studentId?.code || '',
          sourceCategory: charge.category,
          itemDescription,
          assignedByTeacher: charge.assignedByTeacherId?.name || '',
          paidAmount,
          remainingAmount,
          status: charge.status,
        });
      });

      payments.forEach(payment => {
        const invoice = payment.invoiceId;
        const charge = payment.studentFeeChargeId;
        const invoiceClassId = getId(invoice?.classId);
        const chargeClassId = getId(charge?.classId);
        const belongsToClass = invoice
          ? includedInvoiceIds.has(getId(invoice._id)) && invoiceClassId === classId
          : charge
            && includedChargeIds.has(getId(charge._id))
            && chargeClassId === classId;
        if (!belongsToClass) return;
        const isTuition = Boolean(invoice);
        const category = isTuition ? 'tuition' : charge.category;
        const chargeDescription = charge && charge.itemNameKm === charge.itemNameEn
          ? charge.itemNameKm || ''
          : `${charge?.itemNameKm || ''}${charge?.itemNameEn ? ` / ${charge.itemNameEn}` : ''}`.trim();
        const remainingAmount = isTuition
          ? centsToUsd(Math.max(
            0,
            invoice.amountCents - (invoice.discountCents || 0) - (invoice.paidCents || 0)
          ))
          : Number(charge.remainingAmountUsd || 0);
        transactions.push({
          transactionType: 'payment',
          date: payment.paidAt,
          studentName: payment.studentId?.nameKh
            || payment.studentId?.nameEn
            || payment.studentId?.code
            || '',
          sourceCategory: category,
          itemDescription: isTuition
            ? `Tuition${invoice.month ? ` - ${invoice.month}` : ''} (${invoice.number || ''})`
            : chargeDescription,
          assignedByTeacher: charge?.assignedByTeacherId?.name || '',
          paidAmount: centsToUsd(payment.amountCents),
          remainingAmount,
          status: payment.status,
        });
      });

      const uniformCollectedCents = categoryTotals.uniform.collectedCents;
      const uniformRemainingCents = categoryTotals.uniform.remainingCents;
      const materialCollectedCents = categoryTotals.material.collectedCents;
      const materialRemainingCents = categoryTotals.material.remainingCents;
      const examCollectedCents = categoryTotals.exam.collectedCents;
      const examRemainingCents = categoryTotals.exam.remainingCents;
      const extraClassCollectedCents = categoryTotals.extra_class.collectedCents;
      const extraClassRemainingCents = categoryTotals.extra_class.remainingCents;
      const tuitionCollected = centsToUsd(tuitionCollectedCents);
      const tuitionRemaining = centsToUsd(tuitionRemainingCents);
      const uniformCollected = centsToUsd(uniformCollectedCents);
      const uniformRemaining = centsToUsd(uniformRemainingCents);
      const materialCollected = centsToUsd(materialCollectedCents);
      const materialRemaining = centsToUsd(materialRemainingCents);
      const examCollected = centsToUsd(examCollectedCents);
      const examRemaining = centsToUsd(examRemainingCents);
      transactions.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));

      return {
        classId,
        className: classDoc.name,
        teacherName: classDoc.teacherId?.name || '',
        studentCount: (studentsByClass.get(classId) || [])
          .filter(student => student.status === 'active').length,
        tuitionCollected,
        tuitionRemaining,
        uniformCollected,
        uniformRemaining,
        materialCollected,
        materialRemaining,
        examCollected,
        examRemaining,
        extraClassCollected: centsToUsd(extraClassCollectedCents),
        extraClassRemaining: centsToUsd(extraClassRemainingCents),
        totalCollected: centsToUsd(
          tuitionCollectedCents + uniformCollectedCents + materialCollectedCents
          + examCollectedCents + extraClassCollectedCents
        ),
        totalRemaining: centsToUsd(
          tuitionRemainingCents + uniformRemainingCents + materialRemainingCents
          + examRemainingCents + extraClassRemainingCents
        ),
        transactions,
      };
    });

    const tuitionReceivedCents = invoices.reduce((sum, invoice) => sum + (invoice.paidCents || 0), 0);
    const tuitionRemainingCents = invoices.reduce((sum, invoice) =>
      sum + Math.max(
        0,
        invoice.amountCents - (invoice.discountCents || 0) - (invoice.paidCents || 0)
      ), 0);
    const storeReceivedCents = charges.reduce(
      (sum, charge) => sum + Math.round((charge.paidAmountUsd || 0) * 100),
      0
    );
    const storeRemainingCents = charges.reduce(
      (sum, charge) => sum + Math.max(
        0,
        Math.round((charge.totalAmountUsd - (charge.paidAmountUsd || 0)) * 100)
      ),
      0
    );
    const extraClassReceivedCents = charges
      .filter(charge => charge.category === 'extra_class')
      .reduce((sum, charge) => sum + Math.round((charge.paidAmountUsd || 0) * 100), 0);
    const extraClassRemainingCents = charges
      .filter(charge => charge.category === 'extra_class')
      .reduce((sum, charge) => sum + Math.max(
        0,
        Math.round((charge.totalAmountUsd - (charge.paidAmountUsd || 0)) * 100)
      ), 0);
    const rows = requests.map(request => {
      const invoice = request.invoiceId || {};
      const charge = request.studentFeeChargeId || {};
      const isStoreCharge = Boolean(request.studentFeeChargeId);
      const invoiceTotalCents = isStoreCharge
        ? Math.round((charge.totalAmountUsd || 0) * 100)
        : Math.max(0, (invoice.amountCents || 0) - (invoice.discountCents || 0));
      const amountCents = request.amountCents || 0;
      const currentPaidCents = isStoreCharge
        ? Math.round((charge.paidAmountUsd || 0) * 100)
        : (invoice.paidCents || 0);
      const remainingAfterApprovalCents = request.remainingAfterApprovalCents
        ?? Math.max(0, invoiceTotalCents - currentPaidCents - amountCents);
      const currentRemainingCents = Math.max(
        0,
        invoiceTotalCents - currentPaidCents
      );
      const otherPendingCents = request.status === 'pending'
        ? Math.max(
          0,
          (isStoreCharge
            ? Math.round((charge.pendingAmountUsd || 0) * 100)
            : (invoice.pendingPaymentCents || 0)) - amountCents
        )
        : 0;
      return {
        ...request,
        billingCategory: isStoreCharge ? charge.category : 'tuition',
        billingItemNameKm: charge.itemNameKm || '',
        billingItemNameEn: charge.itemNameEn || '',
        assignedByTeacherName: charge.assignedByTeacherId?.name || '',
        amountUsd: request.amountUsd ?? amountCents / 100,
        invoiceTotalCents,
        remainingAfterApprovalCents,
        availableForApprovalCents: Math.max(0, currentRemainingCents - otherPendingCents),
        className: isStoreCharge
          ? charge.classId?.name || ''
          : request.studentId?.classId?.name || invoice.classId?.name || '',
      };
    });

    res.json({
      summary: {
        totalReceivedCents: tuitionReceivedCents + storeReceivedCents,
        totalRemainingCents: tuitionRemainingCents + storeRemainingCents,
        tuitionReceivedCents,
        tuitionRemainingCents,
        storeReceivedCents,
        storeRemainingCents,
        extraClassReceivedCents,
        extraClassRemainingCents,
        pendingRequestCount: requests.filter(request => request.status === 'pending').length,
      },
      requests: rows,
      month,
      classBreakdown,
      storeCharges: charges.map(charge => ({
        ...charge,
        totalAmountCents: Math.round(charge.totalAmountUsd * 100),
        paidAmountCents: Math.round((charge.paidAmountUsd || 0) * 100),
        remainingAmountCents: Math.round((charge.remainingAmountUsd || 0) * 100),
        assignedByTeacherName: charge.assignedByTeacherId?.name || '',
      })),
    });
  } catch (error) {
    console.error('Get tuition income overview error:', error);
    res.status(500).json({ error: 'Failed to fetch tuition income overview' });
  }
});

router.get('/requests/:id/receipt', auth, async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ error: 'Invalid payment request ID' });
  }
  try {
    const request = await PaymentRequest.findById(req.params.id)
      .select('+receiptData')
      .lean();
    if (!request) {
      return res.status(404).json({ error: 'Payment request not found' });
    }

    const isLinkedParent = req.user.role === 'parent'
      && request.parentId.toString() === req.user._id.toString();
    const isSameSchoolAdmin = ['owner', 'admin', 'accountant'].includes(req.user.role)
      && request.schoolId.toString() === req.user.schoolId?.toString();
    if (!isLinkedParent && !isSameSchoolAdmin) {
      return res.status(404).json({ error: 'Payment receipt not found' });
    }
    if (!request.receiptData || !ALLOWED_RECEIPT_MIME_TYPES.has(request.receiptMimeType)) {
      return res.status(404).json({ error: 'Payment receipt image not found' });
    }

    res.set({
      'Content-Type': request.receiptMimeType,
      'Content-Disposition': 'inline',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    });
    res.send(request.receiptData);
  } catch (error) {
    console.error('Get payment receipt error:', error);
    res.status(500).json({ error: 'Failed to fetch payment receipt' });
  }
});

router.get('/requests', auth, requireAdmin, async (req, res) => {
  try {
    if (!req.user.schoolId) {
      return res.status(403).json({ error: 'Your account is not assigned to a school' });
    }
    const filter = { schoolId: req.user.schoolId };
    if (req.query.status) filter.status = req.query.status;
    const requests = await PaymentRequest.find(filter)
      .populate('parentId', 'name')
      .populate('studentId', 'code nameKh nameEn')
      .populate('invoiceId', 'number month amountCents paidCents')
      .populate('studentFeeChargeId', 'itemNameKm itemNameEn category totalAmountUsd paidAmountUsd remainingAmountUsd')
      .populate('confirmedBy', 'name')
      .populate('rejectedBy', 'name')
      .populate('paymentId', 'receiptNo')
      .sort({ requestedAt: -1 })
      .lean();
    res.json(requests);
  } catch (error) {
    console.error('Get payment requests error:', error);
    res.status(500).json({ error: 'Failed to fetch payment requests' });
  }
});

async function approveParentPayment(req, res) {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ error: 'Invalid payment request ID' });
  }
  if (!req.user.schoolId) {
    return res.status(403).json({ error: 'Your account is not assigned to a school' });
  }

  const session = await mongoose.startSession();
  let paymentId;
  let paymentRequestId;
  try {
    await session.withTransaction(async () => {
      const request = await PaymentRequest.findOne({
        _id: req.params.id,
        schoolId: req.user.schoolId,
        status: 'pending',
      }).session(session);
      if (!request) {
        const error = new Error('Pending payment request not found');
        error.status = 404;
        throw error;
      }

      const requestedUsd = req.body?.amountUsd === undefined
        ? request.amountUsd ?? request.amountCents / 100
        : req.body.amountUsd;
      const approvedAmount = parseUsdAmount(requestedUsd);
      if (!approvedAmount) {
        const error = new Error('Approved amount must be a positive USD amount with at most two decimal places');
        error.status = 400;
        throw error;
      }

      let invoice;
      let charge;
      let remainingAfterApprovalCents;
      let availableForApprovalCents;
      if (request.studentFeeChargeId) {
        charge = await StudentFeeCharge.findOne({
          _id: request.studentFeeChargeId,
          schoolId: req.user.schoolId,
        }).session(session);
        if (!charge) {
          const error = new Error('Store charge not found');
          error.status = 404;
          throw error;
        }
        const totalCents = Math.round(charge.totalAmountUsd * 100);
        const paidCents = Math.round((charge.paidAmountUsd || 0) * 100);
        const pendingCents = Math.round((charge.pendingAmountUsd || 0) * 100);
        const remainingCents = Math.max(0, totalCents - paidCents);
        const otherPendingCents = Math.max(0, pendingCents - request.amountCents);
        availableForApprovalCents = Math.max(0, remainingCents - otherPendingCents);
        if (approvedAmount.amountCents > availableForApprovalCents) {
          const error = new Error('Approved amount exceeds the available store charge balance');
          error.status = 409;
          throw error;
        }
        charge.paidAmountUsd = (paidCents + approvedAmount.amountCents) / 100;
        charge.pendingAmountUsd = Math.max(0, pendingCents - request.amountCents) / 100;
        charge.remainingAmountUsd = Math.max(0, totalCents - paidCents - approvedAmount.amountCents) / 100;
        charge.status = charge.remainingAmountUsd <= 0
          ? 'paid'
          : charge.paidAmountUsd > 0
            ? 'partial'
            : 'unpaid';
        remainingAfterApprovalCents = Math.round(charge.remainingAmountUsd * 100);
        await charge.save({ session });
      } else if (request.invoiceId) {
        invoice = await Invoice.findById(request.invoiceId).session(session);
        if (!invoice) {
          const error = new Error('Invoice not found');
          error.status = 404;
          throw error;
        }
        const remainingCents = Math.max(
          0,
          invoice.amountCents - (invoice.discountCents || 0) - (invoice.paidCents || 0)
        );
        const otherPendingCents = Math.max(
          0,
          (invoice.pendingPaymentCents || 0) - request.amountCents
        );
        availableForApprovalCents = Math.max(0, remainingCents - otherPendingCents);
        if (approvedAmount.amountCents > availableForApprovalCents) {
          const error = new Error('Approved amount exceeds the available invoice balance');
          error.status = 409;
          throw error;
        }
        invoice.paidCents = (invoice.paidCents || 0) + approvedAmount.amountCents;
        invoice.pendingPaymentCents = Math.max(
          0,
          (invoice.pendingPaymentCents || 0) - request.amountCents
        );
        remainingAfterApprovalCents = Math.max(
          0,
          invoice.amountCents - (invoice.discountCents || 0) - invoice.paidCents
        );
        await invoice.save({ session });
      } else {
        const error = new Error('Payment request has no invoice or store charge');
        error.status = 400;
        throw error;
      }

      const counter = await Counter.findByIdAndUpdate(
        'receiptNumber',
        { $inc: { seq: 1 } },
        { new: true, upsert: true, session }
      );
      const receiptNo = `RCP-${String(counter.seq).padStart(6, '0')}`;
      const paidAt = new Date();

      const [payment] = await Payment.create([{
        receiptNo,
        ...(invoice
          ? { invoiceId: invoice._id }
          : { studentFeeChargeId: charge._id }),
        studentId: request.studentId,
        amountCents: approvedAmount.amountCents,
        amountUsd: approvedAmount.amountUsd,
        method: request.method,
        paidAt,
        receivedBy: req.user._id,
        note: request.transactionReference || request.requestNo,
        ...(request.transactionReference
          ? { transactionReference: request.transactionReference }
          : {}),
        status: 'paid',
        receiptUrl: request.receiptUrl,
        receiptMimeType: request.receiptMimeType,
        aiStatus: request.aiStatus,
        aiVerification: request.aiVerification,
      }], { session });
      request.status = 'confirmed';
      request.confirmedAt = paidAt;
      request.confirmedBy = req.user._id;
      request.paymentId = payment._id;
      request.approvedAmountCents = approvedAmount.amountCents;
      request.approvedAmountUsd = approvedAmount.amountUsd;
      request.remainingAfterApprovalCents = remainingAfterApprovalCents;
      await request.save({ session });
      paymentId = payment._id;
      paymentRequestId = request._id;
    });

    const payment = await Payment.findById(paymentId)
      .populate('invoiceId', 'number month amountCents discountCents paidCents')
      .populate('studentFeeChargeId', 'itemNameKm itemNameEn category totalAmountUsd paidAmountUsd remainingAmountUsd')
      .populate('studentId', 'code nameKh nameEn')
      .populate('receivedBy', 'name')
      .lean();
    const paymentRequest = await PaymentRequest.findById(paymentRequestId)
      .populate('studentId', 'code nameKh nameEn')
      .populate('invoiceId', 'number month amountCents discountCents paidCents')
      .populate('studentFeeChargeId', 'itemNameKm itemNameEn category totalAmountUsd paidAmountUsd remainingAmountUsd')
      .lean();
    res.json({ success: true, payment, paymentRequest });
  } catch (error) {
    console.error('Confirm parent payment request error:', error);
    res.status(error.status || 500).json({
      error: error.message || 'Failed to confirm payment request',
    });
  } finally {
    await session.endSession();
  }
}

router.post('/requests/:id/confirm', auth, requireAdmin, approveParentPayment);
router.patch('/:id/approve', auth, requireRole('owner', 'admin', 'accountant'), approveParentPayment);

async function rejectParentPayment(req, res) {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ error: 'Invalid payment request ID' });
  }
  if (!req.user.schoolId) {
    return res.status(403).json({ error: 'Your account is not assigned to a school' });
  }

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const request = await PaymentRequest.findOne({
        _id: req.params.id,
        schoolId: req.user.schoolId,
        status: 'pending',
      }).session(session);
      if (!request) {
        const error = new Error('Pending payment request not found');
        error.status = 404;
        throw error;
      }

      if (request.studentFeeChargeId) {
        const charge = await StudentFeeCharge.findOne({
          _id: request.studentFeeChargeId,
          schoolId: req.user.schoolId,
        }).session(session);
        if (!charge) {
          const error = new Error('Store charge not found');
          error.status = 404;
          throw error;
        }
        charge.pendingAmountUsd = Math.max(
          0,
          Math.round((charge.pendingAmountUsd || 0) * 100) - request.amountCents
        ) / 100;
        await charge.save({ session });
      } else if (request.invoiceId) {
        const invoice = await Invoice.findById(request.invoiceId).session(session);
        if (!invoice) {
          const error = new Error('Invoice not found');
          error.status = 404;
          throw error;
        }
        invoice.pendingPaymentCents = Math.max(
          0,
          (invoice.pendingPaymentCents || 0) - request.amountCents
        );
        await invoice.save({ session });
      } else {
        const error = new Error('Payment request has no invoice or store charge');
        error.status = 400;
        throw error;
      }
      request.status = 'rejected';
      request.rejectedAt = new Date();
      request.rejectedBy = req.user._id;
      await request.save({ session });
    });

    res.json({ success: true });
  } catch (error) {
    console.error('Reject parent payment request error:', error);
    res.status(error.status || 500).json({ error: error.message || 'Failed to reject payment request' });
  } finally {
    await session.endSession();
  }
}

router.post('/requests/:id/reject', auth, requireAdmin, rejectParentPayment);
router.patch('/:id/reject', auth, requireRole('owner', 'admin', 'accountant'), rejectParentPayment);

/**
 * POST /api/invoices/:id/payments
 * Record a payment for an invoice
 */
async function recordInvoicePayment(req, res) {
  try {
    const invoiceId = req.params.id;
    const { amountCents, method, paidAt, note } = req.body;

    if (!amountCents || amountCents <= 0) {
      return res.status(400).json({ error: 'Payment amount must be greater than 0' });
    }

    if (!method || !['cash', 'bank', 'qr'].includes(method)) {
      return res.status(400).json({ error: 'Invalid payment method' });
    }

    const invoice = await Invoice.findById(invoiceId).populate('studentId');
    if (!invoice) {
      return res.status(404).json({ error: 'Invoice not found' });
    }

    // Check teacher access
    if (req.user.role === 'admin') {
      // Admin can record for any invoice
    }

    const balance = invoice.amountCents
      - invoice.discountCents
      - invoice.paidCents
      - (invoice.pendingPaymentCents || 0);
    if (amountCents > balance) {
      return res.status(400).json({ error: 'Payment amount exceeds remaining balance' });
    }

    const payment = await Payment.recordPayment({
      invoiceId,
      studentId: invoice.studentId._id,
      amountCents,
      method,
      paidAt: paidAt ? new Date(paidAt) : new Date(),
      receivedBy: req.user._id,
      note: note?.trim() || '',
    });

    const populated = await Payment.findById(payment._id)
      .populate('invoiceId', 'number month')
      .populate('studentId', 'code nameKh nameEn')
      .populate('receivedBy', 'name');

    res.status(201).json(populated);
  } catch (error) {
    console.error('Record payment error:', error);
    res.status(500).json({ error: error.message || 'Failed to record payment' });
  }
}

router.post('/invoices/:id/payments', auth, requireAdmin, recordInvoicePayment);

/**
 * GET /api/payments/:id
 * Get payment details with receipt info
 */
router.get('/:id', auth, async (req, res) => {
  try {
    const payment = await Payment.findById(req.params.id)
      .populate({
        path: 'invoiceId',
        select: 'number month amountCents discountCents studentId classId',
        populate: { path: 'classId', select: 'name gradeLevel section' },
      })
      .populate({
        path: 'studentFeeChargeId',
        select: 'itemNameKm itemNameEn category classId',
        populate: { path: 'classId', select: 'name gradeLevel section' },
      })
      .populate('studentId', 'code nameKh nameEn classId')
      .populate('receivedBy', 'name')
      .populate('voidedBy', 'name')
      .lean();

    if (!payment) {
      return res.status(404).json({ error: 'Payment not found' });
    }

    // Restrict payment records to the user's class or linked children.
    if (req.user.role === 'teacher') {
      const classId = payment.invoiceId?.classId?._id
        || payment.studentFeeChargeId?.classId?._id
        || payment.classId?._id;
      if (classId && classId.toString() !== req.user.teacherClassId?.toString()) {
        return res.status(403).json({ error: 'Not authorized' });
      }
    } else if (req.user.role === 'parent') {
      const linkedStudent = (req.user.studentIds || []).some(id => id.toString() === payment.studentId?._id?.toString());
      if (!linkedStudent) {
        return res.status(403).json({ error: 'Not authorized' });
      }
    } else if (!['owner', 'admin'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }

    res.json(payment);
  } catch (error) {
    console.error('Get payment error:', error);
    res.status(500).json({ error: 'Failed to fetch payment' });
  }
});

/**
 * POST /api/payments/:id/void
 * Void a payment (owner only)
 */
router.post('/:id/void', auth, requireOwner, async (req, res) => {
  try {
    const { reason } = req.body;

    if (!reason || !reason.trim()) {
      return res.status(400).json({ error: 'Void reason is required' });
    }

    const payment = await Payment.voidPayment(req.params.id, reason.trim(), req.user._id);

    const populated = await Payment.findById(payment._id)
      .populate('invoiceId', 'number month')
      .populate('studentId', 'code nameKh nameEn')
      .populate('receivedBy', 'name')
      .populate('voidedBy', 'name');

    res.json(populated);
  } catch (error) {
    console.error('Void payment error:', error);
    res.status(500).json({ error: error.message || 'Failed to void payment' });
  }
});

module.exports = router;
module.exports.recordInvoicePayment = recordInvoicePayment;