const mongoose = require('mongoose');
const crypto = require('crypto');

function generateUniqueRequestNo(previousRequestNo) {
  const date = new Date();
  const dateStamp = [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, '0'),
    String(date.getUTCDate()).padStart(2, '0'),
  ].join('');
  let requestNo;
  do {
    requestNo = `REQ-${dateStamp}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  } while (requestNo === previousRequestNo);
  return requestNo;
}

const aiVerificationSchema = new mongoose.Schema({
  verified: { type: Boolean, default: false },
  confidence: { type: Number, min: 0, max: 1, default: 0 },
  detectedAmount: { type: Number, default: null },
  detectedCurrency: { type: String, trim: true, default: '' },
  detectedRef: { type: String, trim: true, default: '' },
  bankName: { type: String, trim: true, default: '' },
  statusText: { type: String, trim: true, default: '' },
  summaryKm: { type: String, trim: true, default: '' },
}, { _id: false });

const paymentRequestSchema = new mongoose.Schema({
  requestNo: {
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
  parentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  invoiceId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Invoice',
  },
  studentFeeChargeId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'StudentFeeCharge',
  },
  studentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Student',
    required: true,
  },
  amountCents: {
    type: Number,
    required: true,
    min: 1,
  },
  amountUsd: {
    type: Number,
    min: 0.01,
  },
  approvedAmountCents: {
    type: Number,
    min: 1,
  },
  approvedAmountUsd: {
    type: Number,
    min: 0.01,
  },
  remainingAfterApprovalCents: {
    type: Number,
    min: 0,
  },
  method: {
    type: String,
    enum: ['bank', 'qr'],
    required: true,
  },
  transactionReference: {
    type: String,
    required: false,
    trim: true,
    maxlength: 120,
  },
  receiptUrl: {
    type: String,
    trim: true,
  },
  receiptData: {
    type: Buffer,
    select: false,
  },
  receiptMimeType: {
    type: String,
    enum: ['', 'image/jpeg', 'image/png', 'image/webp'],
    default: '',
  },
  aiStatus: {
    type: String,
    enum: ['ai_checked', 'ai_verified', 'manual_review', 'verification_unavailable'],
    default: 'manual_review',
  },
  aiVerification: {
    type: aiVerificationSchema,
    default: null,
  },
  status: {
    type: String,
    enum: ['pending', 'confirmed', 'rejected'],
    default: 'pending',
  },
  requestedAt: {
    type: Date,
    required: true,
    default: Date.now,
  },
  confirmedAt: Date,
  confirmedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
  },
  rejectedAt: Date,
  rejectedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
  },
  paymentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Payment',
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

paymentRequestSchema.pre('validate', function(next) {
  if (typeof this.transactionReference === 'string' && !this.transactionReference.trim()) {
    this.transactionReference = undefined;
  }
  if (Boolean(this.invoiceId) === Boolean(this.studentFeeChargeId)) {
    this.invalidate('invoiceId', 'A payment request must reference exactly one tuition invoice or fee charge');
  }
  if (!this.requestNo) {
    this.requestNo = generateUniqueRequestNo();
  }
  next();
});

paymentRequestSchema.index({ parentId: 1, requestedAt: -1 });
paymentRequestSchema.index({ schoolId: 1, status: 1, requestedAt: -1 });
paymentRequestSchema.index({ invoiceId: 1, status: 1 });
paymentRequestSchema.index({ studentFeeChargeId: 1, status: 1 });
paymentRequestSchema.index(
  { schoolId: 1, transactionReference: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ['pending', 'confirmed', 'verified', 'paid'] },
      transactionReference: { $type: 'string', $gt: '' },
    },
  }
);

paymentRequestSchema.statics.generateUniqueRequestNo = generateUniqueRequestNo;

module.exports = mongoose.model('PaymentRequest', paymentRequestSchema);
