const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Attendance = require('../models/Attendance');
const Student = require('../models/Student');
const Class = require('../models/Class');
const User = require('../models/User');
const Notification = require('../models/Notification');
const { auth, requireRole, requireOwner } = require('../middleware/auth');

const requireAttendanceManager = requireRole('owner', 'teacher');
const requireAttendanceViewer = requireRole('owner', 'admin', 'teacher');
const ALERT_STATUSES = ['absent', 'excused', 'permission'];

async function getAssignedClass(user) {
  if (!user.schoolId) return null;
  return Class.findOne({
    schoolId: user.schoolId,
    teacherId: user._id,
    active: true,
  });
}

function isValidDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

function normalizeStatus(status) {
  return status === 'permission' ? 'excused' : status;
}

async function createOwnerAttendanceReports({ schoolId, classId, date, teacher, records, summary, reportedAt }) {
  const owners = await User.find({
    schoolId,
    role: 'owner',
    active: true,
  }).select('_id');
  if (!owners.length || !records.length) return 0;

  const firstRecord = records[0];
  const title = 'របាយការណ៍វត្តមានពីគ្រូ (Teacher Attendance Reports)';
  const message = `${date} — Present: ${summary.present}, Late: ${summary.late}, Excused: ${summary.excused}, Absent: ${summary.absent}`;
  await Notification.bulkWrite(owners.map(owner => ({
    updateOne: {
      filter: {
        recipientId: owner._id,
        type: 'attendance-report',
        classId,
        reportDate: date,
      },
      update: {
        $set: {
          recipientId: owner._id,
          schoolId,
          type: 'attendance-report',
          attendanceId: firstRecord._id,
          studentId: firstRecord.studentId,
          classId,
          teacherId: teacher._id,
          reportDate: date,
          presentCount: summary.present,
          lateCount: summary.late,
          excusedCount: summary.excused,
          absentCount: summary.absent,
          studentCount: summary.total,
          reportedAt,
          title,
          message,
        },
      },
      upsert: true,
    },
  })));
  return owners.length;
}

router.get('/monthly', auth, requireAttendanceViewer, getMonthlyAttendance);

/**
 * GET /api/attendance
 * Get attendance records with filters
 * Query params: classId, date, studentId, month
 */
router.get('/', auth, async (req, res) => {
  try {
    const { classId, date, studentId, month } = req.query;
    let filter = {};

    if (['owner', 'admin', 'teacher'].includes(req.user.role) && !req.user.schoolId) {
      return res.status(403).json({ error: 'Your account is not assigned to a school' });
    }
    if (classId && !mongoose.Types.ObjectId.isValid(classId)) {
      return res.status(400).json({ error: 'Invalid class ID' });
    }
    if (studentId && !mongoose.Types.ObjectId.isValid(studentId)) {
      return res.status(400).json({ error: 'Invalid student ID' });
    }
    if (date && !isValidDate(date)) {
      return res.status(400).json({ error: 'Date must be a valid YYYY-MM-DD date' });
    }
    if (month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      return res.status(400).json({ error: 'Month must be a valid YYYY-MM value' });
    }

    if (req.user.role === 'teacher') {
      const assignedClass = await getAssignedClass(req.user);
      if (!assignedClass) {
        return res.json([]);
      }
      filter.classId = assignedClass._id;
    } else if (req.user.role === 'parent') {
      const studentIds = req.user.studentIds || [];
      if (studentIds.length === 0) return res.json([]);
      filter.studentId = { $in: studentIds };
      filter.$or = [{ sentToFamily: true }, { sentToParent: true }, { sentToParents: true }];
    } else if (['owner', 'admin'].includes(req.user.role)) {
      const schoolClassIds = await Class.find({ schoolId: req.user.schoolId }).distinct('_id');
      if (classId) {
        if (!schoolClassIds.some(id => id.toString() === classId)) {
          return res.json([]);
        }
        filter.classId = classId;
      } else {
        filter.classId = { $in: schoolClassIds };
      }
    } else {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }

    if (date) filter.date = date;
    if (studentId) {
      if (req.user.role === 'parent' && !(req.user.studentIds || []).some(id => id.toString() === studentId)) {
        return res.json([]);
      }
      filter.studentId = studentId;
    }
    if (month) {
      filter.date = { $gte: `${month}-01`, $lte: `${month}-31` };
    }

    const records = await Attendance.find(filter)
      .populate('studentId', 'code nameKh nameEn')
      .populate('classId', 'name gradeLevel section')
      .populate('recordedBy', 'name')
      .populate('markedBy', 'name')
      .populate('notifiedBy', 'name')
      .sort({ date: -1, 'studentId.nameKh': 1 })
      .lean();

    res.json(records);
  } catch (error) {
    console.error('Get attendance error:', error);
    if (error.name === 'CastError' || error.name === 'ValidationError') {
      return res.status(400).json({ error: error.message });
    }
    res.status(500).json({ error: 'Failed to fetch attendance' });
  }
});

