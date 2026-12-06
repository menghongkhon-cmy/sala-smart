/**
 * Expenses Page for Sala Smart
 */

import { app, t } from '../app.js';
import { api } from '../api.js';
import { toast } from '../components/toast.js';
import { Modal, confirmDialog } from '../components/modal.js';
import { Badge } from '../components/badge.js';
import { Table } from '../components/table.js';

export default class ExpensesPage {
  constructor(params = {}) {
    this.params = params;
    this.expenses = [];
    this.currentMonth = app.getCurrentMonth();
    this.filters = { month: this.currentMonth, category: '' };
    this.table = null;
    this.modal = null;
  }

  async render(container) {
    this.modal = new Modal();
    container.innerHTML = this.getSkeleton();
    container.innerHTML = this.getHTML();
    this.bindEvents();
    await this.loadExpenses();
  }

  getSkeleton() {
    return `
      <section class="page">
        <header class="page-header">
          <h1 class="skeleton-title"></h1>
          <button class="btn btn-primary skeleton-btn"></button>
        </header>
        <div class="filters skeleton-filters"></div>
        <div class="table-wrapper table-responsive">
          <table class="table">
            <thead><tr><th>${t('common.date')}</th><th>${t('expenses.category')}</th><th>${t('expenses.amount')}</th><th>${t('expenses.note')}</th><th>${t('expenses.createdBy')}</th><th>${t('common.actions')}</th></tr></thead>
            <tbody>${Array(5).fill('<tr><td colspan="6"><div class="skeleton-row"></div></td></tr>').join('')}</tbody>
          </table>
        </div>
      </section>
    `;
  }

  getHTML() {
    const canCreate = app.can('expenses', 'create');
    const categories = ['salary', 'rent', 'utilities', 'supplies', 'materials', 'maintenance', 'marketing', 'tax', 'other'];
    const canPayTeacher = ['owner', 'admin'].includes(app.user?.role);

    return `
      <section class="page">
        <header class="page-header">
          <h1>${t('nav.expenses')}</h1>
          ${canCreate ? `
            <button type="button" class="btn btn-primary" id="addExpenseBtn">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <line x1="12" y1="5" x2="12" y2="19"></line>
                <line x1="5" y1="12" x2="19" y2="12"></line>
              </svg>
              ${t('expenses.addExpense')}
            </button>
          ` : ''}
          ${canPayTeacher ? `
            <a class="btn btn-secondary" href="#salary">${t('salary.payStaffSalary')}</a>
          ` : ''}
        </header>

        <!-- Summary Cards -->
        <div class="expense-summary" id="expenseSummary">
          <!-- Populated after load -->
        </div>

        <!-- Filters -->
        <div class="card filters-card">
          <div class="card-body">
            <form id="filterForm" class="filters-form">
              <div class="form-group">
                <label for="filterMonth">${t('expenses.filterMonth')}</label>
                <input type="month" id="filterMonth" name="month" value="${this.filters.month}">
              </div>
              <div class="form-group">
                <label for="filterCategory">${t('expenses.filterCategory')}</label>
                <select id="filterCategory" name="category">
                  <option value="">${t('common.all')}</option>
                  ${categories.map(c => `<option value="${c}" ${this.filters.category === c ? 'selected' : ''}>${t('expenses.categories.' + c)}</option>`).join('')}
                </select>
              </div>
              <button type="submit" class="btn btn-primary">${t('common.search')}</button>
              <button type="button" class="btn btn-secondary" id="clearFilters">${t('common.clear')}</button>
            </form>
          </div>
        </div>

        <!-- Expenses Table -->
        <div class="card">
          <div class="card-body">
            <div id="expensesTable"></div>
          </div>
        </div>
      </section>
    `;
  }

  async loadExpenses() {
    try {
      const params = { ...this.filters };
      Object.keys(params).forEach(key => {
        if (params[key] === '' || params[key] === null) delete params[key];
      });

      const result = await api.getExpenses(params);
      this.expenses = result.expenses || [];

      // Load summary for the month
      if (this.filters.month) {
        await this.loadSummary();
      }

      this.renderTable();
      this.renderSummary();
    } catch (error) {
      console.error('Failed to load expenses:', error);
      toast.error(t('messages.error'));
    }
  }

