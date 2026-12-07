const mongoose = require('mongoose');

const enrollmentSchema = new mongoose.Schema({
  studentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Student',
    required: true,
  },
  enrolledAt: {
    type: Date,
    default: Date.now,
  },
  status: {
    type: String,
    enum: ['active', 'inactive'],
    default: 'active',
  },
}, { _id: false });

const extraClassSchema = new mongoose.Schema({
  schoolId: {
    type: mongoose.Schema.Types.ObjectId,
    required: true,
    index: true,
  },
  name: {
    type: String,
    required: true,
    trim: true,
    maxlength: 100,
  },
  schedule: {
    type: String,
    trim: true,
    maxlength: 200,
    default: '',
  },
  teacherId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  monthlyFee: {
    type: Number,
    required: true,
    min: 0.01,
  },
  durationMonths: {
    type: Number,
    required: true,
    min: 1,
    max: 120,
    default: 10,
  },
  enrolledStudents: {
    type: [enrollmentSchema],
    default: [],
  },
  academicYear: {
    type: String,
    trim: true,
    maxlength: 20,
    default: () => String(new Date().getFullYear()),
  },
  status: {
    type: String,
    enum: ['active', 'archived'],
    default: 'active',
  },
}, {
  timestamps: true,
  toJSON: { virtuals: true, transform: (_doc, ret) => {
    delete ret.__v;
    return ret;
  } },
});

extraClassSchema.index({ schoolId: 1, status: 1, name: 1 });
extraClassSchema.index({ schoolId: 1, teacherId: 1, status: 1 });

extraClassSchema.virtual('timeSlot').get(function() {
  return this.schedule;
});

extraClassSchema.virtual('activeStudentsCount').get(function() {
  return this.enrolledStudents.filter(enrollment => enrollment.status === 'active').length;
});

extraClassSchema.virtual('totalExpectedRevenue').get(function() {
  return this.activeStudentsCount * this.monthlyFee * this.durationMonths;
});

module.exports = mongoose.model('ExtraClass', extraClassSchema);
