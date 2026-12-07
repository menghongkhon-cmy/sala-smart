const express = require('express');
const router = express.Router();
const Student = require('../models/Student');
const User = require('../models/User');
const Class = require('../models/Class');
const Invoice = require('../models/Invoice');
const Payment = require('../models/Payment');
const Attendance = require('../models/Attendance');
const { auth, requireAdmin } = require('../middleware/auth');

/**
 * GET /api/students
 * List students with search, filter, pagination
 * Query params: search, classId, status, page, limit
 */
router.get('/', auth, async (req, res) => {
  try {
    const { search, classId, status, page = 1, limit = 20 } = req.query;
    const pageNum = Math.max(1, parseInt(page));
    const limitNum = Math.min(100, Math.max(1, parseInt(limit)));

    let filter = {};

    // Teachers and parents can only see their assigned students.
    if (req.user.role === 'teacher') {
      const assignedClass = await Class.findOne({
        schoolId: req.user.schoolId,
        teacherId: req.user._id,
        active: true,
      }).select('_id');
      if (!assignedClass) {
        return res.json({ students: [], total: 0, page: pageNum, totalPages: 0 });
      }
      filter.classId = assignedClass._id;
    } else if (req.user.role === 'parent') {
      filter._id = { $in: req.user.studentIds || [] };
    } else if (!['owner', 'admin'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    } else if (classId) {
      filter.classId = classId;
    }

    const conditions = [];
    if (status === 'active') {
      conditions.push({
        $or: [
          { status: 'active' },
          { isActive: true },
          { status: { $exists: false } },
        ],
      });
    } else if (status) {
      filter.status = status;
    }

    const searchTerm = typeof search === 'string' ? search.trim() : '';
    if (searchTerm) {
      const escaped = searchTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      conditions.push({
        $or: [
          { studentId: regex },
          { studentCode: regex },
          { code: regex },
          { name: regex },
          { nameKh: regex },
          { nameEn: regex },
          { parentName: regex },
          { parentPhone: regex },
        ],
      });
    }
    if (conditions.length) filter.$and = conditions;

    const [students, total] = await Promise.all([
      Student.find(filter)
        .populate('classId', 'name gradeLevel section monthlyFeeCents')
        .sort({ code: 1 })
        .skip((pageNum - 1) * limitNum)
        .limit(limitNum)
        .lean(),
      Student.countDocuments(filter),
    ]);

    await attachParentAccounts(students, req.user);
    res.json({
      students,
      total,
      page: pageNum,
      totalPages: Math.ceil(total / limitNum),
    });
  } catch (error) {
    console.error('Get students error:', error);
    res.status(500).json({ error: 'Failed to fetch students' });
  }
});

/**
 * GET /api/students/:id
 * Get student with invoices, payments, attendance
 */
router.get('/:id', auth, async (req, res) => {
  try {
    const student = await Student.findById(req.params.id)
      .populate('classId', 'name gradeLevel section monthlyFeeCents teacherId schoolId')
      .lean();

    if (!student) {
      return res.status(404).json({ error: 'Student not found' });
    }

    // Restrict student records to the user's assigned class or linked children.
    if (req.user.role === 'teacher') {
      const assignedClass = await Class.findOne({
        _id: student.classId?._id,
        schoolId: req.user.schoolId,
        teacherId: req.user._id,
        active: true,
      }).select('_id');
      if (!assignedClass) {
        return res.status(403).json({ error: 'Not authorized to view this student' });
      }
    }
    if (req.user.role === 'parent' && !(req.user.studentIds || []).some(id => id.toString() === student._id.toString())) {
      return res.status(403).json({ error: 'Not authorized to view this student' });
    }
    if (!['owner', 'admin', 'teacher', 'parent'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }

    await attachParentAccounts([student], req.user);

    // Get invoices
    const invoices = await Invoice.find({ studentId: student._id })
      .sort({ month: -1 })
      .lean();

    // Get payments
    const payments = await Payment.find({ studentId: student._id })
      .populate('invoiceId', 'number month')
      .sort({ paidAt: -1 })
      .lean();

    // Get attendance (last 30 days)
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    const attendance = await Attendance.find({
      studentId: student._id,
      date: { $gte: thirtyDaysAgo.toISOString().split('T')[0] },
    })
      .sort({ date: -1 })
      .lean();

    // Calculate total balance
    const balanceCents = invoices.reduce((sum, inv) => sum + (inv.amountCents - inv.discountCents - inv.paidCents), 0);

    res.json({
      ...student,
      balanceCents,
      invoices,
      payments,
      attendance,
    });
  } catch (error) {
    console.error('Get student error:', error);
    res.status(500).json({ error: 'Failed to fetch student' });
  }
});

/**
 * POST /api/students
 * Create a new student (admin/owner)
 */
router.post('/', auth, requireAdmin, async (req, res) => {
  try {
    const { nameKh, nameEn, gender, dateOfBirth, classId, guardianName, guardianPhone, address, notes } = req.body;

    if (!nameKh || !gender || !classId) {
      return res.status(400).json({ error: 'Khmer name, gender, and class are required' });
    }

    const classDoc = await Class.findById(classId);
    if (!classDoc || !classDoc.active) {
      return res.status(400).json({ error: 'Invalid class' });
    }

    // Check teacher access for class
    if (req.user.role === 'admin' && classDoc.teacherId && classDoc.teacherId.toString() !== req.user._id.toString()) {
      // Admin can create for any class
    }

    const code = await Student.getNextCode();

    const student = await Student.create({
      code,
      nameKh: nameKh.trim(),
      nameEn: nameEn?.trim() || '',
      gender,
      dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : null,
      classId,
      guardianName: guardianName?.trim() || '',
      guardianPhone: guardianPhone?.trim() || '',
      address: address?.trim() || '',
      notes: notes?.trim() || '',
    });

    const populated = await Student.findById(student._id).populate('classId', 'name gradeLevel section');
    res.status(201).json(populated);
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ error: 'Student code already exists' });
    }
    console.error('Create student error:', error);
    res.status(500).json({ error: 'Failed to create student' });
  }
});

