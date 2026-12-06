const express = require('express');
const router = express.Router();
const Invoice = require('../models/Invoice');
const Student = require('../models/Student');
const Class = require('../models/Class');
const { auth, requireAdmin } = require('../middleware/auth');
const { recordInvoicePayment } = require('./payments');

/**
 * GET /api/invoices
 * List invoices with filters
 * Query params: month, classId, status, studentId, page, limit
 */
router.get('/', auth, async (req, res) => {
  try {
    const { month, classId, status, studentId, page = 1, limit = 50 } = req.query;
    const pageNum = Math.max(1, parseInt(page));
    const limitNum = Math.min(100, Math.max(1, parseInt(limit)));

    let filter = {};

    if (req.user.role === 'parent') {
      const studentIds = req.user.studentIds || [];
      if (studentIds.length === 0) {
        return res.json({ invoices: [], total: 0, page: pageNum, totalPages: 0 });
      }
      filter.studentId = { $in: studentIds };
    } else if (!['owner', 'admin'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    } else if (classId) {
      filter.classId = classId;
    }

    if (month) filter.month = month;
    if (studentId) {
      if (req.user.role === 'parent' && !(req.user.studentIds || []).some(id => id.toString() === studentId)) {
        return res.json({ invoices: [], total: 0, page: pageNum, totalPages: 0 });
      }
      filter.studentId = studentId;
    }

    // Status filter requires virtual, so we filter after
    const [invoices, total] = await Promise.all([
      Invoice.find(filter)
        .populate('studentId', 'code nameKh nameEn classId')
        .populate('classId', 'name gradeLevel section')
        .sort({ month: -1, createdAt: -1 })
        .skip((pageNum - 1) * limitNum)
        .limit(limitNum)
        .lean(),
      Invoice.countDocuments(filter),
    ]);

    // Add computed status
    const enriched = invoices.map(inv => {
      const paidCents = inv.paidCents || 0;
      const balanceCents = Math.max(
        0,
        inv.amountCents - (inv.discountCents || 0) - paidCents
      );
      return {
        ...inv,
        balanceCents,
        paidAmount: paidCents / 100,
        remainingBalance: balanceCents / 100,
        pendingPaymentCents: inv.pendingPaymentCents || 0,
        availableBalanceCents: Math.max(
          0,
          balanceCents - (inv.pendingPaymentCents || 0)
        ),
        status: balanceCents <= 0 ? 'paid' : paidCents > 0 ? 'partial' : 'unpaid',
      };
    });

    // Filter by status if requested
    let filtered = enriched;
    if (status) {
      filtered = enriched.filter(inv => inv.status === status);
    }

    res.json({
      invoices: filtered,
      total: filtered.length,
      page: pageNum,
      totalPages: Math.ceil(filtered.length / limitNum),
    });
  } catch (error) {
    console.error('Get invoices error:', error);
    res.status(500).json({ error: 'Failed to fetch invoices' });
  }
});

/**
 * POST /api/invoices and /api/invoices/generate
 * Generate monthly invoices for a class or all classes
 * Body: { month, dueDate, classId?, discountMap? }
 */
async function generateInvoices(req, res) {
  try {
    const { month, dueDate, classId, discountMap = {} } = req.body;

    if (!month || !dueDate) {
      return res.status(400).json({ error: 'Month and due date are required' });
    }

    // Validate month format (YYYY-MM)
    if (!/^\d{4}-\d{2}$/.test(month)) {
      return res.status(400).json({ error: 'Month must be in YYYY-MM format' });
    }

    let results;
    if (classId) {
      // Generate for specific class
      const classDoc = await Class.findOne({ _id: classId, schoolId: req.user.schoolId });
      if (!classDoc || !classDoc.active) {
        return res.status(400).json({ error: 'Invalid class' });
      }
      results = await Invoice.generateForClass(classId, month, dueDate, discountMap);
    } else {
      // Generate for all active classes
      const classes = await Class.find({ active: true, schoolId: req.user.schoolId });
      results = { created: 0, skipped: 0, errors: [] };
      for (const classDoc of classes) {
        const classResults = await Invoice.generateForClass(classDoc._id, month, dueDate, discountMap);
        results.created += classResults.created;
        results.skipped += classResults.skipped;
        results.errors.push(...classResults.errors);
      }
    }

    res.json({
      message: `Generated ${results.created} invoices, skipped ${results.skipped} existing`,
      ...results,
    });
  } catch (error) {
    console.error('Generate invoices error:', error);
    res.status(500).json({ error: 'Failed to generate invoices' });
  }
}

router.post('/', auth, requireAdmin, generateInvoices);
router.post('/generate', auth, requireAdmin, generateInvoices);
router.post('/:id/payments', auth, requireAdmin, recordInvoicePayment);

/**
 * PATCH /api/invoices/:id
 * Update invoice (discount, due date) - admin/owner only
 */
router.patch('/:id', auth, requireAdmin, async (req, res) => {
  try {
    const { discountCents, dueDate } = req.body;
    const invoice = await Invoice.findById(req.params.id);

    if (!invoice) {
      return res.status(404).json({ error: 'Invoice not found' });
    }

    const updates = {};
    if (discountCents !== undefined) {
      if (discountCents < 0 || discountCents > invoice.amountCents) {
        return res.status(400).json({ error: 'Invalid discount amount' });
      }
      updates.discountCents = discountCents;
    }
    if (dueDate) updates.dueDate = new Date(dueDate);

    const updated = await Invoice.findByIdAndUpdate(req.params.id, updates, { new: true })
      .populate('studentId', 'code nameKh nameEn')
      .populate('classId', 'name gradeLevel section');

    res.json(updated);
  } catch (error) {
    console.error('Update invoice error:', error);
    res.status(500).json({ error: 'Failed to update invoice' });
  }
});

module.exports = router;