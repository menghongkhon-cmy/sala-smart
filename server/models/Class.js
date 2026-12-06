const mongoose = require('mongoose');

const classSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true,
    maxlength: 20,
  },
  gradeLevel: {
    type: Number,
    required: true,
    min: 1,
    max: 8,
  },
  section: {
    type: String,
    required: true,
    trim: true,
    uppercase: true,
    maxlength: 2,
    enum: ['A', 'B', 'C', 'D'],
  },
  schoolId: {
    type: mongoose.Schema.Types.ObjectId,
    default: null,
  },
  teacherId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
  },
  monthlyFeeCents: {
    type: Number,
    required: true,
    min: 0,
    default: 4000, // $40.00 default
  },
  active: {
    type: Boolean,
    default: true,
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

// Compound index for unique class name per grade
classSchema.index({ schoolId: 1, gradeLevel: 1, section: 1 }, { unique: true });
classSchema.index({ active: 1 });
classSchema.index(
  { schoolId: 1, teacherId: 1 },
  { unique: true, partialFilterExpression: { teacherId: { $type: 'objectId' } } }
);

// Virtual for full class name (e.g., "1A")
classSchema.virtual('fullName').get(function() {
  return `${this.gradeLevel}${this.section}`;
});

// Virtual for students count
classSchema.virtual('studentsCount', {
  ref: 'Student',
  localField: '_id',
  foreignField: 'classId',
  count: true,
});

// Static method to get all active classes with teacher info
classSchema.statics.getActiveWithTeachers = function(schoolId) {
  return this.find({ schoolId, active: true })
    .populate('teacherId', 'name email')
    .sort({ gradeLevel: 1, section: 1 });
};

// Static method to get classes for a teacher
classSchema.statics.getForTeacher = function(teacherId, schoolId) {
  return this.find({ teacherId, schoolId, active: true })
    .populate('teacherId', 'name email')
    .sort({ gradeLevel: 1, section: 1 });
};

module.exports = mongoose.model('Class', classSchema);