/**
 * PATCH /api/students/:id
 * Update student (admin/owner)
 */
router.patch('/:id', auth, requireAdmin, async (req, res) => {
  try {
    const studentId = req.params.id;
    const { nameKh, nameEn, gender, dateOfBirth, classId, guardianName, guardianPhone, status, address, notes } = req.body;

    const student = await Student.findById(studentId);
    if (!student) {
      return res.status(404).json({ error: 'Student not found' });
    }

    // Check teacher access
    if (req.user.role === 'teacher') {
      const classDoc = await Class.findById(student.classId);
      if (!classDoc || classDoc.teacherId.toString() !== req.user._id.toString()) {
        return res.status(403).json({ error: 'Not authorized' });
      }
      // Teachers can't change class or status
      if (classId && classId !== student.classId.toString()) {
        return res.status(403).json({ error: 'Cannot change student class' });
      }
      if (status && status !== student.status) {
        return res.status(403).json({ error: 'Cannot change student status' });
      }
    }

    const updates = {};
    if (nameKh !== undefined) updates.nameKh = nameKh.trim();
    if (nameEn !== undefined) updates.nameEn = nameEn?.trim() || '';
    if (gender !== undefined) updates.gender = gender;
    if (dateOfBirth !== undefined) updates.dateOfBirth = dateOfBirth ? new Date(dateOfBirth) : null;
    if (classId !== undefined) {
      const classDoc = await Class.findById(classId);
      if (!classDoc || !classDoc.active) {
        return res.status(400).json({ error: 'Invalid class' });
      }
      updates.classId = classId;
    }
    if (guardianName !== undefined) updates.guardianName = guardianName?.trim() || '';
    if (guardianPhone !== undefined) updates.guardianPhone = guardianPhone?.trim() || '';
    if (status !== undefined) updates.status = status;
    if (address !== undefined) updates.address = address?.trim() || '';
    if (notes !== undefined) updates.notes = notes?.trim() || '';

    const updated = await Student.findByIdAndUpdate(studentId, updates, { new: true })
      .populate('classId', 'name gradeLevel section monthlyFeeCents');

    res.json(updated);
  } catch (error) {
    console.error('Update student error:', error);
    res.status(500).json({ error: 'Failed to update student' });
  }
});

async function attachParentAccounts(students, currentUser) {
  const studentIds = students.map(student => student._id);
  if (!studentIds.length) return;

  const filter = {
    role: 'parent',
    schoolId: currentUser.schoolId,
    studentIds: { $in: studentIds },
  };
  if (currentUser.role === 'parent') filter._id = currentUser._id;

  const parentAccounts = await User.find(filter)
    .select('name email studentIds')
    .lean();
  const parentsByStudentId = new Map(studentIds.map(id => [id.toString(), []]));
  for (const parent of parentAccounts) {
    for (const linkedStudentId of parent.studentIds) {
      const linkedParents = parentsByStudentId.get(linkedStudentId.toString());
      if (linkedParents) {
        linkedParents.push({ _id: parent._id, name: parent.name, email: parent.email });
      }
    }
  }
  for (const student of students) {
    student.parentAccounts = parentsByStudentId.get(student._id.toString()) || [];
  }
}

module.exports = router;