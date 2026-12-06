const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true,
    maxlength: 100,
  },
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true,
    maxlength: 255,
  },
  phone: {
    type: String,
    trim: true,
    maxlength: 20,
    default: '',
  },
  avatarUrl: {
    type: String,
    trim: true,
    maxlength: 1400000,
    default: '',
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
  schoolId: {
    type: mongoose.Schema.Types.ObjectId,
    default: null,
  },
  baseMonthlySalaryCents: {
    type: Number,
    min: 0,
    default: 35000,
  },
  passwordHash: {
    type: String,
    required: true,
    select: false, // Never return in queries by default
  },
  role: {
    type: String,
    enum: ['owner', 'admin', 'accountant', 'teacher', 'parent'],
    required: true,
    default: 'teacher',
  },
  studentIds: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Student',
  }],
  active: {
    type: Boolean,
    default: true,
  },
  // For teachers: reference to their class
  teacherClassId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Class',
    default: null,
  },
}, {
  timestamps: true,
  toJSON: {
    transform: function(doc, ret) {
      delete ret.passwordHash;
      delete ret.__v;
      return ret;
    },
  },
});

// Indexes
userSchema.index({ role: 1 });
userSchema.index({ active: 1 });

// Virtual for password (not stored)
userSchema.virtual('password').set(function(password) {
  this._password = password;
});

// Pre-save hook to hash a plaintext password assigned through the virtual.
userSchema.pre('save', async function() {
  if (!this._password) return;

  const salt = await bcrypt.genSalt(12);
  this.passwordHash = await bcrypt.hash(this._password, salt);
  this._password = undefined;
});

// Method to compare password
userSchema.methods.comparePassword = async function(candidatePassword) {
  return bcrypt.compare(candidatePassword, this.passwordHash);
};

// Static method to find by email
userSchema.statics.findByEmail = function(email) {
  return this.findOne({ email: email.toLowerCase() }).select('+passwordHash');
};

module.exports = mongoose.model('User', userSchema);