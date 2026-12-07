const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const ExtraClass = require('../models/ExtraClass');
const StudentFeeCharge = require('../models/StudentFeeCharge');
const Student = require('../models/Student');
const Class = require('../models/Class');
const User = require('../models/User');
const { auth, requireRole } = require('../middleware/auth');

const managers = requireRole('owner', 'admin', 'accountant');
const readers = requireRole('owner', 'admin', 'accountant', 'teacher');

function isMoney(value) {
  const amount = Number(value);
  return Number.isFinite(amount)
    && amount >= 0.01
    && Number.isSafeInteger(Math.round(amount * 100))
    && Math.abs(amount * 100 - Math.round(amount * 100)) < 1e-7;
}

function validId(value) {
  return mongoose.Types.ObjectId.isValid(value);
}

router.get('/fees', auth, managers, async (req, res) => {
  if (!req.user.schoolId) {
    return res.status(403).json({ error: 'Your account is not assigned to a school' });
  }
  const { month, classId, status } = req.query;
  if (month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return res.status(400).json({ error: 'Month must use YYYY-MM format' });
  }
  if (classId && !validId(classId)) {
    return res.status(400).json({ error: 'Invalid school class ID' });
  }
  if (status && !['unpaid', 'partial', 'paid'].includes(status)) {
    return res.status(400).json({ error: 'Invalid fee status' });
  }
  try {
    const filter = { schoolId: req.user.schoolId, category: 'extra_class' };
    if (month) filter.month = month;
    if (classId) filter.classId = classId;
    if (status) filter.status = status;
    const charges = await StudentFeeCharge.find(filter)
      .populate('studentId', 'code nameKh nameEn')
      .populate('classId', 'name gradeLevel section')
      .populate('extraClassId', 'name')
      .sort({ month: -1, createdAt: -1 })
      .limit(500)
      .lean();
    res.json(charges);
  } catch (error) {
    console.error('Get extra class fees error:', error);
    res.status(500).json({ error: 'Failed to fetch extra class fees' });
  }
});

function findClassForUser(id, user) {
  const filter = { _id: id, schoolId: user.schoolId };
  if (user.role === 'teacher') filter.teacherId = user._id;
  return ExtraClass.findOne(filter);
}

router.get('/students', auth, managers, async (req, res) => {
  if (!req.user.schoolId) {
    return res.status(403).json({ error: 'Your account is not assigned to a school' });
  }
  try {
    const classes = await Class.find({ schoolId: req.user.schoolId, active: true })
      .select('_id')
      .lean();
    const classIds = classes.map(item => item._id);
    const filter = { classId: { $in: classIds }, status: 'active' };
    if (req.query.classId) {
      if (!validId(req.query.classId) || !classIds.some(id => id.toString() === req.query.classId)) {
        return res.status(400).json({ error: 'Invalid class' });
      }
      filter.classId = req.query.classId;
    }
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      filter.$or = [{ code: regex }, { nameKh: regex }, { nameEn: regex }];
    }
    const students = await Student.find(filter)
      .select('code nameKh nameEn classId')
      .populate('classId', 'name gradeLevel section')
      .sort({ code: 1 })
      .limit(500)
      .lean();
    res.json(students);
  } catch (error) {
    console.error('Get extra class students error:', error);
    res.status(500).json({ error: 'Failed to fetch students' });
  }
});

router.get('/', auth, readers, async (req, res) => {
  if (!req.user.schoolId) {
    return res.status(403).json({ error: 'Your account is not assigned to a school' });
  }
  try {
    const filter = { schoolId: req.user.schoolId };
    if (req.user.role === 'teacher') filter.teacherId = req.user._id;
    const classes = await ExtraClass.find(filter)
      .populate('teacherId', 'name email')
      .populate('enrolledStudents.studentId', 'code nameKh nameEn classId')
      .sort({ status: 1, name: 1 });
    res.json(classes.map(extraClass => extraClass.toJSON()));
  } catch (error) {
    console.error('Get extra classes error:', error);
    res.status(500).json({ error: 'Failed to fetch extra classes' });
  }
});

