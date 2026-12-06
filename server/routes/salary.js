const express = require('express');
const router = express.Router();
const Expense = require('../models/Expense');
const SalaryPayment = require('../models/SalaryPayment');
const User = require('../models/User');
const { auth, requireAdmin, requireRole } = require('../middleware/auth');
const {
  PAYABLE_ROLES,
  createSalaryPayment,
  createSalaryPaymentsBulk,
  getSalaryPayments,
} = require('../services/salary');

const requireSalaryReader = requireRole('owner', 'admin', 'accountant', 'teacher');
const requireSummaryReader = requireRole('owner', 'admin', 'accountant');
const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
const OTHER_EXPENSE_CATEGORIES = ['rent', 'utilities', 'supplies', 'materials', 'maintenance', 'marketing', 'tax', 'other'];

function getCurrentMonth() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Phnom_Penh',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  const year = parts.find(part => part.type === 'year')?.value;
  const month = parts.find(part => part.type === 'month')?.value;
  return `${year}-${month}`;
}

router.get('/payments', auth, requireSalaryReader, async (req, res) => {
  try {
    res.json(await getSalaryPayments(req.user));
  } catch (error) {
    console.error('Get salary payment history error:', error);
    res.status(error.status || 500).json({ error: error.message || 'Failed to fetch salary payment history' });
  }
});

async function listPayableStaff(req, res) {
  try {
    if (!req.user.schoolId) {
      return res.status(403).json({ error: 'Your account is not assigned to a school' });
    }

    const staff = await User.find({
      schoolId: req.user.schoolId,
      role: { $in: PAYABLE_ROLES },
      active: { $ne: false },
    })
      .select('name role bankName bankAccountNumber baseMonthlySalaryCents')
      .sort({ role: 1, name: 1 })
      .lean();
    res.json(staff);
  } catch (error) {
    console.error('Get salary staff error:', error);
    res.status(500).json({ error: 'Failed to fetch payable staff' });
  }
}

router.get('/', auth, requireAdmin, listPayableStaff);
router.get('/staff', auth, requireAdmin, listPayableStaff);

router.get('/summary', auth, requireSummaryReader, async (req, res) => {
  try {
    if (!req.user.schoolId) {
      return res.status(403).json({ error: 'Your account is not assigned to a school' });
    }

    const month = req.query.month || getCurrentMonth();
    if (!MONTH_PATTERN.test(month)) {
      return res.status(400).json({ error: 'Month must be a valid YYYY-MM value' });
    }

    const year = Number(month.slice(0, 4));
    const yearStart = new Date(Date.UTC(year, 0, 1));
    const nextYearStart = new Date(Date.UTC(year + 1, 0, 1));
    const schoolUserIds = await User.distinct('_id', { schoolId: req.user.schoolId });
    const expenseSchoolFilter = {
      $or: [
        { schoolId: req.user.schoolId },
        { schoolId: { $in: [null] }, createdBy: { $in: schoolUserIds } },
      ],
    };

    const [payrollRows, expenseRows] = await Promise.all([
      SalaryPayment.aggregate([
        {
          $match: {
            schoolId: req.user.schoolId,
            month: { $gte: `${year}-01`, $lte: `${year}-12` },
          },
        },
        {
          $lookup: {
            from: User.collection.name,
            localField: 'teacherId',
            foreignField: '_id',
            as: 'recipient',
          },
        },
        {
          $addFields: {
            resolvedRecipientType: {
              $ifNull: ['$recipientType', { $arrayElemAt: ['$recipient.role', 0] }],
            },
          },
        },
        {
          $group: {
            _id: '$month',
            payroll: { $sum: '$amountCents' },
            teacherTotal: {
              $sum: {
                $cond: [{ $eq: ['$resolvedRecipientType', 'teacher'] }, '$amountCents', 0],
              },
            },
            staffTotal: {
              $sum: {
                $cond: [{ $eq: ['$resolvedRecipientType', 'teacher'] }, 0, '$amountCents'],
              },
            },
          },
        },
      ]),
      Expense.aggregate([
        {
          $match: {
            ...expenseSchoolFilter,
            category: { $ne: 'salary' },
            date: { $gte: yearStart, $lt: nextYearStart },
          },
        },
        {
          $group: {
            _id: { $dateToString: { format: '%m', date: '$date', timezone: 'UTC' } },
            otherExpenses: { $sum: '$amountCents' },
          },
        },
      ]),
    ]);

    const payrollByMonth = new Map(payrollRows.map(row => [row._id.slice(5), row]));
    const expensesByMonth = new Map(expenseRows.map(row => [row._id, row.otherExpenses]));
    const monthlyBreakdown = Array.from({ length: 12 }, (_, index) => {
      const monthNumber = String(index + 1).padStart(2, '0');
      const payroll = payrollByMonth.get(monthNumber)?.payroll || 0;
      const otherExpenses = expensesByMonth.get(monthNumber) || 0;
      return {
        month: monthNumber,
        payroll,
        otherExpenses,
        total: payroll + otherExpenses,
      };
    });

    const selectedPayroll = payrollByMonth.get(month.slice(5));
    const monthlyPayrollTotal = selectedPayroll?.payroll || 0;
    const monthlyOtherExpensesTotal = expensesByMonth.get(month.slice(5)) || 0;
    const yearlyPayrollTotal = monthlyBreakdown.reduce((total, row) => total + row.payroll, 0);
    const yearlyOtherExpensesTotal = monthlyBreakdown.reduce((total, row) => total + row.otherExpenses, 0);
    const yearlyTeacherTotal = payrollRows.reduce((total, row) => total + row.teacherTotal, 0);
    const yearlyStaffTotal = payrollRows.reduce((total, row) => total + row.staffTotal, 0);

    res.json({
      month,
      year,
      monthlyPayrollTotal,
      teacherTotal: selectedPayroll?.teacherTotal || 0,
      staffTotal: selectedPayroll?.staffTotal || 0,
      monthlyOtherExpensesTotal,
      monthlyGrandTotal: monthlyPayrollTotal + monthlyOtherExpensesTotal,
      yearlyPayrollTotal,
      yearlyTeacherTotal,
      yearlyStaffTotal,
      yearlyOtherExpensesTotal,
      yearlyGrandTotal: yearlyPayrollTotal + yearlyOtherExpensesTotal,
      monthlyBreakdown,
    });
  } catch (error) {
    console.error('Salary and school expense summary error:', error);
    res.status(500).json({ error: 'Failed to fetch salary and school expense summary' });
  }
});

