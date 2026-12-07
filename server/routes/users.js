const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const User = require('../models/User');
const Student = require('../models/Student');
const Class = require('../models/Class');
const bcrypt = require('bcryptjs');
const { auth, requireAdmin, requireOwner } = require('../middleware/auth');

/**
 * GET /api/users
 * List same-school staff or parent accounts for owners and admins
 */
router.get('/', auth, async (req, res) => {
  try {
    if (!req.user.schoolId) {
      return res.status(403).json({ error: 'Your account is not assigned to a school' });
    }

    let filter = {};
    if (req.query.role === 'staff') {
      if (!['owner', 'admin'].includes(req.user.role)) {
        return res.status(403).json({ error: 'Insufficient permissions' });
      }
      filter = {
        role: { $in: ['owner', 'admin', 'teacher'] },
        schoolId: req.user.schoolId,
      };
    } else if (req.query.role === 'teacher') {
      if (!['owner', 'admin', 'accountant'].includes(req.user.role)) {
        return res.status(403).json({ error: 'Insufficient permissions' });
      }
      filter = { role: 'teacher', schoolId: req.user.schoolId };
    } else if (req.query.role === 'parent') {
      if (!['owner', 'admin'].includes(req.user.role)) {
        return res.status(403).json({ error: 'Insufficient permissions' });
      }
      filter = await getParentAccountFilter(req.user.schoolId);
    } else if (req.user.role === 'owner') {
      filter = req.query.role
        ? { role: req.query.role, schoolId: req.user.schoolId }
        : await getSchoolUserFilter(req.user.schoolId);
    } else {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }

    const users = await User.find(filter)
      .select('-passwordHash')
      .populate({
        path: 'studentIds',
        select: 'code nameKh nameEn classId',
        populate: { path: 'classId', select: 'name gradeLevel section' },
      })
      .sort({ createdAt: -1 })
      .lean();

    res.json(users.map(addParentChildren));
  } catch (error) {
    console.error('Get users error:', error);
    res.status(500).json({ error: 'Failed to fetch users' });
  }
});

async function getParentAccountFilter(schoolId) {
  const schoolStudentIds = await getSchoolStudentIds(schoolId);
  const schoolParentFilters = [{ schoolId }];
  if (schoolStudentIds.length) {
    schoolParentFilters.push({
      schoolId: { $in: [null] },
      studentIds: { $in: schoolStudentIds },
    });
  }
  return { role: 'parent', $or: schoolParentFilters };
}

async function getSchoolUserFilter(schoolId) {
  const schoolStudentIds = await getSchoolStudentIds(schoolId);
  const schoolUserFilters = [{ schoolId }];
  if (schoolStudentIds.length) {
    schoolUserFilters.push({
      role: 'parent',
      schoolId: { $in: [null] },
      studentIds: { $in: schoolStudentIds },
    });
  }
  return { $or: schoolUserFilters };
}

async function getSchoolStudentIds(schoolId) {
  if (!schoolId) return [];
  const classIds = await Class.find({ schoolId }).distinct('_id');
  if (!classIds.length) return [];
  return Student.find({ classId: { $in: classIds } }).distinct('_id');
}

/**
 * POST /api/users
 * Create a new user (admins may create parent accounts only)
 */
