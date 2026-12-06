const express = require('express');
const mongoose = require('mongoose');
const Message = require('../models/Message');
const Student = require('../models/Student');
const User = require('../models/User');
const Class = require('../models/Class');
const { auth, requireRole } = require('../middleware/auth');

const router = express.Router();
const MESSAGE_ROLES = ['owner', 'admin', 'teacher', 'parent'];
const CONTACT_ROLES_BY_ROLE = {
  owner: MESSAGE_ROLES,
  admin: MESSAGE_ROLES,
  teacher: MESSAGE_ROLES,
  parent: ['owner', 'teacher'],
};
const requireMessageUser = requireRole(...MESSAGE_ROLES);

router.use(auth, requireMessageUser);
router.use((req, res, next) => {
  if (!req.user.schoolId) {
    return res.status(403).json({ error: 'Your account is not assigned to a school' });
  }
  next();
});

function idOf(value) {
  return String(value?._id || value);
}

function studentPopulation(classIds) {
  return {
    path: 'studentIds',
    match: { classId: { $in: classIds }, status: 'active' },
    select: '_id code nameKh nameEn classId schoolId status',
    populate: {
      path: 'classId',
      select: '_id name gradeLevel section teacherId',
    },
  };
}

async function getAllowedContacts(user) {
  const schoolId = user.schoolId;
  const allowedRoles = CONTACT_ROLES_BY_ROLE[user.role] || [];
  if (!allowedRoles.length) return [];

  const [classes, childStudents] = await Promise.all([
    Class.find({ schoolId })
      .select('_id name gradeLevel section teacherId active')
      .lean(),
    user.role === 'parent'
      ? Student.find({
        schoolId,
        $or: [
          { parentId: user._id },
          { parentEmail: String(user.email || '').trim().toLowerCase() },
          { _id: { $in: user.studentIds || [] } },
        ],
      })
        .setOptions({ strictQuery: false })
        .select('_id code nameKh nameEn classId schoolId status')
        .lean()
      : Promise.resolve([]),
  ]);
  const childClassIds = new Set(childStudents.map(student => idOf(student.classId)));
  const childClasses = classes.filter(classDoc => childClassIds.has(idOf(classDoc._id)));
  const childTeacherIds = [...new Set(childClasses
    .map(classDoc => classDoc.teacherId)
    .filter(Boolean)
    .map(idOf))];
  const classIds = classes.map(classDoc => classDoc._id);
  const contactFilters = user.role === 'parent'
    ? [
      { schoolId, role: 'owner' },
      ...(childTeacherIds.length
        ? [{ schoolId, role: 'teacher', _id: { $in: childTeacherIds } }]
        : []),
    ]
    : [{ schoolId, role: { $in: allowedRoles } }];
  if (allowedRoles.includes('parent')) {
    contactFilters.push({ role: 'parent', schoolId: { $in: [null] } });
  }
  const users = await User.find({
    active: true,
    _id: { $ne: user._id },
    $or: contactFilters,
  })
    .select('_id name email role schoolId studentIds teacherClassId')
    .populate(studentPopulation(classIds))
    .lean();

  const classesById = new Map(classes.map(classDoc => [idOf(classDoc._id), classDoc]));
  const classesByTeacher = new Map();
  classes.forEach(classDoc => {
    if (!classDoc.teacherId || classDoc.active === false) return;
    const teacherId = idOf(classDoc.teacherId);
    const teacherClasses = classesByTeacher.get(teacherId) || [];
    teacherClasses.push(classDoc);
    classesByTeacher.set(teacherId, teacherClasses);
  });
  classesByTeacher.forEach(teacherClasses => {
    teacherClasses.sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }));
  });

  const linkedStudents = parent => (parent.studentIds || [])
    .filter(student => student?._id)
    .map(student => {
      const classId = student.classId?._id || student.classId;
      const classDoc = classesById.get(idOf(classId));
      if (!classDoc) return null;
      const classInfo = {
        _id: classDoc._id,
        name: classDoc.name,
        gradeLevel: classDoc.gradeLevel,
        section: classDoc.section,
        teacherId: classDoc.teacherId,
      };
      return {
        _id: student._id,
        code: student.code,
        studentCode: student.code,
        nameKh: student.nameKh,
        khmerName: student.nameKh,
        nameEn: student.nameEn || '',
        englishName: student.nameEn || '',
        classId: classInfo,
        class: classInfo,
      };
    })
    .filter(Boolean);

  const ownStudents = user.role === 'parent'
    ? childStudents.map(student => {
      const classDoc = classesById.get(idOf(student.classId));
      const classInfo = classDoc
        ? {
          _id: classDoc._id,
          name: classDoc.name,
          gradeLevel: classDoc.gradeLevel,
          section: classDoc.section,
          teacherId: classDoc.teacherId,
        }
        : null;
      return {
        _id: student._id,
        code: student.code,
        studentCode: student.code,
        nameKh: student.nameKh,
        khmerName: student.nameKh,
        nameEn: student.nameEn || '',
        englishName: student.nameEn || '',
        classId: classInfo,
        class: classInfo,
      };
    })
    : [];
  const teacherClassIds = new Set((classesByTeacher.get(idOf(user._id)) || []).map(item => idOf(item._id)));

  return users.map(contact => {
    const contactStudents = contact.role === 'parent'
      ? linkedStudents(contact)
      : user.role === 'parent' && contact.role === 'owner'
        ? ownStudents
        : user.role === 'parent' && contact.role === 'teacher'
          ? ownStudents.filter(student => idOf(student.class?.teacherId) === idOf(contact._id))
          : [];
    const classDocs = contact.role === 'teacher'
      ? user.role === 'parent'
        ? childClasses.filter(classDoc => idOf(classDoc.teacherId) === idOf(contact._id))
        : [...(classesByTeacher.get(idOf(contact._id)) || [])]
      : [];
    const assignedClass = contact.role === 'teacher'
      && user.role !== 'parent'
      ? classesById.get(idOf(contact.teacherClassId))
      : null;
    if (assignedClass && assignedClass.active !== false
      && !classDocs.some(classDoc => idOf(classDoc._id) === idOf(assignedClass._id))) {
      classDocs.push(assignedClass);
      classDocs.sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }));
    }
    const classNames = [...new Set([
      ...classDocs.map(classDoc => classDoc.name),
      ...contactStudents.map(student => student.class?.name),
    ].filter(Boolean))];
    const isPriority = user.role === 'teacher' && contact.role === 'parent'
      ? contactStudents.some(student => teacherClassIds.has(idOf(student.class?._id)))
      : user.role === 'parent' && contact.role === 'teacher'
        ? ownStudents.some(student => idOf(student.class?.teacherId) === idOf(contact._id))
        : false;
    const priorityBadgeKey = user.role === 'teacher' && contact.role === 'parent' && isPriority
      ? 'chat.studentsInYourClass'
      : user.role === 'parent' && contact.role === 'teacher' && isPriority
        ? 'chat.childHomeroomTeacher'
        : null;

    if (contact.role === 'parent'
      && idOf(contact.schoolId) !== idOf(schoolId)
      && !contactStudents.length) {
      return null;
    }

    return {
      _id: contact._id,
      name: contact.name,
      email: contact.email,
      role: contact.role,
      students: contactStudents,
      studentNames: contactStudents
        .map(student => [student.nameKh, student.nameEn].filter(Boolean).join(' / '))
        .filter(Boolean),
      classNames,
      className: classNames.join(', '),
      isPriority,
      priorityBadgeKey,
      parentHasNoStudents: contact.role === 'parent' && contactStudents.length === 0,
    };
  }).filter(Boolean)
    .sort((left, right) => Number(right.isPriority) - Number(left.isPriority)
    || left.name.localeCompare(right.name));
}