router.post('/', auth, managers, async (req, res) => {
  if (!req.user.schoolId) {
    return res.status(403).json({ error: 'Your account is not assigned to a school' });
  }
  const {
    name,
    schedule = '',
    timeSlot,
    teacherId,
    monthlyFee,
    durationMonths = 10,
    academicYear,
  } = req.body || {};
  const resolvedSchedule = schedule || timeSlot || '';
  if (typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ error: 'Class name is required' });
  }
  if (typeof resolvedSchedule !== 'string' || resolvedSchedule.length > 200) {
    return res.status(400).json({ error: 'Schedule must be 200 characters or fewer' });
  }
  if (!validId(teacherId)) {
    return res.status(400).json({ error: 'A valid teacher is required' });
  }
  if (!isMoney(monthlyFee)) {
    return res.status(400).json({ error: 'Monthly fee must be a positive USD amount with at most two decimal places' });
  }
  if (!Number.isInteger(Number(durationMonths)) || Number(durationMonths) < 1 || Number(durationMonths) > 120) {
    return res.status(400).json({ error: 'Duration must be a whole number between 1 and 120 months' });
  }
  if (academicYear !== undefined && (typeof academicYear !== 'string' || academicYear.trim().length > 20)) {
    return res.status(400).json({ error: 'Academic year must be 20 characters or fewer' });
  }
  try {
    const teacher = await User.findOne({
      _id: teacherId,
      schoolId: req.user.schoolId,
      role: 'teacher',
      active: true,
    }).select('_id');
    if (!teacher) return res.status(400).json({ error: 'Select an active teacher from your school' });

    const extraClass = await ExtraClass.create({
      schoolId: req.user.schoolId,
      name: name.trim(),
      schedule: resolvedSchedule.trim(),
      teacherId,
      monthlyFee: Math.round(Number(monthlyFee) * 100) / 100,
      durationMonths: Number(durationMonths),
      ...(academicYear !== undefined ? { academicYear: academicYear.trim() } : {}),
    });
    await extraClass.populate('teacherId', 'name email');
    res.status(201).json(extraClass.toJSON());
  } catch (error) {
    console.error('Create extra class error:', error);
    res.status(500).json({ error: 'Failed to create extra class' });
  }
});

router.put('/:id', auth, managers, async (req, res) => {
  if (!req.user.schoolId) {
    return res.status(403).json({ error: 'Your account is not assigned to a school' });
  }
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Invalid extra class ID' });
  try {
    const extraClass = await ExtraClass.findOne({ _id: req.params.id, schoolId: req.user.schoolId });
    if (!extraClass) return res.status(404).json({ error: 'Extra class not found' });

    const body = req.body || {};
    if (body.name !== undefined) {
      if (typeof body.name !== 'string' || !body.name.trim()) {
        return res.status(400).json({ error: 'Class name is required' });
      }
      extraClass.name = body.name.trim();
    }
    const schedule = body.schedule !== undefined ? body.schedule : body.timeSlot;
    if (schedule !== undefined) {
      if (typeof schedule !== 'string' || schedule.length > 200) {
        return res.status(400).json({ error: 'Schedule must be 200 characters or fewer' });
      }
      extraClass.schedule = schedule.trim();
    }
    if (body.monthlyFee !== undefined) {
      if (!isMoney(body.monthlyFee)) {
        return res.status(400).json({ error: 'Monthly fee must be a positive USD amount with at most two decimal places' });
      }
      extraClass.monthlyFee = Math.round(Number(body.monthlyFee) * 100) / 100;
    }
    if (body.durationMonths !== undefined) {
      if (!Number.isInteger(Number(body.durationMonths))
        || Number(body.durationMonths) < 1
        || Number(body.durationMonths) > 120) {
        return res.status(400).json({ error: 'Duration must be a whole number between 1 and 120 months' });
      }
      extraClass.durationMonths = Number(body.durationMonths);
    }
    if (body.academicYear !== undefined) {
      if (typeof body.academicYear !== 'string' || body.academicYear.trim().length > 20) {
        return res.status(400).json({ error: 'Academic year must be 20 characters or fewer' });
      }
      extraClass.academicYear = body.academicYear.trim();
    }
    if (body.status !== undefined) {
      if (!['active', 'archived'].includes(body.status)) {
        return res.status(400).json({ error: 'Status must be active or archived' });
      }
      extraClass.status = body.status;
    }
    if (body.teacherId !== undefined) {
      if (!validId(body.teacherId)) {
        return res.status(400).json({ error: 'A valid teacher is required' });
      }
      const teacher = await User.findOne({
        _id: body.teacherId,
        schoolId: req.user.schoolId,
        role: 'teacher',
        active: true,
      }).select('_id');
      if (!teacher) return res.status(400).json({ error: 'Select an active teacher from your school' });
      extraClass.teacherId = body.teacherId;
    }

    await extraClass.save();
    await extraClass.populate('teacherId', 'name email');
    res.json(extraClass.toJSON());
  } catch (error) {
    console.error('Update extra class error:', error);
    res.status(500).json({ error: 'Failed to update extra class' });
  }
});

