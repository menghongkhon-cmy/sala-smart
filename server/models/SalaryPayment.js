const mongoose = require('mongoose');

const salaryPaymentSchema = new mongoose.Schema({
  receiptNo: {
    type: String,
    required: true,
    unique: true,
    trim: true,
  },
  schoolId: {
    type: mongoose.Schema.Types.ObjectId,
    required: true,
    index: true,
  },
  teacherId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  recipientType: {
    type: String,
    enum: ['teacher', 'staff'],
  },
  bankName: {
    type: String,
    trim: true,
    maxlength: 100,
    default: '',
  },
  bankAccountNumber: {
    type: String,
    trim: true,
    maxlength: 40,
    default: '',
  },
  paidBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  month: {
    type: String,
    required: true,
    match: /^\d{4}-(0[1-9]|1[0-2])$/,
  },
  amountCents: {
    type: Number,
    required: true,
    min: 1,
  },
  method: {
    type: String,
    enum: ['bank', 'cash', 'qr', 'acleda'],
    required: true,
  },
  status: {
    type: String,
    enum: ['paid'],
    default: 'paid',
  },
  note: {
    type: String,
    trim: true,
    maxlength: 300,
    default: '',
  },
  paidAt: {
    type: Date,
    required: true,
    default: Date.now,
  },
  expenseId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Expense',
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

salaryPaymentSchema.index({ teacherId: 1, paidAt: -1 });
salaryPaymentSchema.index({ schoolId: 1, month: -1 });
salaryPaymentSchema.index({ teacherId: 1, month: 1 }, { unique: true });

module.exports = mongoose.model('SalaryPayment', salaryPaymentSchema);