  async loadSummary() {
    try {
      const summary = await api.getMonthlyExpenseSummary(this.filters.month);
      this.summaryData = summary;
    } catch (error) {
      console.error('Failed to load summary:', error);
    }
  }

  renderSummary() {
    const container = document.getElementById('expenseSummary');
    if (!container || !this.summaryData) return;

    const { totals, grandTotal } = this.summaryData;

    container.innerHTML = `
      <div class="expense-summary-cards kpi-grid">
        <article class="stat-card">
          <div class="stat-icon stat-expenses">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <line x1="12" y1="1" x2="12" y2="23"></line>
              <path d="M19 5v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5"></path>
              <path d="M9 11h6"></path>
              <path d="M9 15h6"></path>
            </svg>
          </div>
          <div class="stat-content">
            <p class="stat-label">${t('expenses.monthlyTotal')}</p>
            <p class="stat-value text-danger">${app.formatCurrency(grandTotal)}</p>
          </div>
        </article>
        ${Object.entries(totals).map(([cat, data]) => `
          <article class="stat-card stat-small">
            <div class="stat-content">
              <p class="stat-label">${Badge.renderExpenseCategory(cat)}</p>
              <p class="stat-value">${app.formatCurrency(data.total)}</p>
            </div>
          </article>
        `).join('')}
      </div>
    `;
  }

  renderTable() {
    const container = document.getElementById('expensesTable');
    if (!container) return;

    const columns = [
      { key: 'date', label: t('common.date'), sortable: true, format: (v) => app.formatShortDate(v) },
      { key: 'category', label: t('expenses.category'), sortable: true, format: (v) => Badge.renderExpenseCategory(v) },
      { key: 'amountCents', label: t('expenses.amount'), sortable: true, align: 'right', format: (v) => app.formatCurrency(v) },
      { key: 'note', label: t('expenses.note'), format: (v) => v || '—' },
      { key: 'createdBy', label: t('expenses.createdBy'), format: (v) => v?.name || '—' },
    ];

    const actions = {
      view: (row) => this.openModal(row),
      edit: (row) => this.openModal(row),
      render: (row) => {
        const canEdit = app.can('expenses', 'edit');
        const canDelete = app.can('expenses', 'delete');
        return `
          ${canEdit && !row.salaryPaymentId ? `<button type="button" class="btn btn-ghost btn-sm action-edit" data-expense-id="${row._id}" aria-label="${t('common.edit')}">${t('common.edit')}</button>` : ''}
          ${canDelete && !row.salaryPaymentId ? `<button type="button" class="btn btn-ghost btn-sm action-delete" data-expense-id="${row._id}" aria-label="${t('common.delete')}">${t('common.delete')}</button>` : ''}
        `;
      },
      delete: (row) => this.deleteExpense(row._id),
    };

    if (!this.table) {
      this.table = new Table({
        container,
        columns,
        data: this.expenses,
        keyField: '_id',
        pagination: false,
        onAction: actions,
      });
    } else {
      this.table.setData(this.expenses);
    }
  }

  bindEvents() {
    const tableContainer = document.getElementById('expensesTable');
    tableContainer?.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-expense-id]');
      if (!button || !tableContainer.contains(button)) return;

      const expense = this.expenses.find(item => item._id === button.dataset.expenseId);
      if (!expense) return;

