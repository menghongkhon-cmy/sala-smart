const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const SchoolCatalogItem = require('../models/SchoolCatalogItem');
const StudentFeeCharge = require('../models/StudentFeeCharge');
const Student = require('../models/Student');
const Class = require('../models/Class');
const User = require('../models/User');
const { auth, requireRole } = require('../middleware/auth');

const catalogDefaults = [
  { nameKm: 'ឯកសណ្ឋានសិស្ស', nameEn: 'School Uniform', category: 'uniform', unitPriceUsd: 15 },
  { nameKm: 'ឈុតកីឡា', nameEn: 'PE Uniform', category: 'uniform', unitPriceUsd: 12 },
  { nameKm: 'សៀវភៅសរសេរ និងប៊ិច', nameEn: 'Notebook & Pen Set', category: 'material', unitPriceUsd: 3.5 },
  { nameKm: 'សៀវភៅពុម្ពសិក្សា', nameEn: 'Textbook Set', category: 'material', unitPriceUsd: 8 },
  { nameKm: 'ក្រដាសប្រឡងប្រចាំខែ', nameEn: 'Monthly Exam Paper', category: 'exam', unitPriceUsd: 2 },
  { nameKm: 'ក្រដាសឯកសារមេរៀន', nameEn: 'Handout & Worksheet Pack', category: 'material', unitPriceUsd: 1.5 },
];

function isMoney(value) {
  const amount = Number(value);
  return Number.isFinite(amount)
    && amount > 0
    && Number.isSafeInteger(Math.round(amount * 100))
    && Math.abs(amount * 100 - Math.round(amount * 100)) < 1e-7;
}

async function seedCatalogIfEmpty(schoolId) {
  const existingCount = await SchoolCatalogItem.countDocuments({ schoolId });
  if (existingCount > 0) return;
  const creator = await User.findOne({
    schoolId,
    role: { $in: ['owner', 'admin'] },
  }).select('_id').lean();
  if (!creator) throw new Error('No school owner or administrator is available to seed the catalog');
  await Promise.all(catalogDefaults.map(async item => {
    try {
      await SchoolCatalogItem.updateOne(
        { schoolId, nameEn: item.nameEn },
        { $setOnInsert: { ...item, schoolId, createdBy: creator._id, isActive: true } },
        { upsert: true }
      );
    } catch (error) {
      if (error.code !== 11000) throw error;
    }
  }));
}

function validCatalogInput(body, partial = false) {
  const input = {};
  for (const key of ['nameKm', 'nameEn', 'category', 'description', 'isActive']) {
    if (body[key] !== undefined) input[key] = body[key];
  }
  if (body.unitPriceUsd !== undefined) {
    if (!isMoney(body.unitPriceUsd)) return { error: 'Unit price must be a positive USD amount with at most two decimal places' };
    input.unitPriceUsd = Math.round(Number(body.unitPriceUsd) * 100) / 100;
  }
  if (!partial && (!input.nameKm || !input.nameEn || !input.category || input.unitPriceUsd === undefined)) {
    return { error: 'Khmer and English names, category, and unit price are required' };
  }
  if (input.nameKm !== undefined && (typeof input.nameKm !== 'string' || !input.nameKm.trim())) {
    return { error: 'A Khmer item name is required' };
  }
  if (input.nameEn !== undefined && (typeof input.nameEn !== 'string' || !input.nameEn.trim())) {
    return { error: 'An English item name is required' };
  }
  if (input.category !== undefined && !['uniform', 'material', 'exam'].includes(input.category)) {
    return { error: 'Category must be uniform, material, or exam' };
  }
  if (input.description !== undefined && typeof input.description !== 'string') {
    return { error: 'Description must be text' };
  }
  if (input.isActive !== undefined && typeof input.isActive !== 'boolean') {
    return { error: 'isActive must be a boolean' };
  }
  if (input.nameKm) input.nameKm = input.nameKm.trim();
  if (input.nameEn) input.nameEn = input.nameEn.trim();
  if (input.description) input.description = input.description.trim();
  return { input };
}

