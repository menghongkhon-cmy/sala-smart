/**
 * Badge Component for Sala Smart
 * Status badges with text and color for accessibility
 */

import { t } from '../lang.js';

export const Badge = {
  // Status badge classes and labels
  statuses: {
    // Invoice statuses
    paid: { class: 'badge-success', label: t('fees.paid'), icon: 'check' },
    partial: { class: 'badge-warning', label: t('fees.partial'), icon: 'minus' },
    unpaid: { class: 'badge-danger', label: t('fees.unpaid'), icon: 'x' },
    overdue: { class: 'badge-danger', label: t('fees.overdue'), icon: 'alert' },

    // Attendance statuses
    present: { class: 'badge-success', label: t('attendance.present'), icon: 'check' },
    late: { class: 'badge-info', label: t('attendance.late'), icon: 'clock' },
    permission: { class: 'badge-warning', label: t('attendance.permission'), icon: 'clock' },
    excused: { class: 'badge-warning', label: t('attendance.excused'), icon: 'clock' },
    absent: { class: 'badge-danger', label: t('attendance.absent'), icon: 'x' },

    // User statuses
    active: { class: 'badge-success', label: t('common.active'), icon: 'check' },
    inactive: { class: 'badge-neutral', label: t('common.inactive'), icon: 'x' },
    left: { class: 'badge-neutral', label: t('students.left'), icon: 'log-out' },

    // Payment methods
    cash: { class: 'badge-info', label: t('fees.cash'), icon: 'dollar-sign' },
    bank: { class: 'badge-primary', label: t('fees.bank'), icon: 'building' },
    qr: { class: 'badge-success', label: t('fees.qr'), icon: 'qr-code' },

    // Expense categories
    salary: { class: 'badge-primary', label: t('expenses.categories.salary') },
    rent: { class: 'badge-info', label: t('expenses.categories.rent') },
    utilities: { class: 'badge-warning', label: t('expenses.categories.utilities') },
    materials: { class: 'badge-success', label: t('expenses.categories.materials') },
    maintenance: { class: 'badge-neutral', label: t('expenses.categories.maintenance') },
    marketing: { class: 'badge-danger', label: t('expenses.categories.marketing') },
    tax: { class: 'badge-neutral', label: t('expenses.categories.tax') },
    other: { class: 'badge-neutral', label: t('expenses.categories.other') },
  },

  render(status, options = {}) {
    const config = this.statuses[status] || { class: 'badge-neutral', label: status };
    const labelKeys = {
      paid: 'fees.paid',
      partial: 'fees.partial',
      unpaid: 'fees.unpaid',
      overdue: 'fees.overdue',
      present: 'attendance.present',
      late: 'attendance.late',
      permission: 'attendance.permission',
      excused: 'attendance.excused',
      absent: 'attendance.absent',
      active: 'common.active',
      inactive: 'common.inactive',
      left: 'students.left',
      cash: 'fees.cash',
      bank: 'fees.bank',
      qr: 'fees.qr',
      salary: 'expenses.categories.salary',
      rent: 'expenses.categories.rent',
      utilities: 'expenses.categories.utilities',
      materials: 'expenses.categories.materials',
      maintenance: 'expenses.categories.maintenance',
      marketing: 'expenses.categories.marketing',
      tax: 'expenses.categories.tax',
      other: 'expenses.categories.other',
    };
    const label = labelKeys[status] ? t(labelKeys[status]) : config.label;
    const showIcon = options.showIcon !== false;

    const icons = {
      check: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"></polyline></svg>',
      x: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>',
      minus: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><line x1="5" y1="12" x2="19" y2="12"></line></svg>',
      alert: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>',
      clock: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>',
      'log-out': '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>',
      'dollar-sign': '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><line x1="12" y1="1" x2="12" y2="23"></line><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"></path></svg>',
      building: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><rect x="3" y="21" width="18" height="1" rx="1"></rect><path d="M7 21V9a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v12"></path><path d="M9 21v-6"></path><path d="M15 21v-6"></path></svg>',
      'qr-code': '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><rect x="3" y="3" width="7" height="7"></rect><rect x="14" y="3" width="7" height="7"></rect><rect x="14" y="14" width="7" height="7"></rect><rect x="5" y="5" width="3" height="3"></rect><rect x="16" y="5" width="3" height="3"></rect><rect x="16" y="16" width="3" height="3"></rect><rect x="7" y="16" width="3" height="3"></rect></svg>',
    };

    const iconHtml = showIcon && config.icon && icons[config.icon]
      ? `<span class="badge-icon" aria-hidden="true">${icons[config.icon]}</span>`
      : '';

    return `
      <span class="badge ${config.class}" ${options.title ? `title="${this.escapeHtml(options.title)}"` : ''}>
        ${iconHtml}
        <span class="badge-text">${this.escapeHtml(label)}</span>
      </span>
    `;
  },

  // Render invoice status with amount context
  renderInvoiceStatus(invoice) {
    if (invoice.paidCents >= invoice.amountCents) {
      return this.render('paid');
    }
    if (invoice.paidCents > 0) {
      return this.render('partial');
    }
    if (invoice.dueDate && new Date(invoice.dueDate) < new Date()) {
      return this.render('overdue');
    }
    return this.render('unpaid');
  },

  // Render attendance status
  renderAttendanceStatus(status) {
    return this.render(status);
  },

  // Render payment method
  renderPaymentMethod(method) {
    return this.render(method);
  },

  // Render expense category
  renderExpenseCategory(category) {
    return this.render(category);
  },

  // Render user status
  renderUserStatus(active) {
    return this.render(active ? 'active' : 'inactive');
  },

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  },
};

// CSS for badge icons (add to styles.css if not present)
/*
.badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.badge-icon {
  flex-shrink: 0;
}
*/