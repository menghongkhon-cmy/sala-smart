const mongoose = require('mongoose');
const Counter = require('./Counter');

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

const paymentSchema = new mongoose.Schema({
  receiptNo: {
    type: String,
    required: true,
    unique: true,
    trim: true,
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
  method: {
    type: String,
    enum: ['cash', 'bank', 'qr'],
    required: true,
  },
  status: {
    type: String,
    enum: ['pending', 'verified', 'paid'],
    default: 'paid',
  },
  paidAt: {
    type: Date,
    required: true,
    default: Date.now,
  },
  receivedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  note: {
    type: String,
    trim: true,
    maxlength: 200,
  },
  transactionReference: {
    type: String,
    required: false,
    trim: true,
    maxlength: 120,
    unique: true,
    sparse: true,
  },
  referenceNumber: {
    type: String,
    required: false,
    trim: true,
    maxlength: 120,
    unique: true,
    sparse: true,
  },
  receiptUrl: {
    type: String,
    trim: true,
  },
  receiptMimeType: {
    type: String,
    enum: ['', 'image/jpeg', 'image/png', 'image/webp'],
    default: '',
  },
  aiStatus: {
    type: String,
    enum: ['none', 'ai_checked', 'ai_verified', 'manual_review', 'verification_unavailable'],
    default: 'none',
  },
  aiVerification: {
    type: aiVerificationSchema,
    default: null,
  },
  voided: {
    type: Boolean,
    default: false,
  },
  voidReason: {
    type: String,
    trim: true,
    maxlength: 200,
  },
  voidedAt: {
    type: Date,
  },
  voidedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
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
paymentSchema.index({ invoiceId: 1 });
paymentSchema.index({ studentFeeChargeId: 1 });
paymentSchema.index({ studentId: 1, paidAt: -1 });
paymentSchema.index({ paidAt: -1 });
paymentSchema.index({ voided: 1 });

paymentSchema.pre('validate', function(next) {
  for (const field of ['transactionReference', 'referenceNumber']) {
    if (this[field] == null
      || (typeof this[field] === 'string' && !this[field].trim())) {
      this[field] = undefined;
    }
  }
  if (Boolean(this.invoiceId) === Boolean(this.studentFeeChargeId)) {
    this.invalidate('invoiceId', 'A payment must reference exactly one tuition invoice or fee charge');
  }
  next();
});

// Static method to get next receipt number
paymentSchema.statics.getNextReceiptNo = async function() {
  const counter = await Counter.findByIdAndUpdate(
    'receiptNumber',
    { $inc: { seq: 1 } },
    { new: true, upsert: true }
  );
  return `RCP-${String(counter.seq).padStart(6, '0')}`;
};

// Static method to record payment with balance update (atomic)
paymentSchema.statics.recordPayment = async function(data) {
  const Invoice = mongoose.model('Invoice');
  const session = await mongoose.startSession();

  try {
    const result = await session.withTransaction(async () => {
      // Lock the invoice for update
      const invoice = await Invoice.findById(data.invoiceId).session(session);
      if (!invoice) throw new Error('Invoice not found');

      const balance = invoice.amountCents
        - invoice.discountCents
        - invoice.paidCents
        - (invoice.pendingPaymentCents || 0);
      if (data.amountCents > balance) {
        throw new Error('Payment amount exceeds remaining balance');
      }
      if (data.amountCents <= 0) {
        throw new Error('Payment amount must be greater than 0');
      }

      // Update invoice paid amount
      invoice.paidCents += data.amountCents;
      await invoice.save({ session });

      // Create payment record
      const receiptNo = await this.getNextReceiptNo();
      const payment = await this.create([{
        receiptNo,
        invoiceId: invoice._id,
        studentId: data.studentId,
        amountCents: data.amountCents,
        amountUsd: data.amountUsd ?? data.amountCents / 100,
        method: data.method,
        paidAt: data.paidAt || new Date(),
        receivedBy: data.receivedBy,
        note: data.note,
      }], { session });

      return payment[0];
    });

    return result;
  } finally {
    await session.endSession();
  }
};

// Static method to void payment (owner only)
paymentSchema.statics.voidPayment = async function(paymentId, reason, voidedBy) {
  const Invoice = mongoose.model('Invoice');
  const StudentFeeCharge = mongoose.model('StudentFeeCharge');
  const session = await mongoose.startSession();

  try {
    const result = await session.withTransaction(async () => {
      const payment = await this.findById(paymentId).session(session);
      if (!payment) throw new Error('Payment not found');
      if (payment.voided) throw new Error('Payment already voided');

      if (payment.studentFeeChargeId) {
        const charge = await StudentFeeCharge.findById(payment.studentFeeChargeId).session(session);
        if (!charge) throw new Error('Associated store charge not found');
        const paidCents = Math.max(
          0,
          Math.round((charge.paidAmountUsd || 0) * 100) - payment.amountCents
        );
        const totalCents = Math.round(charge.totalAmountUsd * 100);
        charge.paidAmountUsd = paidCents / 100;
        charge.remainingAmountUsd = Math.max(0, totalCents - paidCents) / 100;
        charge.status = charge.remainingAmountUsd <= 0
          ? 'paid'
          : paidCents > 0
            ? 'partial'
            : 'unpaid';
        await charge.save({ session });
      } else {
        const invoice = await Invoice.findById(payment.invoiceId).session(session);
        if (!invoice) throw new Error('Associated invoice not found');
        invoice.paidCents = Math.max(0, invoice.paidCents - payment.amountCents);
        await invoice.save({ session });
      }

      // Mark payment as voided
      payment.voided = true;
      payment.voidReason = reason;
      payment.voidedAt = new Date();
      payment.voidedBy = voidedBy;
      await payment.save({ session });

      return payment;
    });

    return result;
  } finally {
    await session.endSession();
  }
};

// Static method to get payments with details
paymentSchema.statics.getWithDetails = function(filter = {}) {
  return this.find(filter)
    .populate('invoiceId', 'number month amountCents discountCents')
    .populate('studentId', 'code nameKh nameEn')
    .populate('receivedBy', 'name')
    .populate('voidedBy', 'name')
    .sort({ paidAt: -1 });
};

module.exports = mongoose.model('Payment', paymentSchema);