router.post('/', auth, requireAdmin, async (req, res) => {
  const createdStudentIds = [];
  let createdUserId = null;

  try {
    const {
      name,
      email,
      password,
      role,
      active,
      studentIds = [],
      existingStudentIds,
      newStudents,
      students,
      parentPhone = '',
      bankName = '',
      bankAccountNumber = '',
    } = req.body;

    if (!name || !email || !password || !role) {
      return res.status(400).json({ error: 'Name, email, password, and role are required' });
    }
    if (parentPhone !== '' && parentPhone !== null && typeof parentPhone !== 'string') {
      return res.status(400).json({ error: 'Parent phone must be a string' });
    }
    if (typeof parentPhone === 'string' && parentPhone.trim().length > 20) {
      return res.status(400).json({ error: 'Parent phone must be 20 characters or fewer' });
    }
    if (typeof bankName !== 'string' || bankName.trim().length > 100) {
      return res.status(400).json({ error: 'Bank name must be 100 characters or fewer' });
    }
    if (typeof bankAccountNumber !== 'string' || bankAccountNumber.trim().length > 40) {
      return res.status(400).json({ error: 'Bank account number must be 40 characters or fewer' });
    }

    if (!['owner', 'admin', 'accountant', 'teacher', 'parent'].includes(role)) {
      return res.status(400).json({ error: 'Invalid role' });
    }
    if (req.user.role === 'admin' && role !== 'parent') {
      return res.status(403).json({ error: 'Admins may only create parent accounts' });
    }

    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }

    let linkedStudentIds = [];
    let studentsToCreate = [];
    const normalizedParentPhone = typeof parentPhone === 'string' ? parentPhone.trim() : '';
    if (role === 'parent') {
      const submittedNewStudents = newStudents === undefined
        ? (students === undefined ? [] : students)
        : newStudents;
      if (!Array.isArray(submittedNewStudents)) {
        return res.status(400).json({ error: 'New students must be provided as an array' });
      }

      const existingIds = existingStudentIds === undefined ? studentIds : existingStudentIds;
      const existingValidation = await validateParentStudents(existingIds, req.user.schoolId);
      if (existingValidation.error) {
        return res.status(400).json({ error: existingValidation.error });
      }

      const newStudentValidation = await validateNewStudents(submittedNewStudents, req.user.schoolId);
      if (newStudentValidation.error) {
        return res.status(400).json({ error: newStudentValidation.error });
      }
      studentsToCreate = newStudentValidation.students;
      linkedStudentIds = existingValidation.studentIds;
    }

    // Check if email exists
    const existing = await User.findOne({ email: email.toLowerCase().trim() });
    if (existing) {
      return res.status(409).json({ error: 'Email already exists' });
    }

    await createParentStudents(studentsToCreate, {
      schoolId: req.user.schoolId,
      parentName: name.trim(),
      parentEmail: email.toLowerCase().trim(),
      parentPhone: normalizedParentPhone,
    }, createdStudentIds);

    const finalStudentIds = [...linkedStudentIds, ...createdStudentIds];
    if (role === 'parent' && finalStudentIds.length === 0) {
      return res.status(400).json({ error: 'At least one student must be linked to a parent account' });
    }

    const user = await User.create({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      ...(role === 'parent' && normalizedParentPhone ? { phone: normalizedParentPhone } : {}),
      ...(role === 'teacher' ? {
        bankName: bankName.trim(),
        bankAccountNumber: bankAccountNumber.trim(),
      } : {}),
      schoolId: req.user.schoolId,
      passwordHash: await bcrypt.hash(password, 12),
      role,
      studentIds: finalStudentIds,
      active: active !== false,
    });
    createdUserId = user._id;

    const userResponse = await User.findById(user._id)
      .select('-passwordHash')
      .populate({
        path: 'studentIds',
        select: 'code nameKh nameEn classId',
        populate: { path: 'classId', select: 'name gradeLevel section' },
      })
      .lean();
    if (!userResponse) {
      throw new Error('Created user could not be loaded');
    }
    if (linkedStudentIds.length) {
      await Student.updateMany(
        { _id: { $in: linkedStudentIds } },
        { $set: { parentName: name.trim(), parentEmail: email.toLowerCase().trim() } }
      );
    }

    res.status(201).json(addParentChildren(userResponse));
  } catch (err) {
    if (createdUserId) {
      try {
        await User.deleteOne({ _id: createdUserId });
      } catch (cleanupError) {
        console.error('Failed to clean up parent account after creation error:', cleanupError);
      }
    }
    if (createdStudentIds.length) {
      try {
        await Student.deleteMany({ _id: { $in: createdStudentIds } });
      } catch (cleanupError) {
        console.error('Failed to clean up new students after parent creation error:', cleanupError);
      }
    }
    console.error('Create user error:', err);
    res.status(400).json({ error: err.message });
  }
});

