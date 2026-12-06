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

function validId(value) {
  const id = idOf(value?._id || value?.studentId || value?.student || value);
  return mongoose.Types.ObjectId.isValid(id) ? id : null;
}

function normalizeClassName(value) {
  return String(value || '')
    .trim()
    .toUpperCase()
    .replace(/[\s_-]+/g, '')
    .replace(/^(?:GRADE|CLASS)(?=\d)/, '');
}

function classNamesForStudent(student) {
  const classDoc = student.classId
    && typeof student.classId === 'object'
    && !(student.classId instanceof mongoose.Types.ObjectId)
    ? student.classId
    : null;
  const names = [
    student.className,
    student.grade,
    student.class,
    classDoc?.name,
    classDoc?.className,
    classDoc?.fullName,
  ]
    .filter(value => typeof value === 'string')
    .map(normalizeClassName)
    .filter(Boolean);
  const grade = classDoc?.gradeLevel ?? student.gradeLevel ?? student.grade;
  const section = classDoc?.section ?? student.section;
  if (grade !== undefined && section) {
    names.push(normalizeClassName(`${grade}${section}`));
  }
  return [...new Set(names)];
}

function parentContactStudent(student, classDoc) {
  const classInfo = classDoc ? {
    _id: classDoc._id,
    name: classDoc.name || `${classDoc.gradeLevel || ''}${classDoc.section || ''}`,
    gradeLevel: classDoc.gradeLevel,
    section: classDoc.section,
    teacherId: classDoc.teacherId || classDoc.homeroomTeacherId || classDoc.teacher,
  } : null;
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
}

