const mongoose = require('mongoose');

const studentFeeChargeSchema = new mongoose.Schema({
  schoolId: {
    type: mongoose.Schema.Types.ObjectId,
    required: true,
    index: true,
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
  assignedByTeacherId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  itemId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'SchoolCatalogItem',
  },
  itemNameKm: {
    type: String,
    required: true,
    trim: true,
  },
  itemNameEn: {
    type: String,
    required: true,
    trim: true,
  },
  category: {
    type: String,
    enum: ['uniform', 'material', 'exam', 'extra_class'],
    required: true,
  },
  extraClassId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'ExtraClass',
  },
  month: {
    type: String,
    match: /^\d{4}-(0[1-9]|1[0-2])$/,
  },
  quantity: {
    type: Number,
    required: true,
    min: 1,
  },
  unitPriceUsd: {
    type: Number,
    required: true,
    min: 0.01,
  },
  totalAmountUsd: {
    type: Number,
    required: true,
    min: 0.01,
  },
  paidAmountUsd: {
    type: Number,
    default: 0,
    min: 0,
  },
  pendingAmountUsd: {
    type: Number,
    default: 0,
    min: 0,
  },
  remainingAmountUsd: {
    type: Number,
    required: true,
    min: 0,
  },
  status: {
    type: String,
    enum: ['unpaid', 'partial', 'paid'],
    default: 'unpaid',
  },
  note: {
    type: String,
    trim: true,
    maxlength: 500,
    default: '',
  },
}, {
  timestamps: true,
  toJSON: {
    virtuals: true,
    transform: (doc, ret) => {
      delete ret.__v;
      return ret;
    },
  },
});

studentFeeChargeSchema.index({ schoolId: 1, createdAt: -1 });
studentFeeChargeSchema.index({ studentId: 1, status: 1, createdAt: -1 });
studentFeeChargeSchema.index({ assignedByTeacherId: 1, createdAt: -1 });
studentFeeChargeSchema.index(
  { extraClassId: 1, studentId: 1, month: 1 },
  {
    unique: true,
    partialFilterExpression: { extraClassId: { $type: 'objectId' } },
  }
);

module.exports = mongoose.model('StudentFeeCharge', studentFeeChargeSchema);
