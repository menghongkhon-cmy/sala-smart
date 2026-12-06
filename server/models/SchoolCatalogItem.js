const mongoose = require('mongoose');

const schoolCatalogItemSchema = new mongoose.Schema({
  schoolId: {
    type: mongoose.Schema.Types.ObjectId,
    required: true,
    index: true,
  },
  nameKm: {
    type: String,
    required: true,
    trim: true,
    maxlength: 120,
  },
  nameEn: {
    type: String,
    required: true,
    trim: true,
    maxlength: 120,
  },
  category: {
    type: String,
    enum: ['uniform', 'material', 'exam'],
    required: true,
  },
  unitPriceUsd: {
    type: Number,
    required: true,
    min: 0.01,
  },
  description: {
    type: String,
    trim: true,
    maxlength: 500,
    default: '',
  },
  isActive: {
    type: Boolean,
    default: true,
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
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

schoolCatalogItemSchema.index({ schoolId: 1, category: 1, isActive: 1 });
schoolCatalogItemSchema.index({ schoolId: 1, nameEn: 1 }, { unique: true });

module.exports = mongoose.model('SchoolCatalogItem', schoolCatalogItemSchema);