/**
 * PATCH/PUT /api/users/:id
 * Update user (owner only)
 */
async function updateUser(req, res) {
  const createdStudentIds = [];
  let userUpdated = false;

  try {
    const userId = req.params.id;
    const {
      name,
      email,
      role,
      active,
      studentIds,
      existingStudentIds,
      newStudents,
      students,
      parentPhone,
      bankName,
      bankAccountNumber,
    } = req.body;

    // Can't modify yourself
    if (userId === req.user._id.toString()) {
      return res.status(400).json({ error: 'Cannot modify your own account' });
    }

    const user = await User.findOne({ _id: userId, schoolId: req.user.schoolId });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const updates = {};
    if (name !== undefined) updates.name = name.trim();
    if (email !== undefined) {
      const existing = await User.findOne({ email: email.toLowerCase(), _id: { $ne: userId } });
      if (existing) {
        return res.status(409).json({ error: 'Email already exists' });
      }
      updates.email = email.toLowerCase().trim();
    }
    if (parentPhone !== undefined) {
      if (parentPhone !== null && typeof parentPhone !== 'string') {
        return res.status(400).json({ error: 'Parent phone must be a string' });
      }
      if (typeof parentPhone === 'string' && parentPhone.trim().length > 20) {
        return res.status(400).json({ error: 'Parent phone must be 20 characters or fewer' });
      }
      updates.phone = typeof parentPhone === 'string' ? parentPhone.trim() : '';
    }
    if (bankName !== undefined && (typeof bankName !== 'string' || bankName.trim().length > 100)) {
      return res.status(400).json({ error: 'Bank name must be a string of 100 characters or fewer' });
    }
    if (bankAccountNumber !== undefined
      && (typeof bankAccountNumber !== 'string' || bankAccountNumber.trim().length > 40)) {
      return res.status(400).json({ error: 'Bank account number must be a string of 40 characters or fewer' });
    }
    if (role !== undefined) {
      if (!['owner', 'admin', 'accountant', 'teacher', 'parent'].includes(role)) {
        return res.status(400).json({ error: 'Invalid role' });
      }
      updates.role = role;
    }
    if (active !== undefined) updates.active = active;
    const updatedRole = role !== undefined ? role : user.role;
    if (updatedRole === 'teacher') {
      if (bankName !== undefined) updates.bankName = bankName.trim();
      if (bankAccountNumber !== undefined) updates.bankAccountNumber = bankAccountNumber.trim();
    } else if (user.role === 'teacher') {
      updates.bankName = '';
      updates.bankAccountNumber = '';
    }
    let existingLinkedStudentIds = [];
    let finalStudentIds = [];
    let parentName = updates.name !== undefined ? updates.name : user.name;
    let parentEmail = updates.email !== undefined ? updates.email : user.email;
    const normalizedParentPhone = updates.phone !== undefined ? updates.phone : (user.phone || '');

    if (updatedRole === 'parent') {
      const submittedNewStudents = newStudents === undefined
        ? (students === undefined ? [] : students)
        : newStudents;
      if (!Array.isArray(submittedNewStudents)) {
        return res.status(400).json({ error: 'New students must be provided as an array' });
      }

      const selectedStudentIds = studentIds !== undefined
        ? studentIds
        : existingStudentIds !== undefined
          ? existingStudentIds
          : user.studentIds;
      const existingValidation = await validateParentStudents(selectedStudentIds, req.user.schoolId);
      if (existingValidation.error) {
        return res.status(400).json({ error: existingValidation.error });
      }
      const newStudentValidation = await validateNewStudents(submittedNewStudents, req.user.schoolId);
      if (newStudentValidation.error) {
        return res.status(400).json({ error: newStudentValidation.error });
      }

      existingLinkedStudentIds = existingValidation.studentIds;
      await createParentStudents(newStudentValidation.students, {
        schoolId: req.user.schoolId,
        parentName,
        parentEmail,
        parentPhone: normalizedParentPhone,
      }, createdStudentIds);
      finalStudentIds = [...existingLinkedStudentIds, ...createdStudentIds];
      if (finalStudentIds.length === 0) {
        return res.status(400).json({ error: 'At least one student must be linked to a parent account' });
      }
      updates.studentIds = finalStudentIds;
    } else if (studentIds !== undefined || existingStudentIds !== undefined || user.role === 'parent') {
      updates.studentIds = [];
    }

    const updated = await User.findOneAndUpdate(
      { _id: userId, schoolId: req.user.schoolId },
      updates,
      { new: true }
    ).select('-passwordHash');
    if (!updated) {
      return res.status(404).json({ error: 'User not found' });
    }
    userUpdated = true;

    if (existingLinkedStudentIds.length) {
      await Student.updateMany(
        { _id: { $in: existingLinkedStudentIds } },
        {
          $set: {
            parentName,
            parentEmail,
            parentPhone: normalizedParentPhone,
            guardianName: parentName,
            guardianPhone: normalizedParentPhone,
          },
        }
      );
    }

    const updatedResponse = await User.findById(updated._id)
      .select('-passwordHash')
      .populate({
        path: 'studentIds',
        select: 'code nameKh nameEn classId',
        populate: { path: 'classId', select: 'name gradeLevel section' },
      })
      .lean();
    if (!updatedResponse) {
      throw new Error('Updated user could not be loaded');
    }
    res.json(addParentChildren(updatedResponse));
  } catch (error) {
    console.error('Update user error:', error);
    res.status(500).json({ error: 'Failed to update user' });
  } finally {
    if (!userUpdated && createdStudentIds.length) {
      try {
        await Student.deleteMany({ _id: { $in: createdStudentIds } });
      } catch (cleanupError) {
        console.error('Failed to clean up new students after user update error:', cleanupError);
      }
    }
  }
}