async function attachConversationMetadata(user, contacts) {
  if (!contacts.length) return contacts;

  const contactIds = contacts.map(contact => contact._id);
  const [unreadRows, lastMessageRows] = await Promise.all([
    Message.aggregate([
      {
        $match: {
          schoolId: user.schoolId,
          receiverId: user._id,
          senderId: { $in: contactIds },
          isRead: false,
        },
      },
      { $group: { _id: '$senderId', unreadCount: { $sum: 1 } } },
    ]),
    Message.aggregate([
      {
        $match: {
          schoolId: user.schoolId,
          $or: [
            { senderId: user._id, receiverId: { $in: contactIds } },
            { receiverId: user._id, senderId: { $in: contactIds } },
          ],
        },
      },
      { $sort: { createdAt: -1 } },
      {
        $project: {
          contactId: {
            $cond: [
              { $eq: ['$senderId', user._id] },
              '$receiverId',
              '$senderId',
            ],
          },
          text: 1,
          senderId: 1,
          createdAt: 1,
        },
      },
      {
        $group: {
          _id: '$contactId',
          lastMessage: {
            $first: {
              text: '$text',
              senderId: '$senderId',
              createdAt: '$createdAt',
            },
          },
        },
      },
    ]),
  ]);
  const unreadByContact = new Map(unreadRows.map(row => [idOf(row._id), row.unreadCount]));
  const lastMessageByContact = new Map(lastMessageRows.map(row => [idOf(row._id), row.lastMessage]));

  return contacts
    .map(contact => ({
      ...contact,
      unreadCount: unreadByContact.get(idOf(contact._id)) || 0,
      lastMessage: lastMessageByContact.get(idOf(contact._id)) || null,
    }))
    .sort((left, right) => {
      const priorityDifference = Number(right.isPriority) - Number(left.isPriority);
      const leftTime = left.lastMessage ? new Date(left.lastMessage.createdAt).getTime() : 0;
      const rightTime = right.lastMessage ? new Date(right.lastMessage.createdAt).getTime() : 0;
      return priorityDifference || rightTime - leftTime || left.name.localeCompare(right.name);
    });
}