      if (button.classList.contains('action-edit')) {
        this.openModal(expense);
      } else if (button.classList.contains('action-delete')) {
        this.deleteExpense(expense._id);
      }
    });

    // Add expense
    document.getElementById('addExpenseBtn')?.addEventListener('click', () => this.openModal());

    // Filter form
    document.getElementById('filterForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const formData = new FormData(e.target);
      this.filters = {
        month: formData.get('month') || this.currentMonth,
        category: formData.get('category') || '',
      };
      this.loadExpenses();
    });

    // Clear filters
    document.getElementById('clearFilters')?.addEventListener('click', () => {
      this.filters = { month: this.currentMonth, category: '' };
      document.getElementById('filterForm').reset();
      this.loadExpenses();
    });
  }

  async openModal(expense = null) {
    const isEdit = !!expense;
    const categories = ['salary', 'rent', 'utilities', 'materials', 'maintenance', 'marketing', 'tax', 'other'];

    this.modal.open({
      title: isEdit ? t('expenses.editExpense') : t('expenses.addExpense'),
      content: `
        <form id="expenseForm" novalidate>
          <div class="form-row">
            <div class="form-group">
              <label for="expenseCategory">${t('expenses.category')} <span class="required">*</span></label>
              <select id="expenseCategory" name="category" required>
                ${categories.map(c => `<option value="${c}" ${expense?.category === c ? 'selected' : ''}>${t('expenses.categories.' + c)}</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label for="expenseDate">${t('common.date')} <span class="required">*</span></label>
              <input type="date" id="expenseDate" name="date" required value="${expense?.date ? expense.date.split('T')[0] : app.getCurrentDate()}">
            </div>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label for="expenseAmount">${t('expenses.amount')} <span class="required">*</span></label>
              <div class="input-group">
                <input type="number" id="expenseAmount" name="amountCents" required min="1" step="100" value="${expense?.amountCents || ''}">
                <span class="input-suffix">${t('common.currencyName')}</span>
              </div>
            </div>
          </div>
          <div class="form-group">
            <label for="expenseNote">${t('expenses.note')}</label>
            <textarea id="expenseNote" name="note" rows="3" maxlength="300">${expense?.note || ''}</textarea>
          </div>
          <div id="formError" class="error-message"></div>
        </form>
      `,
      footer: `
        <button type="button" class="btn btn-secondary" id="modalCancel">${t('common.cancel')}</button>
        <button type="button" class="btn btn-primary" id="modalSave">${t('common.save')}</button>
      `,
    });

    setTimeout(() => document.getElementById('expenseAmount')?.focus(), 100);

    document.getElementById('modalCancel').addEventListener('click', () => this.modal.close());
    document.getElementById('modalSave').addEventListener('click', () => this.saveExpense(expense));
    document.getElementById('expenseForm').addEventListener('submit', (e) => {
      e.preventDefault();
      this.saveExpense(expense);
    });
  }

  async saveExpense(expense) {
    const form = document.getElementById('expenseForm');
    const errorDiv = document.getElementById('formError');
    const saveBtn = document.getElementById('modalSave');

    const formData = new FormData(form);
    const data = {
      category: formData.get('category'),
      amountCents: parseInt(formData.get('amountCents')),
      date: new Date(formData.get('date')),
      note: formData.get('note') || '',
    };

    if (!data.category || !data.amountCents || !data.date) {
      errorDiv.textContent = t('validation.required');
      return;
    }

    saveBtn.classList.add('loading');
    errorDiv.textContent = '';

    try {
      if (expense) {
        await api.updateExpense(expense._id, data);
        toast.success(t('messages.updated'));
      } else {
        await api.createExpense(data);
        toast.success(t('messages.created'));
      }
      this.modal.close();
      this.loadExpenses();
    } catch (error) {
      errorDiv.textContent = error.data?.error || t('messages.error');
    } finally {
      saveBtn.classList.remove('loading');
    }
  }

  async deleteExpense(expenseId) {
    const confirmed = await confirmDialog(
      t('expenses.confirmDelete'),
      { title: t('expenses.deleteExpense'), danger: true }
    );

    if (!confirmed) return;

    try {
      await api.deleteExpense(expenseId);
      toast.success(t('expenses.expenseDeleted'));
      this.loadExpenses();
    } catch (error) {
      toast.error(t('messages.error'));
    }
  }

  destroy() {
    this.modal?.close();
    this.table = null;
  }
}