/**
 * POST /api/attendance
 * Save attendance records (bulk upsert)
 * Body: { classId, date, records, sentToOwner?, sentToParents? }
 */
async function saveAttendance(req, res) {
  try {
    const {
      classId: requestedClassId,
      date: requestedDate,
      records,
      sentToOwner = false,
      sentToParents = false,
      sendToFamily = false,
    } = req.body || {};

    if (!records || !Array.isArray(records) || records.length === 0) {
      return res.status(400).json({ error: 'Records array is required' });
    }
    if (requestedClassId && !mongoose.Types.ObjectId.isValid(requestedClassId)) {
      return res.status(400).json({ error: 'Invalid class ID' });
    }
    if (requestedDate && !isValidDate(requestedDate)) {
      return res.status(400).json({ error: 'Date must be a valid YYYY-MM-DD date' });
    }
    if ([sendToFamily, sentToOwner, sentToParents].some(value => typeof value !== 'boolean')) {
      return res.status(400).json({ error: 'Attendance sharing flags must be booleans' });
    }
    if (!req.user.schoolId) {
      return res.status(403).json({ error: 'Your account is not assigned to a school' });
    }
    if (sendToFamily && req.user.role !== 'teacher') {
      return res.status(403).json({ error: 'Only teachers can send attendance directly to families' });
    }
    if ((sentToOwner || sentToParents) && req.user.role !== 'teacher') {
      return res.status(403).json({ error: 'Only teachers can send attendance reports' });
    }

    const assignedClass = req.user.role === 'teacher'
      ? await getAssignedClass(req.user)
      : null;
    if (req.user.role === 'teacher' && !assignedClass) {
      return res.status(403).json({ error: 'No class is assigned to this teacher' });
    }

    const classes = assignedClass
      ? [assignedClass]
      : await Class.find({ schoolId: req.user.schoolId, active: true }).select('_id');
    const classIds = new Set(classes.map(item => item._id.toString()));
    const normalizedRecords = [];
    const recordKeys = new Set();

    for (const record of records) {
      if (!record || typeof record !== 'object') {
        return res.status(400).json({ error: 'Each attendance record must be an object' });
      }
      const recordClassId = record.classId || requestedClassId;
      const recordDate = record.date || requestedDate;
      if (!record.studentId || !recordClassId || !recordDate || !record.status) {
        return res.status(400).json({ error: 'Each record must have studentId, classId, date, and status' });
      }
      if (!mongoose.Types.ObjectId.isValid(record.studentId) || !mongoose.Types.ObjectId.isValid(recordClassId)) {
        return res.status(400).json({ error: 'Invalid student or class ID' });
      }
      if (!isValidDate(recordDate)) {
        return res.status(400).json({ error: 'Date must be a valid YYYY-MM-DD date' });
      }
      if (!['present', 'late', 'excused', 'permission', 'absent'].includes(record.status)) {
        return res.status(400).json({ error: 'Invalid attendance status' });
      }
      if (!classIds.has(String(recordClassId))) {
        return res.status(403).json({ error: 'Not authorized for this class' });
      }
      const teacherNote = record.teacherNote ?? record.note;
      if (teacherNote !== undefined && typeof teacherNote !== 'string') {
        return res.status(400).json({ error: 'Attendance note must be a string' });
      }
      if (typeof teacherNote === 'string' && teacherNote.length > 500) {
        return res.status(400).json({ error: 'Attendance note cannot exceed 500 characters' });
      }

      const key = `${record.studentId}:${recordDate}`;
      if (recordKeys.has(key)) {
        return res.status(400).json({ error: 'Duplicate student attendance record' });
      }
      recordKeys.add(key);
      normalizedRecords.push({
        studentId: record.studentId,
        classId: recordClassId,
        date: recordDate,
        status: normalizeStatus(record.status),
        note: typeof teacherNote === 'string' ? teacherNote.trim() : '',
        teacherNote: typeof teacherNote === 'string' ? teacherNote.trim() : '',
      });
    }

    const students = await Student.find({
      _id: { $in: normalizedRecords.map(record => record.studentId) },
      classId: { $in: [...classIds] },
      status: 'active',
    }).select('_id classId');
    const studentClassMap = new Map(students.map(student => [student._id.toString(), student.classId.toString()]));
    if (normalizedRecords.some(record => studentClassMap.get(record.studentId) !== String(record.classId))) {
      return res.status(400).json({ error: 'Each student must be active in the selected class' });
    }

    const result = await Attendance.saveAttendance(
      normalizedRecords,
      req.user._id,
      req.user.schoolId,
      { sendToFamily, sentToOwner, sentToParents }
    );
    const summary = normalizedRecords.reduce((counts, record) => {
      counts[record.status]++;
      return counts;
    }, { present: 0, late: 0, excused: 0, absent: 0 });
    summary.total = normalizedRecords.length;
    summary.rate = summary.total
      ? Math.round(((summary.present + summary.late) / summary.total) * 1000) / 10
      : 0;
    const sentToOwnerAt = result.sentToOwnerAt;
    const ownerReports = sentToOwner
      ? await createOwnerAttendanceReports({
        schoolId: req.user.schoolId,
        classId: normalizedRecords[0].classId,
        date: normalizedRecords[0].date,
        teacher: req.user,
        records: result.records,
        summary,
        reportedAt: sentToOwnerAt,
      })
      : 0;

    res.status(200).json({
      success: true,
      message: `Saved ${result.saved} attendance records`,
      records: result.records,
      sentToFamily: result.sentToFamily,
      sentAt: result.sentAt,
      sentToOwner,
      sentToOwnerAt,
      ownerReports,
      sentToParents,
      saved: result.saved,
      summary,
    });
  } catch (error) {
    console.error('Save attendance error:', error);
    if (error.code === 11000) {
      return res.status(409).json({ error: 'Attendance already exists for this student and date' });
    }
    if (error.name === 'ValidationError' || error.name === 'CastError') {
      return res.status(400).json({ error: error.message });
    }
    res.status(500).json({ error: 'Failed to save attendance' });
  }
}

