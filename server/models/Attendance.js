const mongoose = require('mongoose');

const attendanceSchema = new mongoose.Schema({
  schoolId: {
    type: mongoose.Schema.Types.ObjectId,
    default: null,
  },
  studentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Student',
    required: true,
  },
  classId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Class',
    required: true,
  },
  date: {
    type: String, // YYYY-MM-DD format
    required: true,
  },
  status: {
    type: String,
    enum: ['present', 'late', 'excused', 'permission', 'absent'],
    required: true,
  },
  note: {
    type: String,
    trim: true,
    maxlength: 500,
    default: '',
  },
  teacherNote: {
    type: String,
    trim: true,
    maxlength: 500,
    default: '',
  },
  recordedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
  },
  markedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  sentToParent: {
    type: Boolean,
    default: false,
  },
  sentToFamily: {
    type: Boolean,
    default: false,
  },
  sentToOwner: {
    type: Boolean,
    default: false,
  },
  sentToOwnerAt: {
    type: Date,
    default: null,
  },
  sentToParents: {
    type: Boolean,
    default: false,
  },
  sentToParentsAt: {
    type: Date,
    default: null,
  },
  sentAt: {
    type: Date,
    default: null,
  },
  notifiedAt: {
    type: Date,
    default: null,
  },
  notifiedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
  },
}, {
  timestamps: true,
  toJSON: {
    virtuals: true,
    transform: function(doc, ret) {
      delete ret.__v;
      return ret;
    },
  },
});

// Compound unique index: one record per student per date
attendanceSchema.index({ studentId: 1, date: 1 }, { unique: true });
attendanceSchema.index({ classId: 1, date: 1 });
attendanceSchema.index({ date: 1, status: 1 });

// Static method to save attendance records with one upsert per student
attendanceSchema.statics.saveAttendance = async function(records, recordedBy, schoolId, options = {}) {
  const sentAt = options.sendToFamily ? new Date() : null;
  const sentToOwnerAt = options.sentToOwner ? new Date() : null;
  const sentToParentsAt = options.sentToParents ? new Date() : null;
  const savedRecords = await Promise.all(records.map(record =>
    this.findOneAndUpdate(
      { studentId: record.studentId, date: record.date },
      { $set: {
        schoolId,
        studentId: record.studentId,
        classId: record.classId,
        date: record.date,
        status: record.status,
        note: record.note || record.teacherNote || '',
        teacherNote: record.teacherNote || record.note || '',
        recordedBy,
        markedBy: recordedBy,
        sentToParent: false,
        notifiedAt: null,
        notifiedBy: null,
        sentToFamily: Boolean(options.sendToFamily),
        sentAt,
        ...(options.sentToOwner ? { sentToOwner: true, sentToOwnerAt } : {}),
        ...(options.sentToParents ? { sentToParents: true, sentToParentsAt } : {}),
      } },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
    )
  ));

  return {
    records: savedRecords.filter(Boolean),
    saved: savedRecords.filter(Boolean).length,
    sentToFamily: Boolean(options.sendToFamily),
    sentAt,
    sentToOwner: Boolean(options.sentToOwner),
    sentToOwnerAt,
    sentToParents: Boolean(options.sentToParents),
    sentToParentsAt,
  };
};

// Static method to get attendance for a class on a date
attendanceSchema.statics.getForClassDate = function(classId, date) {
  return this.find({ classId, date })
    .populate('studentId', 'code nameKh nameEn')
    .sort({ 'studentId.nameKh': 1 });
};

// Static method to get monthly report for a class
attendanceSchema.statics.getMonthlyReport = async function(classId, month) {
  // month format: YYYY-MM
  const startDate = `${month}-01`;
  const endDate = `${month}-31`;

  const records = await this.find({
    classId,
    date: { $gte: startDate, $lte: endDate },
  }).populate('studentId', 'code nameKh nameEn');

  // Group by student
  const studentMap = new Map();

  for (const record of records) {
    const studentId = record.studentId._id.toString();
    if (!studentMap.has(studentId)) {
      studentMap.set(studentId, {
        student: record.studentId,
        present: 0,
        late: 0,
        excused: 0,
        absent: 0,
      });
    }
    const stats = studentMap.get(studentId);
    if (record.status === 'permission') {
      stats.excused++;
    } else {
      stats[record.status]++;
    }
  }

  // Calculate totals
  const daysInMonth = new Date(parseInt(month.split('-')[0]), parseInt(month.split('-')[1]), 0).getDate();

  return Array.from(studentMap.values()).map(item => ({
    student: item.student,
    present: item.present,
    late: item.late,
    excused: item.excused,
    permission: item.excused,
    absent: item.absent,
    total: item.present + item.late + item.excused + item.absent,
    rate: daysInMonth > 0 ? ((item.present + item.late) / daysInMonth * 100).toFixed(1) : 0,
  }));
};

// Static method to check if attendance exists for class/date
attendanceSchema.statics.existsForClassDate = function(classId, date) {
  return this.exists({ classId, date });
};

module.exports = mongoose.model('Attendance', attendanceSchema);