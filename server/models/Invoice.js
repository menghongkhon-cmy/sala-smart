const mongoose = require('mongoose');

const invoiceSchema = new mongoose.Schema({
  number: {
    type: String,
    required: true,
    unique: true,
    trim: true,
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
  month: {
    type: String, // YYYY-MM format
    required: true,
  },
  amountCents: {
    type: Number,
    required: true,
    min: 0,
  },
  discountCents: {
    type: Number,
    default: 0,
    min: 0,
  },
  dueDate: {
    type: Date,
    required: true,
  },
  paidCents: {
    type: Number,
    default: 0,
    min: 0,
  },
  pendingPaymentCents: {
    type: Number,
    default: 0,
    min: 0,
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

// Compound unique index: one invoice per student per month
invoiceSchema.index({ studentId: 1, month: 1 }, { unique: true });
invoiceSchema.index({ classId: 1, month: 1 });
invoiceSchema.index({ month: 1, status: 1 });
invoiceSchema.index({ dueDate: 1 });

// Virtual for balance
invoiceSchema.virtual('balanceCents').get(function() {
  return Math.max(0, this.amountCents - (this.discountCents || 0) - (this.paidCents || 0));
});

invoiceSchema.virtual('paidAmount').get(function() {
  return (this.paidCents || 0) / 100;
});

invoiceSchema.virtual('remainingBalance').get(function() {
  return this.balanceCents / 100;
});

// Virtual for status
invoiceSchema.virtual('status').get(function() {
  const balance = this.balanceCents;
  if (balance <= 0) return 'paid';
  if ((this.paidCents || 0) > 0) return 'partial';
  return 'unpaid';
});

// Virtual for isOverdue
invoiceSchema.virtual('isOverdue').get(function() {
  return this.balanceCents > 0 && this.dueDate && new Date(this.dueDate) < new Date();
});

// Static method to get next invoice number
invoiceSchema.statics.getNextNumber = async function() {
  const Counter = mongoose.model('Counter');
  const counter = await Counter.findByIdAndUpdate(
    'invoiceNumber',
    { $inc: { seq: 1 } },
    { new: true, upsert: true }
  );
  return `INV-${String(counter.seq).padStart(6, '0')}`;
};

// Static method to generate invoices for a class/month
invoiceSchema.statics.generateForClass = async function(classId, month, dueDate, discountMap = {}) {
  const Student = mongoose.model('Student');
  const Class = mongoose.model('Class');

  const classDoc = await Class.findById(classId);
  if (!classDoc) throw new Error('Class not found');

  const students = await Student.find({ classId, status: 'active' });
  const results = { created: 0, skipped: 0, errors: [] };

  for (const student of students) {
    try {
      const existing = await this.findOne({ studentId: student._id, month });
      if (existing) {
        results.skipped++;
        continue;
      }

      const discountCents = discountMap[student._id.toString()] || 0;
      const number = await this.getNextNumber();

      await this.create({
        number,
        studentId: student._id,
        classId,
        month,
        amountCents: classDoc.monthlyFeeCents,
        discountCents,
        dueDate: new Date(dueDate),
      });

      results.created++;
    } catch (error) {
      results.errors.push({ studentId: student._id, error: error.message });
    }
  }

  return results;
};

// Static method to generate for all classes
invoiceSchema.statics.generateForAllClasses = async function(month, dueDate, discountMap = {}) {
  const Class = mongoose.model('Class');
  const classes = await Class.find({ active: true });

  let totalCreated = 0;
  let totalSkipped = 0;
  const allErrors = [];

  for (const classDoc of classes) {
    const results = await this.generateForClass(classDoc._id, month, dueDate, discountMap);
    totalCreated += results.created;
    totalSkipped += results.skipped;
    allErrors.push(...results.errors);
  }

  return { created: totalCreated, skipped: totalSkipped, errors: allErrors };
};

// Static method to get invoices with populated data
invoiceSchema.statics.getWithDetails = function(filter = {}) {
  return this.find(filter)
    .populate('studentId', 'code nameKh nameEn classId')
    .populate('classId', 'name gradeLevel section')
    .sort({ createdAt: -1 });
};

module.exports = mongoose.model('Invoice', invoiceSchema);