router.post('/', auth, requireAttendanceManager, saveAttendance);
router.put('/', auth, requireAttendanceManager, saveAttendance);

router.get('/owner-reports', auth, requireOwner, async (req, res) => {
  try {
    if (!req.user.schoolId) {
      return res.status(403).json({ error: 'Your account is not assigned to a school' });
    }
    const reports = await Notification.find({
      schoolId: req.user.schoolId,
      type: 'attendance-report',
    })
      .populate('classId', 'name gradeLevel section')
      .populate('teacherId', 'name')
      .sort({ reportDate: -1, reportedAt: -1 })
      .limit(50)
      .lean();
    res.json(reports.map(report => ({
      ...report,
      className: report.classId?.name || '',
      teacherName: report.teacherId?.name || '',
      markedBy: report.teacherId || null,
      dateStr: report.reportDate || '',
      submittedAt: report.reportedAt || report.createdAt || null,
    })));
  } catch (error) {
    console.error('Get owner attendance reports error:', error);
    res.status(500).json({ error: 'Failed to fetch owner attendance reports' });
  }
});

async function getMonthlyAttendance(req, res) {
  try {
    const { classId, month } = req.query;
    if (!req.user.schoolId) {
      return res.status(403).json({ error: 'Your account is not assigned to a school' });
    }
    if (!classId || !mongoose.Types.ObjectId.isValid(classId)) {
      return res.status(400).json({ error: 'A valid classId is required' });
    }
    if (!month || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      return res.status(400).json({ error: 'month must be a valid YYYY-MM value' });
    }

    const [year, monthNumber] = month.split('-').map(Number);
    const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
    const classFilter = {
      _id: classId,
      schoolId: req.user.schoolId,
      active: true,
    };
    if (req.user.role === 'teacher') {
      classFilter.teacherId = req.user._id;
    }
    const classDoc = await Class.findOne(classFilter).select('_id name gradeLevel section');
    if (!classDoc) {
      return res.status(403).json({ error: 'Not authorized for this class' });
    }

    const students = await Student.find({ classId: classDoc._id, status: 'active' })
      .select('code nameKh nameEn gender')
      .sort({ code: 1 })
      .lean();
    const days = Array.from({ length: daysInMonth }, (_, index) => {
      const day = index + 1;
      const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][
        new Date(Date.UTC(year, monthNumber - 1, day)).getUTCDay()
      ];
      return {
        day,
        dateStr: `${month}-${String(day).padStart(2, '0')}`,
        weekday,
        isSunday: weekday === 'Sun',
      };
    });
    const studentIds = students.map(student => student._id);
    const attendanceRecords = await Attendance.find({
      classId: classDoc._id,
      studentId: { $in: studentIds },
      date: { $gte: `${month}-01`, $lte: `${month}-${String(daysInMonth).padStart(2, '0')}` },
    })
      .select('studentId date status')
      .lean();
    const studentRows = new Map(students.map(student => {
      const dailyStatus = Object.fromEntries(days.map(day => [String(day.day), null]));
      return [student._id.toString(), {
        _id: student._id,
        studentCode: student.code,
        khmerName: student.nameKh,
        englishName: student.nameEn || '',
        gender: student.gender,
        dailyStatus,
        presentCount: 0,
        lateCount: 0,
        excusedCount: 0,
        absentCount: 0,
        totalAbsence: 0,
      }];
    }));
    const dailyTotals = Object.fromEntries(days.map(day => [
      String(day.day),
      { present: 0, late: 0, excused: 0, absent: 0 },
    ]));

    for (const record of attendanceRecords) {
      const student = studentRows.get(record.studentId.toString());
      const day = Number(record.date.slice(-2));
      if (!student || !dailyTotals[String(day)]) continue;
      const status = normalizeStatus(record.status);
      if (!['present', 'late', 'excused', 'absent'].includes(status)) continue;
      student.dailyStatus[String(day)] = status;
      student[`${status}Count`]++;
      dailyTotals[String(day)][status]++;
    }

    for (const student of studentRows.values()) {
      student.totalAbsence = student.excusedCount + student.absentCount;
    }
    const studentList = [...studentRows.values()];
    const summary = studentList.reduce((result, student) => {
      result.presentCount += student.presentCount;
      result.lateCount += student.lateCount;
      result.excusedCount += student.excusedCount;
      result.absentCount += student.absentCount;
      return result;
    }, { presentCount: 0, lateCount: 0, excusedCount: 0, absentCount: 0 });
    summary.totalAbsence = summary.excusedCount + summary.absentCount;
    summary.daily = dailyTotals;

    res.json({
      classId: classDoc._id,
      class: classDoc,
      month,
      days,
      students: studentList,
      summary,
    });
  } catch (error) {
    console.error('Monthly attendance error:', error);
    if (error.name === 'CastError' || error.name === 'ValidationError') {
      return res.status(400).json({ error: error.message });
    }
    res.status(500).json({ error: 'Failed to load monthly attendance' });
  }
}