router.post('/:id/enroll', auth, managers, async (req, res) => {
  if (!req.user.schoolId) {
    return res.status(403).json({ error: 'Your account is not assigned to a school' });
  }
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Invalid extra class ID' });
  try {
    const extraClass = await ExtraClass.findOne({ _id: req.params.id, schoolId: req.user.schoolId });
    if (!extraClass) return res.status(404).json({ error: 'Extra class not found' });
    if (extraClass.status !== 'active') {
      return res.status(409).json({ error: 'Archived extra classes cannot enroll students' });
    }

    const { studentId, studentIds, classId, allStudents } = req.body || {};
    let ids = Array.isArray(studentIds) ? studentIds : studentId ? [studentId] : [];
    if (allStudents === true) {
      if (!validId(classId)) return res.status(400).json({ error: 'A valid school class is required' });
      const schoolClass = await Class.findOne({
        _id: classId,
        schoolId: req.user.schoolId,
        active: true,
      }).select('_id');
      if (!schoolClass) return res.status(404).json({ error: 'Active school class not found' });
      ids = await Student.find({
        classId,
        status: 'active',
      }).distinct('_id');
    }
    if (!ids.length || ids.length > 500 || ids.some(id => !validId(id))) {
      return res.status(400).json({ error: 'Select between 1 and 500 valid students' });
    }
    ids = [...new Set(ids.map(String))];
    const schoolClassIds = await Class.find({ schoolId: req.user.schoolId }).distinct('_id');
    const students = await Student.find({
      _id: { $in: ids },
      classId: { $in: schoolClassIds },
      status: 'active',
    }).select('_id');
    if (students.length !== ids.length) {
      return res.status(400).json({ error: 'Every selected student must be active and belong to your school' });
    }

    const enrollmentById = new Map(
      extraClass.enrolledStudents.map(enrollment => [enrollment.studentId.toString(), enrollment])
    );
    let enrolledCount = 0;
    ids.forEach(id => {
      const existing = enrollmentById.get(id);
      if (existing?.status === 'active') return;
      if (existing) {
        existing.status = 'active';
        existing.enrolledAt = new Date();
      } else {
        extraClass.enrolledStudents.push({ studentId: id, status: 'active' });
      }
      enrolledCount++;
    });
    await extraClass.save();
    res.json({ success: true, enrolledCount, class: extraClass.toJSON() });
  } catch (error) {
    console.error('Enroll extra class students error:', error);
    res.status(500).json({ error: 'Failed to enroll students' });
  }
});