async function getParentAllowedContacts(parentUser) {
  const childEntries = [
    ...(Array.isArray(parentUser.children) ? parentUser.children : []),
    ...(Array.isArray(parentUser.studentIds) ? parentUser.studentIds : []),
  ];
  const childIds = [...new Set(childEntries.map(validId).filter(Boolean))];
  const studentMatches = [{ parentId: parentUser._id }];
  if (childIds.length) studentMatches.push({ _id: { $in: childIds } });

  const email = String(parentUser.email || parentUser.parentEmail || '').trim().toLowerCase();
  if (email) {
    studentMatches.push({ parentEmail: email }, { guardianEmail: email });
  }
  const phone = String(parentUser.phone || parentUser.parentPhone || '').trim();
  const phones = [...new Set([phone, phone.replace(/\D/g, '')].filter(Boolean))];
  if (phones.length) {
    studentMatches.push(
      { parentPhone: { $in: phones } },
      { guardianPhone: { $in: phones } }
    );
  }

  const children = await Student.find({ $or: studentMatches })
    .setOptions({ strictQuery: false })
    .select('_id code nameKh nameEn classId className grade gradeLevel section parentId parentEmail guardianEmail parentPhone guardianPhone schoolId status')
    .populate('classId', '_id name gradeLevel section teacherId schoolId')
    .lean();
  const classIds = [...new Set(children
    .map(child => validId(child.classId))
    .filter(Boolean))];
  const classNames = [...new Set(children.flatMap(classNamesForStudent))];
  const classFilters = [];
  if (classIds.length) classFilters.push({ _id: { $in: classIds } });
  if (classNames.length) {
    classFilters.push(
      { name: { $in: classNames } },
      { className: { $in: classNames } }
    );
  }
  const classes = classFilters.length
    ? await Class.find({ schoolId: parentUser.schoolId, $or: classFilters })
      .setOptions({ strictQuery: false })
      .select('_id name className gradeLevel section teacherId homeroomTeacherId teacher schoolId active')
      .lean()
    : [];
  const classesById = new Map(classes.map(classDoc => [idOf(classDoc._id), classDoc]));
  const childrenByClass = new Map();
  children.forEach(child => {
    const childClassId = validId(child.classId);
    const childClassNames = classNamesForStudent(child);
    const matchingClasses = classes.filter(classDoc =>
      childClassId
        ? idOf(classDoc._id) === childClassId
        : childClassNames.includes(normalizeClassName(classDoc.name || classDoc.className))
    );
    matchingClasses.forEach(classDoc => {
      const classKey = idOf(classDoc._id);
      const classmates = childrenByClass.get(classKey) || [];
      if (!classmates.some(item => idOf(item._id) === idOf(child._id))) {
        classmates.push(child);
      }
      childrenByClass.set(classKey, classmates);
    });
  });

  const childClasses = classes.filter(classDoc => childrenByClass.has(idOf(classDoc._id)));
  const schoolChildren = [...new Map([...childrenByClass.values()].flat()
    .map(child => [idOf(child._id), child])).values()];
  const classNamesById = new Map(childClasses.map(classDoc => [
    idOf(classDoc._id),
    String(classDoc.name || classDoc.className || `${classDoc.gradeLevel || ''}${classDoc.section || ''}`).trim(),
  ]));
  const teacherIds = [...new Set(childClasses.flatMap(classDoc => [
    classDoc.teacherId,
    classDoc.homeroomTeacherId,
    classDoc.teacher,
  ]).map(validId).filter(Boolean))];
  const teacherFilters = [];
  if (teacherIds.length) teacherFilters.push({ _id: { $in: teacherIds } });
  const childClassIds = childClasses.map(classDoc => classDoc._id);
  if (childClassIds.length) {
    teacherFilters.push(
      { teacherClassId: { $in: childClassIds } },
      { classId: { $in: childClassIds } },
      { classes: { $in: childClassIds } }
    );
  }
  if (classNames.length) {
    teacherFilters.push(
      { className: { $in: classNames } },
      { classes: { $in: classNames } }
    );
  }
  const teachers = teacherFilters.length
    ? await User.find({
      schoolId: parentUser.schoolId,
      role: 'teacher',
      active: true,
      _id: { $ne: parentUser._id },
      $or: teacherFilters,
    })
      .setOptions({ strictQuery: false })
      .select('_id name email role schoolId teacherClassId classId classes className')
      .lean()
    : [];
  const classesByTeacher = new Map();
  childClasses.forEach(classDoc => {
    const directTeacherIds = [
      classDoc.teacherId,
      classDoc.homeroomTeacherId,
      classDoc.teacher,
    ].map(validId).filter(Boolean);
    teachers.forEach(teacher => {
      const assignedValues = [
        teacher.teacherClassId,
        teacher.classId,
        ...(Array.isArray(teacher.classes) ? teacher.classes : []),
      ];
      const assignedClassIds = assignedValues.map(validId).filter(Boolean);
      const assignedClassNames = [
        teacher.className,
        ...(Array.isArray(teacher.classes) ? teacher.classes : []),
      ]
        .filter(value => typeof value === 'string')
        .map(normalizeClassName);
      const className = normalizeClassName(classDoc.name || classDoc.className);
      const isAssigned = directTeacherIds.includes(idOf(teacher._id))
        || assignedClassIds.includes(idOf(classDoc._id))
        || assignedClassNames.includes(className);
      if (!isAssigned) return;
      const teacherClasses = classesByTeacher.get(idOf(teacher._id)) || [];
      if (!teacherClasses.some(item => idOf(item._id) === idOf(classDoc._id))) {
        teacherClasses.push(classDoc);
      }
      classesByTeacher.set(idOf(teacher._id), teacherClasses);
    });
  });

  const teacherContacts = teachers.flatMap(teacher => {
    const teacherClasses = classesByTeacher.get(idOf(teacher._id)) || [];
    if (!teacherClasses.length) return [];
    teacherClasses.sort((left, right) =>
      (classNamesById.get(idOf(left._id)) || '').localeCompare(
        classNamesById.get(idOf(right._id)) || '',
        undefined,
        { numeric: true, sensitivity: 'base' }
      )
    );
    const classChildren = teacherClasses.map(classDoc => {
      const className = classNamesById.get(idOf(classDoc._id)) || '';
      const classStudents = childrenByClass.get(idOf(classDoc._id)) || [];
      const childNames = classStudents.map((child, index) =>
        [child.nameKh, child.nameEn].filter(Boolean).join(' / ')
        || child.code
        || `កូនទី ${index + 1}`
      );
      return { className, childNames };
    });
    const contactStudents = [...new Map(teacherClasses.flatMap(classDoc =>
      (childrenByClass.get(idOf(classDoc._id)) || [])
        .map(child => [idOf(child._id), parentContactStudent(child, classDoc)])
    )).values()];
    const classNameList = [...new Set(classChildren.map(item => item.className).filter(Boolean))];
    const subtitle = classChildren.map(item =>
      `គ្រូបន្ទុកថ្នាក់ ${item.className} · ${item.childNames.join(', ')}`
    ).join(' / ');
    return [{
      _id: teacher._id,
      name: teacher.name,
      email: teacher.email,
      role: 'teacher',
      students: contactStudents,
      studentNames: contactStudents
        .map(student => [student.nameKh, student.nameEn].filter(Boolean).join(' / '))
        .filter(Boolean),
      classNames: classNameList,
      className: classNameList.join(', '),
      classChildren,
      subtitle,
      isPriority: true,
      priorityBadgeKey: 'chat.childHomeroomTeacher',
    }];
  });

  const [owner] = await User.find({
    schoolId: parentUser.schoolId,
    role: 'owner',
    active: true,
    _id: { $ne: parentUser._id },
  })
    .sort({ updatedAt: -1 })
    .limit(1)
    .select('_id name email role schoolId')
    .lean();
  const ownerContact = owner ? [{
    _id: owner._id,
    name: owner.name,
    email: owner.email,
    role: 'owner',
    students: schoolChildren.map(child => parentContactStudent(
      child,
      classesById.get(idOf(validId(child.classId)))
    )),
    studentNames: schoolChildren
      .map(child => [child.nameKh, child.nameEn].filter(Boolean).join(' / ') || child.code)
      .filter(Boolean),
    classNames: [],
    className: '',
    subtitle: 'ម្ចាស់ ឬនាយក',
    isPriority: false,
    priorityBadgeKey: null,
  }] : [];

  return [...teacherContacts, ...ownerContact].sort((left, right) =>
    Number(right.isPriority) - Number(left.isPriority)
    || (left.classNames?.[0] || '').localeCompare(
      right.classNames?.[0] || '',
      undefined,
      { numeric: true, sensitivity: 'base' }
    )
    || left.name.localeCompare(right.name)
  );
}

async function getAllowedContacts(user) {
  if (user.role === 'parent') return getParentAllowedContacts(user);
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
  const contacts = user.role === 'parent'
    ? await getParentAllowedContacts(user)
    : await getAllowedContacts(user);
  return contacts.find(contact => idOf(contact._id) === idOf(contactId)) || null;
}

router.get('/contacts', async (req, res) => {
  try {
    const contacts = req.user.role === 'parent'
      ? await getParentAllowedContacts(req.user)
      : await getAllowedContacts(req.user);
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
    const contacts = req.user.role === 'parent'
      ? await getParentAllowedContacts(req.user)
      : await getAllowedContacts(req.user);
    const contact = contacts.find(item => idOf(item._id) === idOf(receiverId)) || null;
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
