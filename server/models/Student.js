const mongoose = require('mongoose');

const studentSchema = new mongoose.Schema({
  code: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    uppercase: true,
  },
  nameKh: {
    type: String,
    required: true,
    trim: true,
    maxlength: 100,
  },
  nameEn: {
    type: String,
    trim: true,
    maxlength: 100,
  },
  gender: {
    type: String,
    enum: ['male', 'female'],
    required: true,
  },
  dateOfBirth: {
    type: Date,
  },
  classId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Class',
    required: true,
  },
  schoolId: {
    type: mongoose.Schema.Types.ObjectId,
    default: null,
  },
  parentName: {
    type: String,
    trim: true,
    maxlength: 100,
  },
  parentEmail: {
    type: String,
    trim: true,
    lowercase: true,
    maxlength: 255,
  },
  parentPhone: {
    type: String,
    trim: true,
    maxlength: 20,
  },
  guardianName: {
    type: String,
    trim: true,
    maxlength: 100,
  },
  guardianPhone: {
    type: String,
    trim: true,
    maxlength: 20,
  },
  status: {
    type: String,
    enum: ['active', 'left'],
    default: 'active',
  },
  enrollmentDate: {
    type: Date,
    default: Date.now,
  },
  address: {
    type: String,
    trim: true,
    maxlength: 200,
  },
  notes: {
    type: String,
    trim: true,
    maxlength: 500,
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

// Indexes
studentSchema.index({ classId: 1, status: 1 });
studentSchema.index({ nameKh: 'text', nameEn: 'text' });
studentSchema.index({ status: 1 });

// Virtual for age
studentSchema.virtual('age').get(function() {
  if (!this.dateOfBirth) return null;
  const today = new Date();
  const birth = new Date(this.dateOfBirth);
  let age = today.getFullYear() - birth.getFullYear();
  const monthDiff = today.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) {
    age--;
  }
  return age;
});

// Virtual for full name
studentSchema.virtual('fullName').get(function() {
  return this.nameKh + (this.nameEn ? ` (${this.nameEn})` : '');
});

// Virtual for balance (computed from invoices/payments)
studentSchema.virtual('balanceCents').get(function() {
  // This will be populated by aggregation
  return 0;
});

// Static method to get next student code
studentSchema.statics.getNextCode = async function() {
  const Counter = mongoose.model('Counter');
  const [latestCode] = await this.aggregate([
    { $match: { code: /^S\d+$/ } },
    {
      $project: {
        sequence: {
          $convert: {
            input: {
              $substrBytes: [
                '$code',
                1,
                { $subtract: [{ $strLenBytes: '$code' }, 1] },
              ],
            },
            to: 'long',
            onError: 0,
            onNull: 0,
          },
        },
      },
    },
    { $group: { _id: null, maxSequence: { $max: '$sequence' } } },
  ]);
  const existingSequence = Number(latestCode?.maxSequence || 0);
  await Counter.findByIdAndUpdate(
    'studentCode',
    { $max: { seq: existingSequence } },
    { new: true, upsert: true }
  );
  const counter = await Counter.findByIdAndUpdate(
    'studentCode',
    { $inc: { seq: 1 } },
    { new: true, upsert: true }
  );
  return `S${String(counter.seq).padStart(4, '0')}`;
};

// Static method to find active students with class info
studentSchema.statics.getActiveWithClass = function(filter = {}) {
  return this.find({ ...filter, status: 'active' })
    .populate('classId', 'name gradeLevel section monthlyFeeCents')
    .sort({ code: 1 });
};

// Static method to find by class
studentSchema.statics.findByClass = function(classId, status = 'active') {
  return this.find({ classId, status })
    .sort({ nameKh: 1 });
};

module.exports = mongoose.model('Student', studentSchema);