async function getAllowedContact(user, contactId) {
  const contacts = await getAllowedContacts(user);
  return contacts.find(contact => idOf(contact._id) === idOf(contactId)) || null;
}

router.get('/contacts', async (req, res) => {
  try {
    const contacts = await getAllowedContacts(req.user);
    res.json({ contacts: await attachConversationMetadata(req.user, contacts) });
  } catch (error) {
    console.error('Get message contacts error:', error);
    res.status(500).json({ error: 'Failed to load message contacts' });
  }
});

router.get('/unread-count', async (req, res) => {
  try {
    const contacts = await getAllowedContacts(req.user);
    const contactIds = contacts.map(contact => contact._id);
    const unreadCount = contactIds.length
      ? await Message.countDocuments({
        schoolId: req.user.schoolId,
        receiverId: req.user._id,
        senderId: { $in: contactIds },
        isRead: false,
      })
      : 0;
    res.json({ unreadCount });
  } catch (error) {
    console.error('Get unread message count error:', error);
    res.status(500).json({ error: 'Failed to load unread message count' });
  }
});

router.get('/conversation/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({ error: 'Invalid contact ID' });
    }
    const contact = await getAllowedContact(req.user, userId);
    if (!contact) {
      return res.status(403).json({ error: 'You are not allowed to message this user' });
    }

    await Message.updateMany({
      schoolId: req.user.schoolId,
      senderId: contact._id,
      receiverId: req.user._id,
      isRead: false,
    }, { $set: { isRead: true } });
    const messages = await Message.find({
      schoolId: req.user.schoolId,
      $or: [
        { senderId: req.user._id, receiverId: contact._id },
        { senderId: contact._id, receiverId: req.user._id },
      ],
    })
      .populate('senderId', 'name role')
      .populate('receiverId', 'name role')
      .populate('studentId', 'code nameKh nameEn')
      .sort({ createdAt: 1, _id: 1 })
      .lean();
    res.json({ messages });
  } catch (error) {
    console.error('Get message conversation error:', error);
    res.status(500).json({ error: 'Failed to load conversation' });
  }
});

router.post('/', async (req, res) => {
  try {
    const { receiverId, studentId, text } = req.body || {};
    if (!receiverId || !mongoose.Types.ObjectId.isValid(receiverId)) {
      return res.status(400).json({ error: 'A valid receiverId is required' });
    }
    if (typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({ error: 'Message text is required' });
    }
    if (text.trim().length > 5000) {
      return res.status(400).json({ error: 'Message text must be 5000 characters or fewer' });
    }
    const contact = await getAllowedContact(req.user, receiverId);
    if (!contact) {
      return res.status(403).json({ error: 'You are not allowed to message this user' });
    }
    if (studentId && !mongoose.Types.ObjectId.isValid(studentId)) {
      return res.status(400).json({ error: 'Invalid studentId' });
    }
    if (studentId && !contact.students.some(student => idOf(student._id) === idOf(studentId))) {
      return res.status(403).json({ error: 'You are not allowed to use this student context' });
    }

    const created = await Message.create({
      schoolId: req.user.schoolId,
      senderId: req.user._id,
      receiverId: contact._id,
      ...(studentId ? { studentId } : {}),
      text: text.trim(),
    });
    const message = await Message.findById(created._id)
      .populate('senderId', 'name role')
      .populate('receiverId', 'name role')
      .populate('studentId', 'code nameKh nameEn')
      .lean();
    res.status(201).json(message);
  } catch (error) {
    console.error('Create message error:', error);
    if (error.name === 'ValidationError') {
      return res.status(400).json({ error: error.message });
    }
    res.status(500).json({ error: 'Failed to send message' });
  }
});

module.exports = router;
