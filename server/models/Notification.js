const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema({
  recipientId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  schoolId: {
    type: mongoose.Schema.Types.ObjectId,
    default: null,
  },
  type: {
    type: String,
    enum: ['attendance', 'attendance-report'],
    required: true,
  },
  attendanceId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Attendance',
    required: true,
  },
  studentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Student',
    required: true,
  },
  classId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Class',
    default: null,
  },
  teacherId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
  },
  reportDate: {
    type: String,
    default: null,
  },
  presentCount: {
    type: Number,
    min: 0,
    default: 0,
  },
  lateCount: {
    type: Number,
    min: 0,
    default: 0,
  },
  excusedCount: {
    type: Number,
    min: 0,
    default: 0,
  },
  absentCount: {
    type: Number,
    min: 0,
    default: 0,
  },
  studentCount: {
    type: Number,
    min: 0,
    default: 0,
  },
  reportedAt: {
    type: Date,
    default: null,
  },
  title: {
    type: String,
    required: true,
    maxlength: 150,
  },
  message: {
    type: String,
    required: true,
    maxlength: 500,
  },
}, {
  timestamps: true,
});

notificationSchema.index({ recipientId: 1, createdAt: -1 });
notificationSchema.index({ recipientId: 1, attendanceId: 1 }, { unique: true });
notificationSchema.index(
  { recipientId: 1, classId: 1, reportDate: 1 },
  {
    unique: true,
    partialFilterExpression: { type: 'attendance-report' },
  }
);

module.exports = mongoose.model('Notification', notificationSchema);