/**
 * GET /api/attendance/report
 * Get monthly attendance report for a class
 * Query params: classId, month (YYYY-MM)
 */
router.get('/report', auth, requireAttendanceManager, async (req, res) => {
  try {
    const { classId, month } = req.query;

    if (!classId || !month) {
      return res.status(400).json({ error: 'classId and month (YYYY-MM) are required' });
    }

    const classFilter = { _id: classId, schoolId: req.user.schoolId };
    if (req.user.role === 'teacher') {
      classFilter.teacherId = req.user._id;
      classFilter.active = true;
    }
    const classDoc = await Class.findOne(classFilter);
    if (!classDoc) {
      return res.status(403).json({ error: 'Not authorized for this class' });
    }

    // Get all active students in class
    const students = await Student.find({ classId, status: 'active' })
      .sort({ nameKh: 1 })
      .lean();

    // Get attendance records for the month
    const report = await Attendance.getMonthlyReport(classId, month);

    // Merge with all students (including those with no attendance)
    const reportMap = new Map(report.map(r => [r.student._id.toString(), r]));
    const merged = students.map(student => {
      const existing = reportMap.get(student._id.toString());
      return existing || {
        student,
        present: 0,
        late: 0,
        excused: 0,
        absent: 0,
        total: 0,
        rate: 0,
      };
    });

    // Calculate class totals
    const totals = merged.reduce((acc, item) => {
      acc.present += item.present;
      acc.late += item.late;
      acc.excused += item.excused;
      acc.absent += item.absent;
      acc.total += item.total;
      return acc;
    }, { present: 0, late: 0, excused: 0, absent: 0, total: 0 });
    totals.permission = totals.excused;

    const daysInMonth = new Date(parseInt(month.split('-')[0]), parseInt(month.split('-')[1]), 0).getDate();

    res.json({
      class: classDoc,
      month,
      daysInMonth,
      students: merged,
      totals: {
        ...totals,
        rate: students.length > 0
          ? ((totals.present + totals.late) / (students.length * daysInMonth) * 100).toFixed(1)
          : 0,
      },
    });
  } catch (error) {
    console.error('Attendance report error:', error);
    res.status(500).json({ error: 'Failed to generate report' });
  }
});

/**
 * GET /api/attendance/class/:classId/date/:date
 * Get attendance for a specific class and date (for taking attendance)
 */