router.get('/catalog', auth, requireRole('owner', 'admin', 'teacher'), async (req, res) => {
  try {
    if (!req.user.schoolId) return res.status(403).json({ error: 'Your account is not assigned to a school' });
    await seedCatalogIfEmpty(req.user.schoolId);
    const items = await SchoolCatalogItem.find({ schoolId: req.user.schoolId })
      .sort({ category: 1, nameEn: 1 })
      .lean();
    res.json(items);
  } catch (error) {
    console.error('Get school catalog error:', error);
    res.status(500).json({ error: 'Failed to fetch school catalog' });
  }
});

router.post('/catalog', auth, requireRole('owner', 'admin'), async (req, res) => {
  const { input, error } = validCatalogInput(req.body || {});
  if (error) return res.status(400).json({ error });
  try {
    if (!req.user.schoolId) return res.status(403).json({ error: 'Your account is not assigned to a school' });
    const item = await SchoolCatalogItem.create({
      ...input,
      schoolId: req.user.schoolId,
      createdBy: req.user._id,
    });
    res.status(201).json(item);
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: 'An item with this English name already exists' });
    console.error('Create school catalog item error:', error);
    res.status(500).json({ error: 'Failed to create catalog item' });
  }
});

router.put('/catalog/:id', auth, requireRole('owner', 'admin'), async (req, res) => {
  if (!req.user.schoolId) return res.status(403).json({ error: 'Your account is not assigned to a school' });
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ error: 'Invalid catalog item ID' });
  }
  const { input, error } = validCatalogInput(req.body || {}, true);
  if (error) return res.status(400).json({ error });
  if (!Object.keys(input).length) return res.status(400).json({ error: 'No catalog changes were provided' });
  try {
    const item = await SchoolCatalogItem.findOneAndUpdate(
      { _id: req.params.id, schoolId: req.user.schoolId },
      { $set: input },
      { new: true, runValidators: true }
    );
    if (!item) return res.status(404).json({ error: 'Catalog item not found' });
    res.json(item);
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: 'An item with this English name already exists' });
    console.error('Update school catalog item error:', error);
    res.status(500).json({ error: 'Failed to update catalog item' });
  }
});

router.delete('/catalog/:id', auth, requireRole('owner', 'admin'), async (req, res) => {
  if (!req.user.schoolId) return res.status(403).json({ error: 'Your account is not assigned to a school' });
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ error: 'Invalid catalog item ID' });
  }
  try {
    const item = await SchoolCatalogItem.findOneAndUpdate(
      { _id: req.params.id, schoolId: req.user.schoolId },
      { $set: { isActive: false } },
      { new: true }
    );
    if (!item) return res.status(404).json({ error: 'Catalog item not found' });
    res.json({ success: true, item });
  } catch (error) {
    console.error('Deactivate school catalog item error:', error);
    res.status(500).json({ error: 'Failed to deactivate catalog item' });
  }
});