router.patch('/:id', auth, requireOwner, updateUser);
router.put('/:id', auth, requireOwner, updateUser);

router.delete('/:id', auth, requireOwner, async (req, res) => {
  try {
    if (req.params.id === req.user._id.toString()) {
      return res.status(400).json({ error: 'Cannot delete your own account' });
    }

    const deletedParent = await User.findOneAndDelete({
      _id: req.params.id,
      schoolId: req.user.schoolId,
      role: 'parent',
    }).select('_id');
    if (!deletedParent) {
      return res.status(404).json({ error: 'Parent account not found' });
    }

    res.json({ message: 'Parent account deleted successfully' });
  } catch (error) {
    console.error('Delete parent account error:', error);
    res.status(500).json({ error: 'Failed to delete parent account' });
  }
});

function addParentChildren(user) {
  if (!user || user.role !== 'parent') return user;

  const students = (Array.isArray(user.studentIds) ? user.studentIds : [])
    .filter(student => student && student._id)
    .map(student => {
      const classInfo = student.classId && typeof student.classId === 'object'
        ? {
          ...student.classId,
          grade: student.classId.grade ?? student.classId.gradeLevel,
        }
        : null;
      const fullName = student.nameKh
        ? `${student.nameKh}${student.nameEn ? ` (${student.nameEn})` : ''}`
        : (student.nameEn || '');

      return {
        ...student,
        name: fullName,
        studentCode: student.code || student.studentCode || '',
        classId: classInfo,
      };
    });

  return { ...user, studentIds: students, students };
}

async function validateParentStudents(studentIds, schoolId) {
  if (!Array.isArray(studentIds)) {
    return { error: 'Selected student IDs must be provided as an array' };
  }
  if (!studentIds.length) return { studentIds: [] };

  const ids = [...new Set(studentIds.map(String))];
  if (ids.some(id => !mongoose.Types.ObjectId.isValid(id))) {
    return { error: 'One or more selected student IDs are invalid' };
  }
  const students = await Student.find({ _id: { $in: ids } })
    .select('_id classId')
    .populate('classId', 'schoolId');

  if (students.length !== ids.length) {
    return { error: 'One or more selected students were not found' };
  }

  const schoolIdString = schoolId ? schoolId.toString() : '';
  const belongsToSchool = students.every(student => {
    const studentSchoolId = student.classId?.schoolId;
    return (studentSchoolId ? studentSchoolId.toString() : '') === schoolIdString;
  });
  if (!belongsToSchool) {
    return { error: 'Selected students must belong to your school' };
  }

  return { studentIds: students.map(student => student._id) };
}

