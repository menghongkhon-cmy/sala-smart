const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Student = require('../models/Student');
const Invoice = require('../models/Invoice');
const Payment = require('../models/Payment');
const Attendance = require('../models/Attendance');
const Expense = require('../models/Expense');
const Class = require('../models/Class');
const Grade = require('../models/Grade');
const { auth, requireOwner, requireRole } = require('../middleware/auth');

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
const PARENT_ATTENDANCE_SHARE_FILTER = {
  $or: [{ sentToFamily: true }, { sentToParent: true }, { sentToParents: true }],
};

function getCurrentMonth() {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Phnom_Penh',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  const year = parts.find(part => part.type === 'year').value;
  const month = parts.find(part => part.type === 'month').value;
  return `${year}-${month}`;
}

function getRequestedMonth(value) {
  const month = value || getCurrentMonth();
  return typeof month === 'string' && MONTH_PATTERN.test(month) ? month : null;
}

function nextMonth(month) {
  const [year, monthNumber] = month.split('-').map(Number);
  const next = new Date(Date.UTC(year, monthNumber, 1));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}`;
}

function getRecentMonths(month, count = 6) {
  const [year, monthNumber] = month.split('-').map(Number);
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(Date.UTC(year, monthNumber - count + index, 1));
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
  });
}

function roundPercent(value) {
  return Math.round(value * 10) / 10;
}

function roundScore(value) {
  return Number(value.toFixed(2));
}

function getScoreStatus(score) {
  if (score >= 80) return 'ខ្ពស់ (High)';
  if (score >= 60) return 'មធ្យម (Average)';
  return 'ទាប (Needs Support)';
}

function getStudentFullName(student) {
  return `${student.nameKh}${student.nameEn ? ` (${student.nameEn})` : ''}`;
}

const GRADE_SUBJECTS = ['english', 'computer', 'generalKnowledge', 'culture'];

function getGradeValues(grade) {
  const subjects = Object.fromEntries(GRADE_SUBJECTS.map(subject => [
    subject,
    Number(grade?.[subject]) || 0,
  ]));
  const totalScore = Number.isFinite(grade?.totalScore)
    ? grade.totalScore
    : roundScore(GRADE_SUBJECTS.reduce((total, subject) => total + subjects[subject], 0));
  const averageScore = Number.isFinite(grade?.averageScore)
    ? grade.averageScore
    : roundScore(totalScore / GRADE_SUBJECTS.length);
  return { ...subjects, totalScore, averageScore };
}

function addGradeRanks(students) {
  const ranked = students
    .filter(student => student.totalScore > 0)
    .slice()
    .sort((left, right) =>
      right.totalScore - left.totalScore
      || left.fullName.localeCompare(right.fullName)
    );
  let currentRank = 0;
  let previousTotal = null;
  ranked.forEach((student, index) => {
    if (student.totalScore !== previousTotal) currentRank = index + 1;
    student.rank = currentRank;
    previousTotal = student.totalScore;
  });
  students.forEach(student => {
    if (student.totalScore <= 0) student.rank = '—';
  });
}

async function getTeacherClassAnalytics(classDoc, month) {
  const startDate = `${month}-01`;
  const endDate = `${nextMonth(month)}-01`;
  const students = await Student.find({ classId: classDoc._id, status: 'active' })
    .select('_id nameKh nameEn code')
    .sort({ nameKh: 1, code: 1 })
    .lean();
  const studentIds = students.map(student => student._id);
  const [attendanceRecords, schoolDates, grades] = await Promise.all([
    Attendance.find({
      classId: classDoc._id,
      studentId: { $in: studentIds },
      date: { $gte: startDate, $lt: endDate },
    })
      .select('studentId date status')
      .lean(),
    Attendance.distinct('date', {
      classId: classDoc._id,
      date: { $gte: startDate, $lt: endDate },
    }),
    Grade.find({ classId: classDoc._id, studentId: { $in: studentIds }, month })
      .select(`studentId ${GRADE_SUBJECTS.join(' ')} totalScore averageScore`)
      .lean(),
  ]);

  const totalSchoolDays = new Set(schoolDates).size;
  const attendanceByStudent = new Map();
  for (const record of attendanceRecords) {
    const id = String(record.studentId);
    if (!attendanceByStudent.has(id)) {
      attendanceByStudent.set(id, { presentDays: 0, lateDays: 0, absentDays: 0 });
    }
    if (record.status === 'present') attendanceByStudent.get(id).presentDays++;
    if (record.status === 'late') attendanceByStudent.get(id).lateDays++;
    if (record.status === 'absent') attendanceByStudent.get(id).absentDays++;
  }
  const gradeByStudent = new Map(grades.map(grade => [String(grade.studentId), grade]));

  const analyticsStudents = students.map(student => {
    const id = String(student._id);
    const attendance = attendanceByStudent.get(id) || { presentDays: 0, lateDays: 0, absentDays: 0 };
    const grade = gradeByStudent.get(id);
    const gradeValues = getGradeValues(grade);
    return {
      studentId: id,
      fullName: getStudentFullName(student),
      presentDays: attendance.presentDays,
      lateDays: attendance.lateDays,
      absentDays: attendance.absentDays,
      totalSchoolDays,
      attendanceRate: totalSchoolDays
        ? roundPercent(((attendance.presentDays + attendance.lateDays) / totalSchoolDays) * 100)
        : 0,
      ...gradeValues,
      hasScore: Boolean(grade),
    };
  });
  addGradeRanks(analyticsStudents);

  const topAttendanceStudents = analyticsStudents
    .filter(student => student.totalSchoolDays > 0)
    .slice()
    .sort((left, right) =>
      right.attendanceRate - left.attendanceRate
      || right.presentDays + right.lateDays - left.presentDays - left.lateDays
      || left.fullName.localeCompare(right.fullName)
    )
    .slice(0, 3);
  const topScoreStudents = analyticsStudents
    .filter(student => student.hasScore)
    .slice()
    .sort((left, right) =>
      right.averageScore - left.averageScore
      || left.fullName.localeCompare(right.fullName)
    )
    .slice(0, 3);

  return { students: analyticsStudents, topAttendanceStudents, topScoreStudents };
}

router.get('/teacher-analytics', auth, requireRole('teacher'), async (req, res) => {
  try {
    const month = getRequestedMonth(req.query.month);
    if (!month) {
      return res.status(400).json({ error: 'month must be a valid YYYY-MM value' });
    }
    if (!req.user.schoolId) {
      return res.status(403).json({ error: 'Your account is not assigned to a school' });
    }
    if (req.query.classId && !mongoose.Types.ObjectId.isValid(req.query.classId)) {
      return res.status(400).json({ error: 'Invalid class ID' });
    }

    const assignedClasses = await Class.find({
      schoolId: req.user.schoolId,
      teacherId: req.user._id,
      active: true,
    })
      .select('_id name gradeLevel section')
      .sort({ gradeLevel: 1, section: 1 })
      .lean();
    const classes = assignedClasses.map(classDoc => ({
      ...classDoc,
      fullName: `${classDoc.gradeLevel}${classDoc.section}`,
    }));

    if (req.query.classId && !classes.some(classDoc => String(classDoc._id) === req.query.classId)) {
      return res.status(403).json({ error: 'Not authorized for this class' });
    }

    const selectedClass = classes.find(classDoc => String(classDoc._id) === req.query.classId)
      || classes[0];
    if (!selectedClass) {
      return res.json({
        month,
        classes,
        classId: null,
        students: [],
        topAttendanceStudents: [],
        topScoreStudents: [],
      });
    }

    const analytics = await getTeacherClassAnalytics(selectedClass, month);

    res.json({
      month,
      classes,
      classId: String(selectedClass._id),
      ...analytics,
    });
  } catch (error) {
    console.error('Teacher analytics error:', error);
    res.status(500).json({ error: 'Failed to fetch teacher analytics' });
  }
});

router.post('/teacher-grades/bulk', auth, requireRole('teacher'), async (req, res) => {
  try {
    const { classId, month: requestedMonth, rows } = req.body || {};
    const month = getRequestedMonth(requestedMonth);
    if (!month) {
      return res.status(400).json({ error: 'month must be a valid YYYY-MM value' });
    }
    if (!classId || !mongoose.Types.ObjectId.isValid(classId)) {
      return res.status(400).json({ error: 'A valid class ID is required' });
    }
    if (!Array.isArray(rows)) {
      return res.status(400).json({ error: 'rows must be an array' });
    }
    if (!req.user.schoolId) {
      return res.status(403).json({ error: 'Your account is not assigned to a school' });
    }

    const classDoc = await Class.findOne({
      _id: classId,
      schoolId: req.user.schoolId,
      teacherId: req.user._id,
      active: true,
    }).select('_id name gradeLevel section');
    if (!classDoc) {
      return res.status(403).json({ error: 'Not authorized for this class' });
    }

    const activeStudents = await Student.find({
      classId: classDoc._id,
      status: 'active',
    }).select('_id').lean();
    const allowedStudentIds = new Set(activeStudents.map(student => String(student._id)));
    if (rows.length !== activeStudents.length) {
      return res.status(400).json({ error: 'Provide one grade row for every active student in this class' });
    }

    const seenStudentIds = new Set();
    const operations = [];
    for (const row of rows) {
      if (!row || typeof row !== 'object' || Array.isArray(row)
        || !row.studentId || !mongoose.Types.ObjectId.isValid(row.studentId)) {
        return res.status(400).json({ error: 'Each row must include a valid student ID' });
      }
      const studentId = String(row.studentId);
      if (!allowedStudentIds.has(studentId) || seenStudentIds.has(studentId)) {
        return res.status(400).json({ error: 'Rows must contain each active student exactly once' });
      }
      seenStudentIds.add(studentId);

      const subjectScores = {};
      for (const subject of GRADE_SUBJECTS) {
        const value = typeof row[subject] === 'number'
          ? row[subject]
          : typeof row[subject] === 'string' && row[subject].trim()
            ? Number(row[subject])
            : NaN;
        if (!Number.isFinite(value) || value < 0 || value > 100) {
          return res.status(400).json({ error: `${subject} must be a number from 0 to 100` });
        }
        subjectScores[subject] = value;
      }
      const totalScore = roundScore(GRADE_SUBJECTS.reduce((total, subject) => total + subjectScores[subject], 0));
      operations.push({
        updateOne: {
          filter: { studentId, month },
          update: {
            $set: {
              schoolId: req.user.schoolId,
              classId: classDoc._id,
              studentId,
              month,
              ...subjectScores,
              totalScore,
              averageScore: Number((totalScore / GRADE_SUBJECTS.length).toFixed(2)),
              recordedBy: req.user._id,
            },
          },
          upsert: true,
        },
      });
    }

    if (seenStudentIds.size !== allowedStudentIds.size) {
      return res.status(400).json({ error: 'Rows must contain each active student exactly once' });
    }
    if (operations.length) await Grade.bulkWrite(operations, { ordered: true, runValidators: true });

    res.json({
      month,
      classId: String(classDoc._id),
      ...(await getTeacherClassAnalytics(classDoc, month)),
    });
  } catch (error) {
    console.error('Bulk save teacher grades error:', error);
    if (error.name === 'ValidationError' || error.name === 'CastError') {
      return res.status(400).json({ error: error.message });
    }
    res.status(500).json({ error: 'Failed to save student score' });
  }
});

router.get('/parent-analytics', auth, requireRole('parent'), async (req, res) => {
  try {
    const month = getRequestedMonth(req.query.month);
    if (!month) {
      return res.status(400).json({ error: 'month must be a valid YYYY-MM value' });
    }
    if (req.query.studentId && !mongoose.Types.ObjectId.isValid(req.query.studentId)) {
      return res.status(400).json({ error: 'Invalid student ID' });
    }

    const linkedIds = req.user.studentIds || [];
    const children = await Student.find({ _id: { $in: linkedIds } })
      .select('_id nameKh nameEn code classId')
      .populate('classId', 'name gradeLevel section')
      .sort({ nameKh: 1 })
      .lean();
    const selectedChild = children.find(child => String(child._id) === req.query.studentId)
      || (!req.query.studentId ? children[0] : null);
    if (req.query.studentId && !selectedChild) {
      return res.status(403).json({ error: 'Student is not linked to this parent account' });
    }

    const childOptions = children.map(child => ({
      studentId: String(child._id),
      fullName: getStudentFullName(child),
      className: child.classId?.name || '',
    }));
    if (!selectedChild) {
      return res.json({
        month,
        children: childOptions,
        studentId: null,
        monthlySummary: null,
        monthlyTrend: [],
      });
    }

    const months = getRecentMonths(month);
    const startDate = `${months[0]}-01`;
    const endDate = `${nextMonth(month)}-01`;
    const attendanceFilter = {
      studentId: selectedChild._id,
      date: { $gte: startDate, $lt: endDate },
      ...PARENT_ATTENDANCE_SHARE_FILTER,
    };
    const [attendanceRecords, classSchoolDates, grades] = await Promise.all([
      Attendance.find(attendanceFilter).select('date status').lean(),
      selectedChild.classId?._id
        ? Attendance.distinct('date', {
          classId: selectedChild.classId._id,
          date: { $gte: startDate, $lt: endDate },
          ...PARENT_ATTENDANCE_SHARE_FILTER,
        })
        : Attendance.distinct('date', attendanceFilter),
      Grade.find({ studentId: selectedChild._id, month: { $in: months } })
        .select(`month averageScore ${GRADE_SUBJECTS.join(' ')}`)
        .lean(),
    ]);

    const schoolDaysByMonth = new Map(months.map(item => [item, new Set()]));
    for (const date of classSchoolDates) {
      schoolDaysByMonth.get(date.slice(0, 7))?.add(date);
    }
    const attendanceByMonth = new Map(months.map(item => [
      item,
      { presentDays: 0, absentDays: 0, lateDays: 0 },
    ]));
    for (const record of attendanceRecords) {
      const monthKey = record.date.slice(0, 7);
      const attendance = attendanceByMonth.get(monthKey);
      if (!attendance) continue;
      if (record.status === 'present') attendance.presentDays++;
      if (record.status === 'absent') attendance.absentDays++;
      if (record.status === 'late') attendance.lateDays++;
    }

    const scoresByMonth = new Map();
    for (const grade of grades) {
      const current = scoresByMonth.get(grade.month) || { total: 0, count: 0 };
      const score = Number.isFinite(grade.averageScore)
        ? grade.averageScore
        : roundScore(GRADE_SUBJECTS.reduce((total, subject) => total + (Number(grade[subject]) || 0), 0) / GRADE_SUBJECTS.length);
      current.total += score;
      current.count++;
      scoresByMonth.set(grade.month, current);
    }
    const monthlyTrend = months.map(monthKey => {
      const attendance = attendanceByMonth.get(monthKey);
      const score = scoresByMonth.get(monthKey);
      const totalSchoolDays = schoolDaysByMonth.get(monthKey)?.size || 0;
      const averageScore = score ? roundScore(score.total / score.count) : 0;
      return {
        month: monthKey,
        presentDays: attendance.presentDays,
        attendanceRate: totalSchoolDays
          ? roundPercent(((attendance.presentDays + attendance.lateDays) / totalSchoolDays) * 100)
          : 0,
        averageScore,
        totalSchoolDays,
        lateDays: attendance.lateDays,
        hasScore: Boolean(score?.count),
      };
    });

    const currentAttendance = attendanceByMonth.get(month);
    const totalSchoolDays = schoolDaysByMonth.get(month)?.size || 0;
    const currentScore = scoresByMonth.get(month);
    const averageScore = currentScore ? roundScore(currentScore.total / currentScore.count) : 0;
    const monthlySummary = {
      presentDays: currentAttendance.presentDays,
      absentDays: currentAttendance.absentDays,
      lateDays: currentAttendance.lateDays,
      totalSchoolDays,
      attendanceRate: totalSchoolDays
        ? roundPercent(((currentAttendance.presentDays + currentAttendance.lateDays) / totalSchoolDays) * 100)
        : 0,
      averageScore,
      scoreStatus: getScoreStatus(averageScore),
      hasScore: Boolean(currentScore?.count),
    };

    res.json({
      month,
      children: childOptions,
      studentId: String(selectedChild._id),
      studentName: getStudentFullName(selectedChild),
      monthlySummary,
      monthlyTrend,
    });
  } catch (error) {
    console.error('Parent analytics error:', error);
    res.status(500).json({ error: 'Failed to fetch parent analytics' });
  }
});

/**
 * GET /api/dashboard/summary
 * Get dashboard summary statistics
 */
router.get('/summary', auth, requireOwner, async (req, res) => {
  try {
    const now = new Date();
    const phnomPenhTime = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Phnom_Penh' }));
    const currentMonth = `${phnomPenhTime.getFullYear()}-${String(phnomPenhTime.getMonth() + 1).padStart(2, '0')}`;
    const today = `${phnomPenhTime.getFullYear()}-${String(phnomPenhTime.getMonth() + 1).padStart(2, '0')}-${String(phnomPenhTime.getDate()).padStart(2, '0')}`;

    const schoolClasses = await Class.find({ schoolId: req.user.schoolId, active: true })
      .populate('teacherId', 'name')
      .sort({ gradeLevel: 1, section: 1 });
    const classIds = schoolClasses.map(classDoc => classDoc._id);
    const classFilter = { classId: { $in: classIds } };

    // 1. Active students count
    const activeStudents = await Student.countDocuments({ ...classFilter, status: 'active' });

    // 2. Invoices for current month
    const monthFilter = { month: currentMonth, ...classFilter };
    const invoices = await Invoice.find(monthFilter).lean();

    const billedThisMonth = invoices.reduce((sum, inv) => sum + inv.amountCents - inv.discountCents, 0);
    const collectedThisMonth = invoices.reduce((sum, inv) => sum + inv.paidCents, 0);
    const totalUnpaid = invoices.reduce((sum, inv) => sum + Math.max(0, inv.amountCents - inv.discountCents - inv.paidCents), 0);

    // 3. On-time rate (paid by due date / billed)
    let onTimeRate = 0;
    if (billedThisMonth > 0) {
      const onTimePayments = invoices.filter(inv => inv.paidCents >= inv.amountCents - inv.discountCents && inv.dueDate && new Date(inv.dueDate) >= new Date(inv.createdAt)).length;
      const totalBilledCount = invoices.length;
      onTimeRate = totalBilledCount > 0 ? (onTimePayments / totalBilledCount * 100) : 0;
    }

    // 4. Expenses this month
    const startOfMonth = new Date(`${currentMonth}-01`);
    const endOfMonth = new Date(startOfMonth);
    endOfMonth.setMonth(endOfMonth.getMonth() + 1);

    const expenseFilter = { date: { $gte: startOfMonth, $lt: endOfMonth } };
    const expensesThisMonth = await Expense.aggregate([
      { $match: expenseFilter },
      { $group: { _id: null, total: { $sum: '$amountCents' } } },
    ]);
    const expensesTotal = expensesThisMonth[0]?.total || 0;

    // 5. Net income
    const netIncome = collectedThisMonth - expensesTotal;

    // 6. Absent today
    const absentToday = await Attendance.countDocuments({
      ...classFilter,
      date: today,
      status: 'absent',
    });
    const [activeStudentsByClass, attendanceRecords] = await Promise.all([
      Student.aggregate([
        { $match: { classId: { $in: classIds }, status: 'active' } },
        { $group: { _id: '$classId', count: { $sum: 1 } } },
      ]),
      Attendance.find({ ...classFilter, date: today })
        .populate('studentId', 'code nameKh nameEn')
        .populate('classId', 'name gradeLevel section')
        .populate('recordedBy', 'name')
        .populate('markedBy', 'name')
        .sort({ 'classId.gradeLevel': 1, 'studentId.nameKh': 1 })
        .lean(),
    ]);
    const studentCountByClass = new Map(
      activeStudentsByClass.map(item => [item._id.toString(), item.count])
    );
    const recordsByClass = new Map();
    for (const record of attendanceRecords) {
      const id = record.classId?._id?.toString();
      if (!id) continue;
      if (!recordsByClass.has(id)) recordsByClass.set(id, []);
      recordsByClass.get(id).push(record);
    }
    const attendanceByClass = schoolClasses.map(classDoc => {
      const records = recordsByClass.get(classDoc._id.toString()) || [];
      const present = records.filter(record => record.status === 'present').length;
      const late = records.filter(record => record.status === 'late').length;
      const excused = records.filter(record => ['excused', 'permission'].includes(record.status)).length;
      const absent = records.filter(record => record.status === 'absent').length;
      const studentCount = studentCountByClass.get(classDoc._id.toString()) || 0;
      return {
        class: { _id: classDoc._id, name: classDoc.name, gradeLevel: classDoc.gradeLevel, section: classDoc.section },
        teacher: classDoc.teacherId,
        studentCount,
        present,
        late,
        excused,
        absent,
        recorded: records.length,
        rate: studentCount ? Math.round(((present + late) / studentCount) * 1000) / 10 : 0,
      };
    });
    const attendanceSummary = attendanceByClass.reduce((summary, item) => {
      summary.present += item.present;
      summary.late += item.late;
      summary.excused += item.excused;
      summary.absent += item.absent;
      summary.recorded += item.recorded;
      summary.students += item.studentCount;
      return summary;
    }, { present: 0, late: 0, excused: 0, absent: 0, recorded: 0, students: 0 });
    attendanceSummary.rate = attendanceSummary.students
      ? Math.round(((attendanceSummary.present + attendanceSummary.late) / attendanceSummary.students) * 1000) / 10
      : 0;
    const absentStudents = attendanceRecords.filter(record =>
      ['absent', 'excused', 'permission'].includes(record.status)
    );

    // 7. Income/Expense chart data (last 6 months)
    const months = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(phnomPenhTime.getFullYear(), phnomPenhTime.getMonth() - i, 1);
      months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    }

    // Income by month
    const incomePipeline = [
      { $match: { month: { $in: months }, ...classFilter } },
      { $group: { _id: '$month', total: { $sum: '$paidCents' } } },
    ];
    const incomeResults = await Invoice.aggregate(incomePipeline);
    const incomeMap = new Map(incomeResults.map(r => [r._id, r.total]));

    // Expenses by month
    const expenseChartPipeline = [
      { $match: { date: { $gte: new Date(months[0] + '-01'), $lt: new Date(months[months.length - 1]) } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m', date: '$date' } },
          total: { $sum: '$amountCents' },
        },
      },
    ];
    const expenseResults = await Expense.aggregate(expenseChartPipeline);
    const expenseMap = new Map(expenseResults.map(r => [r._id, r.total]));

    const chartData = months.map(m => ({
      month: m,
      income: incomeMap.get(m) || 0,
      expenses: expenseMap.get(m) || 0,
    }));

    // 8. Top 10 overdue students
    const overdueInvoices = await Invoice.find({
      ...classFilter,
      $or: [
        { status: 'overdue' },
        {
          dueDate: { $lt: new Date() },
          $expr: {
            $lt: [
              '$paidCents',
              { $subtract: ['$amountCents', { $ifNull: ['$discountCents', 0] }] },
            ],
          },
        },
      ],
    })
      .populate('studentId', 'code nameKh nameEn guardianPhone classId')
      .populate('classId', 'name gradeLevel section')
      .sort({ dueDate: 1 })
      .limit(10)
      .lean();

    // Filter to only truly overdue (balance > 0 and dueDate passed)
    const nowDate = new Date();
    const topOverdue = overdueInvoices
      .filter(inv => {
        const balance = inv.amountCents - inv.discountCents - inv.paidCents;
        return balance > 0 && inv.dueDate && new Date(inv.dueDate) < nowDate;
      })
      .slice(0, 10)
      .map(inv => ({
        student: inv.studentId,
        class: inv.classId,
        balanceCents: inv.amountCents - inv.discountCents - inv.paidCents,
        dueDate: inv.dueDate,
        invoiceNumber: inv.number,
      }));

    res.json({
      activeStudents,
      billedThisMonth,
      collectedThisMonth,
      totalUnpaid,
      expensesThisMonth: expensesTotal,
      netIncome,
      absentToday,
      attendanceSummary,
      attendanceByClass,
      absentStudents,
      onTimeRate: Math.round(onTimeRate * 10) / 10,
      collectionRate: billedThisMonth > 0 ? Math.round((collectedThisMonth / billedThisMonth) * 1000) / 10 : 0,
      chartData,
      topOverdue,
    });
  } catch (error) {
    console.error('Dashboard summary error:', error);
    res.status(500).json({ error: 'Failed to fetch dashboard summary' });
  }
});

function getEmptySummary() {
  return {
    activeStudents: 0,
    billedThisMonth: 0,
    collectedThisMonth: 0,
    totalUnpaid: 0,
    expensesThisMonth: 0,
    netIncome: 0,
    absentToday: 0,
    onTimeRate: 0,
    collectionRate: 0,
    chartData: [],
    topOverdue: [],
  };
}

module.exports = router;