router.post('/assign', auth, requireRole('owner', 'admin', 'teacher'), async (req, res) => {
  try {
    if (!req.user.schoolId) return res.status(403).json({ error: 'Your account is not assigned to a school' });
    const { itemId, quantity = 1, classId, studentIds, allStudents, note = '' } = req.body || {};
    if (!mongoose.Types.ObjectId.isValid(itemId)) return res.status(400).json({ error: 'A valid catalog item is required' });
    if (!Number.isSafeInteger(Number(quantity)) || Number(quantity) < 1 || Number(quantity) > 1000) {
      return res.status(400).json({ error: 'Quantity must be a whole number between 1 and 1000' });
    }
    if (typeof note !== 'string' || note.length > 500) return res.status(400).json({ error: 'Note must be 500 characters or fewer' });

    let assignedClass;
    if (req.user.role === 'teacher') {
      assignedClass = await Class.findOne({
        schoolId: req.user.schoolId,
        teacherId: req.user._id,
        active: true,
      });
      if (!assignedClass) return res.status(403).json({ error: 'You are not assigned to an active class' });
      if (classId && classId !== assignedClass._id.toString()) {
        return res.status(403).json({ error: 'Teachers can assign charges only to their own class' });
      }
    } else {
      if (!mongoose.Types.ObjectId.isValid(classId)) return res.status(400).json({ error: 'A valid class is required' });
      assignedClass = await Class.findOne({ _id: classId, schoolId: req.user.schoolId, active: true });
      if (!assignedClass) return res.status(404).json({ error: 'Active class not found' });
    }

    const catalogItem = await SchoolCatalogItem.findOne({
      _id: itemId,
      schoolId: req.user.schoolId,
      isActive: true,
    }).lean();
    if (!catalogItem) return res.status(404).json({ error: 'Active catalog item not found' });

    let targets;
    if (allStudents === true) {
      targets = await Student.find({ classId: assignedClass._id, status: 'active' })
        .select('_id classId')
        .lean();
    } else {
      if (!Array.isArray(studentIds) || studentIds.length === 0) {
        return res.status(400).json({ error: 'Select at least one student or choose the whole class' });
      }
      if (studentIds.length > 500 || studentIds.some(id => !mongoose.Types.ObjectId.isValid(id))) {
        return res.status(400).json({ error: 'Student selection is invalid or too large' });
      }
      const uniqueIds = [...new Set(studentIds.map(String))];
      targets = await Student.find({
        _id: { $in: uniqueIds },
        classId: assignedClass._id,
        status: 'active',
      }).select('_id classId').lean();
      if (targets.length !== uniqueIds.length) {
        return res.status(403).json({ error: 'Every selected student must be active and in the assigned class' });
      }
    }
    if (!targets.length) return res.status(400).json({ error: 'The selected class has no active students' });

    const unitPriceCents = Math.round(catalogItem.unitPriceUsd * 100);
    const totalAmountUsd = (unitPriceCents * Number(quantity)) / 100;
    const charges = await StudentFeeCharge.insertMany(targets.map(student => ({
      schoolId: req.user.schoolId,
      studentId: student._id,
      classId: assignedClass._id,
      assignedByTeacherId: req.user._id,
      itemId: catalogItem._id,
      itemNameKm: catalogItem.nameKm,
      itemNameEn: catalogItem.nameEn,
      category: catalogItem.category,
      quantity: Number(quantity),
      unitPriceUsd: unitPriceCents / 100,
      totalAmountUsd,
      paidAmountUsd: 0,
      pendingAmountUsd: 0,
      remainingAmountUsd: totalAmountUsd,
      status: 'unpaid',
      note: note.trim(),
    })));
    res.status(201).json({ success: true, assignedCount: charges.length, charges });
  } catch (error) {
    console.error('Assign student fee charge error:', error);
    res.status(500).json({ error: 'Failed to assign fees to students' });
  }
});

router.get('/teacher-history', auth, requireRole('teacher'), async (req, res) => {
  try {
    if (!req.user.schoolId) return res.status(403).json({ error: 'Your account is not assigned to a school' });
    const charges = await StudentFeeCharge.find({
      schoolId: req.user.schoolId,
      assignedByTeacherId: req.user._id,
      category: { $ne: 'extra_class' },
    })
      .populate('studentId', 'code nameKh nameEn')
      .populate('classId', 'name gradeLevel section')
      .sort({ createdAt: -1 })
      .lean();
    res.json(charges);
  } catch (error) {
    console.error('Get teacher charge history error:', error);
    res.status(500).json({ error: 'Failed to fetch teacher charge history' });
  }
});

router.get('/parent', auth, requireRole('parent'), async (req, res) => {
  try {
    const filter = { studentId: { $in: req.user.studentIds || [] } };
    if (req.user.schoolId) filter.schoolId = req.user.schoolId;
    const charges = await StudentFeeCharge.find(filter)
      .populate('studentId', 'code nameKh nameEn')
      .populate('classId', 'name gradeLevel section')
      .sort({ createdAt: -1 })
      .lean();
    res.json(charges.map(charge => ({
      ...charge,
      availableAmountUsd: Math.max(
        0,
        Math.round((
          charge.remainingAmountUsd - (charge.pendingAmountUsd || 0)
        ) * 100)
      ) / 100,
    })));
  } catch (error) {
    console.error('Get parent store charges error:', error);
    res.status(500).json({ error: 'Failed to fetch store and exam fees' });
  }
});

module.exports = router;
