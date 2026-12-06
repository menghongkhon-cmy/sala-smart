const mongoose = require('mongoose');

const expenseSchema = new mongoose.Schema({
  category: {
    type: String,
    enum: ['salary', 'rent', 'utilities', 'supplies', 'materials', 'maintenance', 'marketing', 'tax', 'other'],
    required: true,
  },
  schoolId: {
    type: mongoose.Schema.Types.ObjectId,
    default: null,
    index: true,
  },
  amountCents: {
    type: Number,
    required: true,
    min: 1,
  },
  date: {
    type: Date,
    required: true,
  },
  note: {
    type: String,
    trim: true,
    maxlength: 300,
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  salaryPaymentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'SalaryPayment',
    default: null,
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
expenseSchema.index({ date: -1 });
expenseSchema.index({ category: 1, date: -1 });
expenseSchema.index({ createdBy: 1 });

// Virtual for month (YYYY-MM)
expenseSchema.virtual('month').get(function() {
  if (!this.date) return null;
  const d = new Date(this.date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
});

// Static method to get monthly totals
expenseSchema.statics.getMonthlyTotals = async function(month) {
  // month format: YYYY-MM
  const startDate = new Date(`${month}-01`);
  const endDate = new Date(startDate);
  endDate.setMonth(endDate.getMonth() + 1);

  const pipeline = [
    { $match: { date: { $gte: startDate, $lt: endDate } } },
    { $group: { _id: '$category', total: { $sum: '$amountCents' }, count: { $sum: 1 } } },
    { $sort: { total: -1 } },
  ];

  const results = await this.aggregate(pipeline);
  const totals = {};
  let grandTotal = 0;

  for (const item of results) {
    totals[item._id] = { total: item.total, count: item.count };
    grandTotal += item.total;
  }

  return { totals, grandTotal };
};

// Static method to get expenses with details
expenseSchema.statics.getWithDetails = function(filter = {}) {
  return this.find(filter)
    .populate('createdBy', 'name')
    .sort({ date: -1, createdAt: -1 });
};

// Static method to get last 6 months data for chart
expenseSchema.statics.getChartData = async function() {
  const now = new Date();
  const months = [];

  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const monthStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    months.push(monthStr);
  }

  const startDate = new Date(months[0] + '-01');
  const endDate = new Date(months[months.length - 1]);
  endDate.setMonth(endDate.getMonth() + 1);

  const pipeline = [
    { $match: { date: { $gte: startDate, $lt: endDate } } },
    {
      $group: {
        _id: {
          month: { $dateToString: { format: '%Y-%m', date: '$date' } },
          category: '$category',
        },
        total: { $sum: '$amountCents' },
      },
    },
    { $sort: { '_id.month': 1 } },
  ];

  const results = await this.aggregate(pipeline);

  // Format for chart
  const categories = ['salary', 'rent', 'utilities', 'supplies', 'materials', 'maintenance', 'marketing', 'tax', 'other'];
  const chartData = {
    labels: months,
    datasets: {},
  };

  for (const cat of categories) {
    chartData.datasets[cat] = months.map(m => 0);
  }

  for (const item of results) {
    const monthIndex = months.indexOf(item._id.month);
    if (monthIndex >= 0) {
      chartData.datasets[item._id.category][monthIndex] = item.total;
    }
  }

  return chartData;
};

module.exports = mongoose.model('Expense', expenseSchema);