router.get('/report-expenses', auth, requireSummaryReader, async (req, res) => {
  try {
    const { month } = req.query;
    if (!req.user.schoolId) {
      return res.status(403).json({ error: 'Your account is not assigned to a school' });
    }
    if (!MONTH_PATTERN.test(month || '')) {
      return res.status(400).json({ error: 'Month must be a valid YYYY-MM value' });
    }

    const [year, monthNumber] = month.split('-').map(Number);
    const startDate = new Date(Date.UTC(year, monthNumber - 1, 1));
    const nextMonthStart = new Date(Date.UTC(year, monthNumber, 1));
    const schoolUserIds = await User.distinct('_id', { schoolId: req.user.schoolId });
    const expenses = await Expense.find({
      $or: [
        { schoolId: req.user.schoolId },
        { schoolId: { $in: [null] }, createdBy: { $in: schoolUserIds } },
      ],
      category: { $ne: 'salary' },
      date: { $gte: startDate, $lt: nextMonthStart },
    })
      .sort({ date: 1, createdAt: 1 })
      .lean();

    res.json(expenses);
  } catch (error) {
    console.error('Get payroll report expenses error:', error);
    res.status(500).json({ error: 'Failed to fetch payroll report expenses' });
  }
});

router.post('/bulk', auth, requireAdmin, async (req, res) => {
  try {
    const result = await createSalaryPaymentsBulk(req.user, req.body);
    res.status(201).json(result);
  } catch (error) {
    if (error.status === 500 || !error.status) {
      console.error('Bulk school staff salary payment error:', error);
    }
    res.status(error.status || 500).json({ error: error.message || 'Failed to record bulk salary payments' });
  }
});

router.post('/', auth, requireAdmin, async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? req.body
      : {};
    const category = body.category || 'salary';
    const result = category === 'salary'
      ? await createSalaryPayment(req.user, body)
      : await createSchoolExpense(req.user, category, body);
    res.status(201).json(result);
  } catch (error) {
    if (error.status === 500 || !error.status) {
      console.error('Pay school staff salary error:', error);
    }
    res.status(error.status || 500).json({ error: error.message || 'Failed to record salary payment' });
  }
});

async function createSchoolExpense(user, category, body) {
  if (!OTHER_EXPENSE_CATEGORIES.includes(category)) {
    const error = new Error('Select a valid expense category');
    error.status = 400;
    throw error;
  }
  if (!Number.isSafeInteger(body.amountCents) || body.amountCents <= 0) {
    const error = new Error('Expense amount must be a positive whole number of cents');
    error.status = 400;
    throw error;
  }
  if (typeof body.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.date)) {
    const error = new Error('A valid expense date is required');
    error.status = 400;
    throw error;
  }
  const date = new Date(`${body.date}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== body.date) {
    const error = new Error('A valid expense date is required');
    error.status = 400;
    throw error;
  }
  const note = body.note === undefined ? '' : body.note;
  if (typeof note !== 'string' || note.length > 300) {
    const error = new Error('Expense description must be 300 characters or fewer');
    error.status = 400;
    throw error;
  }
  const recipientDescription = body.recipientDescription === undefined ? '' : body.recipientDescription;
  if (typeof recipientDescription !== 'string' || recipientDescription.length > 150) {
    const error = new Error('Expense recipient description must be 150 characters or fewer');
    error.status = 400;
    throw error;
  }
  const expenseNote = [recipientDescription.trim(), note.trim()].filter(Boolean).join(' — ');
  if (expenseNote.length > 300) {
    const error = new Error('Combined expense description must be 300 characters or fewer');
    error.status = 400;
    throw error;
  }
  if (!user.schoolId) {
    const error = new Error('Your account is not assigned to a school');
    error.status = 403;
    throw error;
  }

  const created = await Expense.create({
    category,
    schoolId: user.schoolId,
    amountCents: body.amountCents,
    date,
    note: expenseNote,
    createdBy: user._id,
  });
  const expense = await Expense.findById(created._id).populate('createdBy', 'name').lean();
  if (!expense) throw new Error('Created expense could not be loaded');
  return { success: true, expense };
}

module.exports = router;
