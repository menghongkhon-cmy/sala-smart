const express = require('express');
const router = express.Router();
const Expense = require('../models/Expense');
const { auth, requireAdmin, requireRole } = require('../middleware/auth');
const { createSalaryPayment, getSalaryPayments } = require('../services/salary');

const VALID_CATEGORIES = ['salary', 'rent', 'utilities', 'supplies', 'materials', 'maintenance', 'marketing', 'tax', 'other'];
const requireSalaryReader = requireRole('owner', 'admin', 'accountant', 'teacher');

router.get('/salary-payments', auth, requireSalaryReader, async (req, res) => {
  try {
    res.json(await getSalaryPayments(req.user));
  } catch (error) {
    console.error('Get salary payment history error:', error);
    res.status(error.status || 500).json({ error: error.message || 'Failed to fetch salary payment history' });
  }
});

router.post('/pay-teacher', auth, requireAdmin, async (req, res) => {
  try {
    res.status(201).json(await createSalaryPayment(req.user, req.body));
  } catch (error) {
    if (error.status === 500 || !error.status) console.error('Pay school staff salary error:', error);
    res.status(error.status || 500).json({ error: error.message || 'Failed to record teacher salary payment' });
  }
});

/**
 * GET /api/expenses
 * List expenses with filters
 * Query params: month, category, page, limit
 */
router.get('/', auth, requireAdmin, async (req, res) => {
  try {
    const { month, category, page = 1, limit = 50 } = req.query;
    const pageNum = Math.max(1, parseInt(page));
    const limitNum = Math.min(100, Math.max(1, parseInt(limit)));

    let filter = {};

    if (month) {
      const startDate = new Date(`${month}-01`);
      const endDate = new Date(startDate);
      endDate.setMonth(endDate.getMonth() + 1);
      filter.date = { $gte: startDate, $lt: endDate };
    }
    if (category) filter.category = category;

    const [expenses, total] = await Promise.all([
      Expense.find(filter)
        .populate('createdBy', 'name')
        .sort({ date: -1, createdAt: -1 })
        .skip((pageNum - 1) * limitNum)
        .limit(limitNum)
        .lean(),
      Expense.countDocuments(filter),
    ]);

    res.json({
      expenses,
      total,
      page: pageNum,
      totalPages: Math.ceil(total / limitNum),
    });
  } catch (error) {
    console.error('Get expenses error:', error);
    res.status(500).json({ error: 'Failed to fetch expenses' });
  }
});

/**
 * POST /api/expenses
 * Create a new expense
 */
router.post('/', auth, requireAdmin, async (req, res) => {
  try {
    const { category, amountCents, date, note } = req.body;

    if (!category || !VALID_CATEGORIES.includes(category)) {
      return res.status(400).json({ error: 'Valid category is required' });
    }

    if (!amountCents || amountCents <= 0) {
      return res.status(400).json({ error: 'Amount must be greater than 0' });
    }

    if (!date) {
      return res.status(400).json({ error: 'Date is required' });
    }

    const expense = await Expense.create({
      category,
      schoolId: req.user.schoolId || null,
      amountCents,
      date: new Date(date),
      note: note?.trim() || '',
      createdBy: req.user._id,
    });

    const populated = await Expense.findById(expense._id).populate('createdBy', 'name');
    res.status(201).json(populated);
  } catch (error) {
    console.error('Create expense error:', error);
    res.status(500).json({ error: 'Failed to create expense' });
  }
});

/**
 * PUT/PATCH /api/expenses/:id
 * Update an expense
 */
router.put('/:id', auth, requireAdmin, updateExpense);
router.patch('/:id', auth, requireAdmin, updateExpense);

async function updateExpense(req, res) {
  try {
    const { category, amountCents, date, note } = req.body;
    const expenseId = req.params.id;

    const expense = await Expense.findById(expenseId);
    if (!expense) {
      return res.status(404).json({ error: 'Expense not found' });
    }
    if (expense.salaryPaymentId) {
      return res.status(400).json({ error: 'Payroll-linked expenses cannot be edited' });
    }

    const updates = {};
    if (category !== undefined) {
      if (!VALID_CATEGORIES.includes(category)) {
        return res.status(400).json({ error: 'Invalid category' });
      }
      updates.category = category;
    }
    if (amountCents !== undefined) {
      if (amountCents <= 0) {
        return res.status(400).json({ error: 'Amount must be greater than 0' });
      }
      updates.amountCents = amountCents;
    }
    if (date !== undefined) updates.date = new Date(date);
    if (note !== undefined) updates.note = note?.trim() || '';

    const updated = await Expense.findByIdAndUpdate(expenseId, updates, { new: true })
      .populate('createdBy', 'name');

    res.json(updated);
  } catch (error) {
    console.error('Update expense error:', error);
    res.status(500).json({ error: 'Failed to update expense' });
  }
}

/**
 * DELETE /api/expenses/:id
 * Delete an expense
 */
router.delete('/:id', auth, requireAdmin, async (req, res) => {
  try {
    const expense = await Expense.findById(req.params.id);
    if (!expense) {
      return res.status(404).json({ error: 'Expense not found' });
    }
    if (expense.salaryPaymentId) {
      return res.status(400).json({ error: 'Payroll-linked expenses cannot be deleted' });
    }
    await expense.deleteOne();
    res.json({ message: 'Expense deleted successfully' });
  } catch (error) {
    console.error('Delete expense error:', error);
    res.status(500).json({ error: 'Failed to delete expense' });
  }
});

/**
 * GET /api/expenses/summary/monthly
 * Get monthly expense totals
 */
router.get('/summary/monthly', auth, requireAdmin, async (req, res) => {
  try {
    const { month } = req.query;
    if (!month) {
      return res.status(400).json({ error: 'Month (YYYY-MM) is required' });
    }

    const result = await Expense.getMonthlyTotals(month);
    res.json(result);
  } catch (error) {
    console.error('Monthly expense summary error:', error);
    res.status(500).json({ error: 'Failed to get monthly summary' });
  }
});

/**
 * GET /api/expenses/summary/chart
 * Get chart data for last 6 months
 */
router.get('/summary/chart', auth, requireAdmin, async (req, res) => {
  try {
    const data = await Expense.getChartData();
    res.json(data);
  } catch (error) {
    console.error('Expense chart error:', error);
    res.status(500).json({ error: 'Failed to get chart data' });
  }
});

module.exports = router;