async function validateNewStudents(newStudents, schoolId) {
  const students = [];
  for (const student of newStudents) {
    if (!student || typeof student !== 'object' || Array.isArray(student)) {
      return { error: 'Each new student must be an object' };
    }
    if ((student.khmerName !== undefined && typeof student.khmerName !== 'string')
      || (student.englishName !== undefined && typeof student.englishName !== 'string')
      || (student.gender !== undefined && typeof student.gender !== 'string')
      || (student.classId !== undefined && typeof student.classId !== 'string')) {
      return { error: 'New student fields have invalid types' };
    }

    const khmerName = student.khmerName?.trim() || '';
    const englishName = student.englishName?.trim() || '';
    const gender = student.gender || '';
    const classId = student.classId || '';
    if (!khmerName && !englishName && !gender && !classId) continue;

    if (!khmerName) return { error: 'Khmer name is required for each new student' };
    if (khmerName.length > 100 || englishName.length > 100) {
      return { error: 'Student names must be 100 characters or fewer' };
    }
    if (!['male', 'female'].includes(gender)) {
      return { error: 'A valid gender is required for each new student' };
    }
    if (!mongoose.Types.ObjectId.isValid(classId)) {
      return { error: 'A valid class is required for each new student' };
    }

    students.push({ khmerName, englishName, gender, classId });
  }

  if (students.length) {
    const classIds = [...new Set(students.map(student => student.classId))];
    const classes = await Class.find({
      _id: { $in: classIds },
      schoolId,
      active: true,
    }).select('_id').lean();
    if (classes.length !== classIds.length) {
      return { error: 'New students must be assigned to an active class in your school' };
    }
  }

  return { students };
}

async function createParentStudents(students, parent, createdStudentIds) {
  for (const studentData of students) {
    const code = await Student.getNextCode();
    const student = await Student.create({
      code,
      nameKh: studentData.khmerName,
      nameEn: studentData.englishName,
      gender: studentData.gender,
      classId: studentData.classId,
      schoolId: parent.schoolId,
      parentName: parent.parentName,
      parentEmail: parent.parentEmail,
      parentPhone: parent.parentPhone,
      guardianName: parent.parentName,
      guardianPhone: parent.parentPhone,
    });
    createdStudentIds.push(student._id);
  }
}

/**
 * POST /api/users/:id/reset-password
 * Reset user password (owner only)
 */
router.post('/:id/reset-password', auth, requireOwner, async (req, res) => {
  try {
    const { password } = req.body;

    if (!password || password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }

    const userId = req.params.id;
    if (userId === req.user._id.toString()) {
      return res.status(400).json({ error: 'Use profile settings to change your own password' });
    }

    const user = await User.findOne({ _id: userId, schoolId: req.user.schoolId });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    user.password = password;
    await user.save();

    res.json({ message: 'Password reset successfully' });
  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({ error: 'Failed to reset password' });
  }
});

/**
 * POST /api/users/:id/deactivate
 * Deactivate/reactivate user (owner only)
 */
router.post('/:id/deactivate', auth, requireOwner, async (req, res) => {
  try {
    const userId = req.params.id;

    if (userId === req.user._id.toString()) {
      return res.status(400).json({ error: 'Cannot deactivate your own account' });
    }

    const user = await User.findOne({ _id: userId, schoolId: req.user.schoolId });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    user.active = !user.active;
    await user.save();

    res.json({
      message: user.active ? 'User activated' : 'User deactivated',
      user: user.toObject(),
    });
  } catch (error) {
    console.error('Deactivate user error:', error);
    res.status(500).json({ error: 'Failed to update user status' });
  }
});

module.exports = router;