router.delete('/:id/enroll/:studentId', auth, managers, async (req, res) => {
  if (!req.user.schoolId) {
    return res.status(403).json({ error: 'Your account is not assigned to a school' });
  }
  if (!validId(req.params.id) || !validId(req.params.studentId)) {
    return res.status(400).json({ error: 'Invalid extra class or student ID' });
  }
  try {
    const extraClass = await ExtraClass.findOne({
      _id: req.params.id,
      schoolId: req.user.schoolId,
    });
    if (!extraClass) return res.status(404).json({ error: 'Extra class not found' });
    const enrollment = extraClass.enrolledStudents.find(
      item => item.studentId.toString() === req.params.studentId
    );
    if (!enrollment || enrollment.status !== 'active') {
      return res.status(404).json({ error: 'Active enrollment not found' });
    }
    enrollment.status = 'inactive';
    await extraClass.save();
    res.json({ success: true, class: extraClass.toJSON() });
  } catch (error) {
    console.error('Unenroll extra class student error:', error);
    res.status(500).json({ error: 'Failed to remove student from extra class' });
  }
});

router.post('/:id/generate-fees', auth, managers, async (req, res) => {
  if (!req.user.schoolId) {
    return res.status(403).json({ error: 'Your account is not assigned to a school' });
  }
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Invalid extra class ID' });
  const month = typeof req.body?.month === 'string' ? req.body.month.trim() : '';
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return res.status(400).json({ error: 'Month must use YYYY-MM format' });
  }
  try {
    const extraClass = await ExtraClass.findOne({
      _id: req.params.id,
      schoolId: req.user.schoolId,
      status: 'active',
    });
    if (!extraClass) return res.status(404).json({ error: 'Active extra class not found' });

    const studentIds = extraClass.enrolledStudents
      .filter(enrollment => enrollment.status === 'active')
      .map(enrollment => enrollment.studentId);
    const schoolClassIds = await Class.find({ schoolId: req.user.schoolId }).distinct('_id');
    const students = await Student.find({
      _id: { $in: studentIds },
      classId: { $in: schoolClassIds },
      status: 'active',
    })
      .select('_id classId')
      .lean();
    const results = { created: 0, skipped: 0, errors: [] };
    const feeCents = Math.round(extraClass.monthlyFee * 100);

    for (const student of students) {
      const filter = {
        schoolId: req.user.schoolId,
        extraClassId: extraClass._id,
        studentId: student._id,
        month,
      };
      try {
        const existing = await StudentFeeCharge.findOne(filter).select('_id').lean();
        if (existing) {
          results.skipped++;
          continue;
        }
        await StudentFeeCharge.create({
          ...filter,
          classId: student.classId,
          assignedByTeacherId: extraClass.teacherId,
          itemNameKm: `${extraClass.name} - ${month}`,
          itemNameEn: `${extraClass.name} - ${month}`,
          category: 'extra_class',
          quantity: 1,
          unitPriceUsd: feeCents / 100,
          totalAmountUsd: feeCents / 100,
          paidAmountUsd: 0,
          pendingAmountUsd: 0,
          remainingAmountUsd: feeCents / 100,
          status: 'unpaid',
        });
        results.created++;
      } catch (error) {
        if (error.code === 11000) {
          results.skipped++;
          continue;
        }
        results.errors.push({ studentId: student._id, error: error.message });
      }
    }

    res.json({
      message: `Generated ${results.created} extra class fees, skipped ${results.skipped} existing`,
      ...results,
    });
  } catch (error) {
    console.error('Generate extra class fees error:', error);
    res.status(500).json({ error: 'Failed to generate extra class fees' });
  }
});

router.get('/:id', auth, readers, async (req, res) => {
  if (!req.user.schoolId) {
    return res.status(403).json({ error: 'Your account is not assigned to a school' });
  }
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Invalid extra class ID' });
  try {
    const extraClass = await findClassForUser(req.params.id, req.user)
      .populate('teacherId', 'name email')
      .populate('enrolledStudents.studentId', 'code nameKh nameEn classId');
    if (!extraClass) return res.status(404).json({ error: 'Extra class not found' });
    res.json(extraClass.toJSON());
  } catch (error) {
    console.error('Get extra class error:', error);
    res.status(500).json({ error: 'Failed to fetch extra class' });
  }
});

module.exports = router;
