const express = require('express');
const router = express.Router();
const Class = require('../models/Class');
const User = require('../models/User');
const { auth, requireClassManager, requireRole } = require('../middleware/auth');
const requireClassReader = requireRole('owner', 'admin', 'accountant', 'teacher');

/**
 * GET /api/classes
 * Get all active classes with teacher info
 */
router.get('/', auth, requireClassReader, async (req, res) => {
  try {
    let classes;

    if (req.user.role === 'teacher') {
      classes = await Class.getForTeacher(req.user._id, req.user.schoolId);
    } else {
      classes = await Class.getActiveWithTeachers(req.user.schoolId);
    }

    // Add student counts
    const Student = require('../models/Student');
    const classIds = classes.map(c => c._id);
    const counts = await Student.aggregate([
      { $match: { classId: { $in: classIds }, status: 'active' } },
      { $group: { _id: '$classId', count: { $sum: 1 } } },
    ]);

    const countMap = new Map(counts.map(c => [c._id.toString(), c.count]));

    const result = classes.map(c => ({
      ...c.toObject(),
      studentsCount: countMap.get(c._id.toString()) || 0,
    }));

    res.json(result);
  } catch (error) {
    console.error('Get classes error:', error);
    res.status(500).json({ error: 'Failed to fetch classes' });
  }
});

/**
 * POST /api/classes
 * Create a new class (admin/owner only)
 */
router.post('/', auth, requireClassManager, async (req, res) => {
  try {
    const { name, gradeLevel, section, teacherId, monthlyFeeCents } = req.body;

    if (!name || !gradeLevel || !section) {
      return res.status(400).json({ error: 'Name, grade level, and section are required' });
    }

    if (gradeLevel < 1 || gradeLevel > 8) {
      return res.status(400).json({ error: 'Grade level must be between 1 and 8' });
    }

    if (!['A', 'B', 'C', 'D'].includes(section.toUpperCase())) {
      return res.status(400).json({ error: 'Section must be A, B, C, or D' });
    }

    // Check if teacher exists and is a teacher
    if (teacherId) {
      const teacher = await User.findOne({ _id: teacherId, schoolId: req.user.schoolId });
      if (!teacher || teacher.role !== 'teacher') {
        return res.status(400).json({ error: 'Invalid teacher' });
      }
      // Check if teacher already has a class
      const existing = await Class.findOne({ teacherId, schoolId: req.user.schoolId });
      if (existing) {
        return res.status(400).json({ error: 'Teacher already assigned to a class' });
      }
    }

    const classDoc = await Class.create({
      name: name.trim(),
      gradeLevel,
      section: section.toUpperCase(),
      schoolId: req.user.schoolId,
      teacherId: teacherId || null,
      monthlyFeeCents: monthlyFeeCents || 4000,
    });

    // Update teacher's class reference
    if (teacherId) {
      await User.findByIdAndUpdate(teacherId, { teacherClassId: classDoc._id });
    }

    const populated = await Class.findById(classDoc._id).populate('teacherId', 'name email');
    res.status(201).json(populated);
  } catch (error) {
    if (error.code === 11000) {
      if (error.keyPattern?.teacherId) {
        return res.status(409).json({ error: 'Teacher is already assigned to a class' });
      }
      return res.status(409).json({ error: 'Class already exists for this grade and section' });
    }
    console.error('Create class error:', error);
    res.status(500).json({ error: 'Failed to create class' });
  }
});

/**
 * PATCH /api/classes/:id
 * Update a class (school administrators only)
 */
router.patch('/:id', auth, requireClassManager, async (req, res) => {
  try {
    const { name, gradeLevel, section, teacherId, monthlyFeeCents, active } = req.body;
    const classId = req.params.id;

    const classDoc = await Class.findOne({ _id: classId, schoolId: req.user.schoolId });
    if (!classDoc) {
      return res.status(404).json({ error: 'Class not found' });
    }

    const updates = {};
    if (name !== undefined) updates.name = name.trim();
    if (gradeLevel !== undefined) {
      if (gradeLevel < 1 || gradeLevel > 8) {
        return res.status(400).json({ error: 'Grade level must be between 1 and 8' });
      }
      updates.gradeLevel = gradeLevel;
    }
    if (section !== undefined) {
      if (!['A', 'B', 'C', 'D'].includes(section.toUpperCase())) {
        return res.status(400).json({ error: 'Section must be A, B, C, or D' });
      }
      updates.section = section.toUpperCase();
    }
    if (monthlyFeeCents !== undefined) {
      if (monthlyFeeCents < 0) {
        return res.status(400).json({ error: 'Monthly fee cannot be negative' });
      }
      updates.monthlyFeeCents = monthlyFeeCents;
    }
    if (active !== undefined) updates.active = active;

    // Handle teacher assignment
    if (teacherId !== undefined) {
      if (teacherId === null || teacherId === '') {
        // Remove teacher
        if (classDoc.teacherId) {
          await User.findOneAndUpdate(
            { _id: classDoc.teacherId, schoolId: req.user.schoolId },
            { teacherClassId: null }
          );
        }
        updates.teacherId = null;
      } else {
        const teacher = await User.findOne({ _id: teacherId, schoolId: req.user.schoolId });
        if (!teacher || teacher.role !== 'teacher') {
          return res.status(400).json({ error: 'Invalid teacher' });
        }
        // Check if teacher already has another class
        const existing = await Class.findOne({
          teacherId,
          schoolId: req.user.schoolId,
          _id: { $ne: classId },
        });
        if (existing) {
          return res.status(400).json({ error: 'Teacher already assigned to another class' });
        }
        // Remove from previous class if any
        if (classDoc.teacherId && classDoc.teacherId.toString() !== String(teacherId)) {
          await User.findOneAndUpdate(
            { _id: classDoc.teacherId, schoolId: req.user.schoolId },
            { teacherClassId: null }
          );
        }
        updates.teacherId = teacherId;
        await User.findOneAndUpdate(
          { _id: teacherId, schoolId: req.user.schoolId },
          { teacherClassId: classId }
        );
      }
    }

    const updated = await Class.findByIdAndUpdate(classId, updates, { new: true })
      .populate('teacherId', 'name email');

    res.json(updated);
  } catch (error) {
    if (error.code === 11000) {
      if (error.keyPattern?.teacherId) {
        return res.status(409).json({ error: 'Teacher is already assigned to a class' });
      }
      return res.status(409).json({ error: 'Class already exists for this grade and section' });
    }
    console.error('Update class error:', error);
    res.status(500).json({ error: 'Failed to update class' });
  }
});

module.exports = router;