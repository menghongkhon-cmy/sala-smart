const mongoose = require('mongoose');

const gradeSchema = new mongoose.Schema({
  schoolId: {
    type: mongoose.Schema.Types.ObjectId,
    required: true,
  },
  classId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Class',
    required: true,
  },
  studentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Student',
    required: true,
  },
  month: {
    type: String,
    required: true,
    match: /^\d{4}-(0[1-9]|1[0-2])$/,
  },
  english: {
    type: Number,
    default: 0,
    min: 0,
    max: 100,
  },
  computer: {
    type: Number,
    default: 0,
    min: 0,
    max: 100,
  },
  generalKnowledge: {
    type: Number,
    default: 0,
    min: 0,
    max: 100,
  },
  culture: {
    type: Number,
    default: 0,
    min: 0,
    max: 100,
  },
  totalScore: {
    type: Number,
    default: 0,
    min: 0,
    max: 400,
  },
  averageScore: {
    type: Number,
    default: 0,
    min: 0,
    max: 100,
  },
  recordedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
}, {
  timestamps: true,
});

gradeSchema.pre('validate', function() {
  this.totalScore = Number((this.english + this.computer + this.generalKnowledge + this.culture).toFixed(2));
  this.averageScore = Number((this.totalScore / 4).toFixed(2));
});

gradeSchema.index({ studentId: 1, month: 1 }, { unique: true });
gradeSchema.index({ classId: 1, month: 1 });

module.exports = mongoose.model('Grade', gradeSchema);