router.get('/class/:classId/date/:date', auth, requireAttendanceManager, async (req, res) => {
  try {
    const { classId, date } = req.params;

    // Restrict teachers to their assigned class and owners to their school.
    const classFilter = { _id: classId, schoolId: req.user.schoolId };
    if (req.user.role === 'teacher') {
      classFilter.teacherId = req.user._id;
      classFilter.active = true;
    }

    const classDoc = await Class.findOne(classFilter);
    if (!classDoc) {
      return res.status(403).json({ error: 'Not authorized for this class' });
    }

    // Get all active students
    const students = await Student.find({ classId, status: 'active' })
      .sort({ nameKh: 1 })
      .lean();

    // Get existing attendance for this date
    const existing = await Attendance.find({ classId, date })
      .lean();

    const existingMap = new Map(existing.map(record => [record.studentId.toString(), record]));

    // Merge
    const result = students.map(student => ({
      student,
      status: normalizeStatus(existingMap.get(student._id.toString())?.status || 'present'),
      note: existingMap.get(student._id.toString())?.note || '',
    }));

    res.json({
      class: classDoc,
      date,
      students: result,
    });
  } catch (error) {
    console.error('Get class attendance error:', error);
    res.status(500).json({ error: 'Failed to fetch attendance' });
  }
});

router.post('/notify-parents', auth, requireOwner, async (req, res) => {
  try {
    const { attendanceIds, date, classId } = req.body || {};
    const schoolClassIds = await Class.find({ schoolId: req.user.schoolId }).distinct('_id');
    let filter = {
      classId: { $in: schoolClassIds },
      status: { $in: ALERT_STATUSES },
      sentToParent: { $ne: true },
      sentToParents: { $ne: true },
      sentToFamily: { $ne: true },
    };

    if (Array.isArray(attendanceIds) && attendanceIds.length > 0) {
      if (attendanceIds.some(id => !mongoose.Types.ObjectId.isValid(id))) {
        return res.status(400).json({ error: 'One or more attendance IDs are invalid' });
      }
      filter._id = { $in: attendanceIds };
    } else {
      if (!date || !isValidDate(date)) {
        return res.status(400).json({ error: 'A valid date or attendance ID list is required' });
      }
      filter.date = date;
      if (classId) {
        if (!schoolClassIds.some(id => id.toString() === String(classId))) {
          return res.status(404).json({ error: 'Class not found' });
        }
        filter.classId = classId;
      }
    }

    const records = await Attendance.find(filter).lean();
    if (records.length === 0) {
      return res.json({ sent: 0, notifications: 0, recipients: 0 });
    }

    const studentIds = [...new Set(records.map(record => record.studentId.toString()))];
    const [students, parents] = await Promise.all([
      Student.find({ _id: { $in: studentIds } }).select('_id nameKh'),
      User.find({
        role: 'parent',
        active: true,
        schoolId: req.user.schoolId,
        studentIds: { $in: studentIds },
      }).select('_id studentIds'),
    ]);
    const studentNames = new Map(students.map(student => [student._id.toString(), student.nameKh]));
    const notifiedAt = new Date();
    const notificationOps = [];
    const recipients = new Set();

    for (const record of records) {
      const recordStudentId = record.studentId.toString();
      const studentName = studentNames.get(recordStudentId) || '';
      for (const parent of parents) {
        if (!parent.studentIds.some(id => id.toString() === recordStudentId)) continue;
        recipients.add(parent._id.toString());
        notificationOps.push({
          updateOne: {
            filter: { recipientId: parent._id, attendanceId: record._id },
            update: {
              $set: {
                recipientId: parent._id,
                schoolId: req.user.schoolId,
                type: 'attendance',
                attendanceId: record._id,
                studentId: record.studentId,
                title: 'Attendance notice',
                message: `${studentName}: ${record.status} (${record.date})`,
              },
            },
            upsert: true,
          },
        });
      }
    }

    if (notificationOps.length > 0) {
      await Notification.bulkWrite(notificationOps);
    }
    await Attendance.updateMany(
      {
        _id: { $in: records.map(record => record._id) },
        status: { $in: ALERT_STATUSES },
        sentToParent: { $ne: true },
        sentToParents: { $ne: true },
        sentToFamily: { $ne: true },
      },
      { $set: { sentToParent: true, notifiedAt, notifiedBy: req.user._id } }
    );

    res.json({
      sent: records.length,
      notifications: notificationOps.length,
      recipients: recipients.size,
    });
  } catch (error) {
    console.error('Notify attendance parents error:', error);
    res.status(500).json({ error: 'Failed to send attendance notifications' });
  }
});

module.exports = router;