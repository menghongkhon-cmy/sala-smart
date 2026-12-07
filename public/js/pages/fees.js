/**
 * Fees Page for Sala Smart
 */

import { app, t } from '../app.js';
import { api } from '../api.js';
import { toast } from '../components/toast.js';
import { Modal, confirmDialog, alertDialog } from '../components/modal.js';
import { Badge } from '../components/badge.js';
import { Table } from '../components/table.js';

export default class FeesPage {
  constructor(params = {}) {
    this.params = params;
    this.invoices = [];
    this.paymentRequests = [];
    this.extraClassFees = [];
    this.classes = [];
    this.currentMonth = app.getCurrentMonth();
    this.filters = { month: this.currentMonth, classId: '', status: '' };
    this.table = null;
    this.modal = null;
  }

  async render(container) {
    this.modal = new Modal();
    container.innerHTML = this.getSkeleton();
    await this.loadInitialData();
    container.innerHTML = this.getHTML();
    this.bindEvents();
    await this.loadInvoices();
    if (app.can('fees', 'payment')) await this.loadPaymentRequests();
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
            <thead><tr><th>${t('fees.invoiceNumber')}</th><th>${t('fees.studentName')}</th><th>${t('fees.className')}</th><th>${t('fees.month')}</th><th>${t('fees.amount')}</th><th>${t('fees.paid')}</th><th>${t('fees.balance')}</th><th>${t('common.status')}</th><th>${t('common.actions')}</th></tr></thead>
            <tbody>${Array(5).fill('<tr><td colspan="9"><div class="skeleton-row"></div></td></tr>').join('')}</tbody>
          </table>
        </div>
      </section>
    `;
  }

  async loadInitialData() {
    try {
      const classes = await api.getClasses();
      this.classes = classes.filter(c => c.active);
    } catch (error) {
      console.error('Failed to load classes:', error);
      toast.error(t('messages.error'));
    }
  }

  getHTML() {
    const canGenerate = app.can('fees', 'generate');
    const canPayment = app.can('fees', 'payment');
    const monthOptions = this.getMonthOptions();

    return `
      <section class="page">
        <header class="page-header">
          <h1>${t('nav.fees')}</h1>
          ${canGenerate ? `
            <button type="button" class="btn btn-primary" id="generateInvoicesBtn">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                <polyline points="14 2 14 8 20 8"></polyline>
                <line x1="16" y1="13" x2="8" y2="13"></line>
                <line x1="16" y1="17" x2="8" y2="17"></line>
                <polyline points="10 9 9 9 8 9"></polyline>
              </svg>
              ${t('fees.generateInvoices')}
            </button>
          ` : ''}
        </header>

        ${canPayment ? `
          <section class="card">
            <div class="card-header"><h2 class="card-title">${t('fees.pendingParentPayments')}</h2></div>
            <div class="card-body"><div id="pendingPaymentRequests"></div></div>
          </section>
        ` : ''}

        <!-- Filters -->
        <div class="card filters-card">
          <div class="card-body">
            <form id="filterForm" class="filters-form">
              <div class="form-group">
                <label for="filterMonth">${t('fees.filterMonth')}</label>
                <select id="filterMonth" name="month">
                  ${monthOptions}
                </select>
              </div>
              <div class="form-group">
                <label for="filterClass">${t('fees.filterClass')}</label>
                <select id="filterClass" name="classId">
                  <option value="">${t('fees.selectAllClasses')}</option>
                  ${this.classes.map(c => `<option value="${c._id}">${c.name}</option>`).join('')}
                </select>
              </div>
              <div class="form-group">
                <label for="filterStatus">${t('fees.filterStatus')}</label>
                <select id="filterStatus" name="status">
                  <option value="">${t('common.all')}</option>
                  <option value="unpaid" ${this.filters.status === 'unpaid' ? 'selected' : ''}>${t('fees.unpaid')}</option>
                  <option value="partial" ${this.filters.status === 'partial' ? 'selected' : ''}>${t('fees.partial')}</option>
                  <option value="paid" ${this.filters.status === 'paid' ? 'selected' : ''}>${t('fees.paid')}</option>
                  <option value="overdue" ${this.filters.status === 'overdue' ? 'selected' : ''}>${t('fees.overdue')}</option>
                </select>
              </div>
              <button type="submit" class="btn btn-primary">${t('common.search')}</button>
              <button type="button" class="btn btn-secondary" id="clearFilters">${t('common.clear')}</button>
            </form>
          </div>
        </div>

        <!-- Invoices Table -->
        <div class="card">
          <div class="card-body">
            <div id="invoicesTable"></div>
          </div>
        </div>
        <section class="card">
          <div class="card-header"><h2 class="card-title">${t('extraClasses.feeLedgerTitle')}</h2></div>
          <div class="card-body"><div id="extraClassFeesTable"></div></div>
        </section>
      </section>
    `;
  }

  getMonthOptions() {
    const now = new Date();
    const options = [];
    for (let i = 0; i < 12; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = `${t('common.month')} ${d.getMonth() + 1}/${d.getFullYear()}`;
      options.push(`<option value="${value}" ${value === this.filters.month ? 'selected' : ''}>${label}</option>`);
    }
    return options.join('');
  }

  async loadInvoices() {
    try {
      const params = { ...this.filters };
      Object.keys(params).forEach(key => {
        if (params[key] === '' || params[key] === null) delete params[key];
      });
      const extraClassParams = { ...params };
      if (extraClassParams.status === 'overdue') delete extraClassParams.status;

      const [result, extraClassFees] = await Promise.all([
        api.getInvoices(params),
        api.getExtraClassFees(extraClassParams),
      ]);
      this.invoices = result.invoices || [];
      this.extraClassFees = extraClassFees || [];
      this.renderTable();
      this.renderExtraClassFees();
    } catch (error) {
      console.error('Failed to load invoices:', error);
      toast.error(t('messages.error'));
    }
  }

  renderTable() {
    const container = document.getElementById('invoicesTable');
    if (!container) return;

    const columns = [
      { key: 'number', label: t('fees.invoiceNumber'), sortable: true },
      { key: 'studentId', label: t('fees.studentName'), sortable: true, format: (v) => v?.nameKh || '—' },
      { key: 'classId', label: t('classes.className'), sortable: true, format: (v) => v?.name || '—' },
      { key: 'month', label: t('fees.month'), sortable: true, format: (v) => {
        const [year, month] = v.split('-');
        return `${t('common.month')} ${month}/${year.slice(2)}`;
      }},
      { key: 'amountCents', label: t('fees.amount'), sortable: true, align: 'right', format: (v) => app.formatCurrency(v) },
      { key: 'paidCents', label: t('fees.paid'), sortable: true, align: 'right', format: (v) => app.formatCurrency(v) },
      { key: 'discountCents', label: t('fees.discount'), align: 'right', format: (v) => app.formatCurrency(v) },
      { key: 'balanceCents', label: t('fees.balance'), align: 'right', format: (v) => app.formatCurrency(v) },
      { key: 'status', label: t('common.status'), format: (v) => Badge.render(v) },
    ];

    const actions = {
      view: (row) => this.recordPayment(row),
      edit: (row) => this.viewInvoiceDetails(row),
      render: (row) => {
        const availableBalance = row.availableBalanceCents ?? row.balanceCents;
        const canPay = app.can('fees', 'payment') && availableBalance > 0;
        const canVoid = app.can('fees', 'void');
        return `
          ${canPay ? `<button type="button" class="btn btn-ghost btn-sm action-pay" data-id="${row._id}" aria-label="${t('fees.recordPayment')}">${t('fees.recordPayment')}</button>` : ''}
          ${!canPay && row.balanceCents > 0 && row.pendingPaymentCents > 0 ? `<span class="badge badge-warning">${t('parentPortal.pending')}</span>` : ''}
          ${canVoid && row.paidCents > 0 ? `<button type="button" class="btn btn-ghost btn-sm action-void" data-id="${row._id}" aria-label="${t('fees.voidPayment')}">${t('fees.voidPayment')}</button>` : ''}
        `;
      },
      pay: (row) => this.recordPayment(row),
      void: (row) => this.voidPayment(row),
    };

    if (!this.table) {
      this.table = new Table({
        container,
        columns,
        data: this.invoices,
        keyField: '_id',
        pagination: false,
        onAction: actions,
      });
    } else {
      this.table.setData(this.invoices);
    }
  }

  renderExtraClassFees() {
    const container = document.getElementById('extraClassFeesTable');
    if (!container) return;
    container.innerHTML = this.extraClassFees.length ? `
      <div class="table-wrapper table-responsive">
        <table class="table">
          <thead><tr>
            <th>${t('fees.studentName')}</th>
            <th>${t('extraClasses.title')}</th>
            <th>${t('fees.month')}</th>
            <th>${t('fees.className')}</th>
            <th>${t('fees.amount')}</th>
            <th>${t('fees.paid')}</th>
            <th>${t('fees.balance')}</th>
            <th>${t('common.status')}</th>
          </tr></thead>
          <tbody>${this.extraClassFees.map(fee => `
            <tr>
              <td>${escapeHtml(fee.studentId?.nameKh || fee.studentId?.nameEn || fee.studentId?.code || '—')}</td>
              <td>${escapeHtml(fee.extraClassId?.name || fee.itemNameEn || '—')}</td>
              <td>${escapeHtml(fee.month || '—')}</td>
              <td>${escapeHtml(fee.classId?.name || '—')}</td>
              <td>${app.formatCurrency(Math.round(Number(fee.totalAmountUsd || 0) * 100))}</td>
              <td>${app.formatCurrency(Math.round(Number(fee.paidAmountUsd || 0) * 100))}</td>
              <td>${app.formatCurrency(Math.round(Number(fee.remainingAmountUsd || 0) * 100))}</td>
              <td>${Badge.render(fee.status)}</td>
            </tr>
          `).join('')}</tbody>
        </table>
      </div>
    ` : `<p class="text-muted">${t('extraClasses.noFees')}</p>`;
  }

  bindEvents() {
    // Generate invoices
    document.getElementById('generateInvoicesBtn')?.addEventListener('click', () => this.openGenerateModal());

    // Filter form
    document.getElementById('filterForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const formData = new FormData(e.target);
      this.filters = {
        month: formData.get('month') || this.currentMonth,
        classId: formData.get('classId') || '',
        status: formData.get('status') || '',
      };
      this.loadInvoices();
    });

    // Clear filters
    document.getElementById('clearFilters')?.addEventListener('click', () => {
      this.filters = { month: this.currentMonth, classId: '', status: '' };
      document.getElementById('filterForm').reset();
      this.loadInvoices();
    });

    document.getElementById('pendingPaymentRequests')?.addEventListener('click', event => {
      const button = event.target.closest('[data-confirm-payment-request]');
      if (button) this.confirmPaymentRequest(button.dataset.confirmPaymentRequest);
      const rejectButton = event.target.closest('[data-reject-payment-request]');
      if (rejectButton) this.rejectPaymentRequest(rejectButton.dataset.rejectPaymentRequest);
    });
  }

  async loadPaymentRequests() {
    try {
      this.paymentRequests = await api.getPaymentRequests({ status: 'pending' });
      this.renderPaymentRequests();
    } catch (error) {
      console.error('Failed to load parent payment requests:', error);
      toast.error(t('messages.error'));
    }
  }

  renderPaymentRequests() {
    const container = document.getElementById('pendingPaymentRequests');
    if (!container) return;
    if (!this.paymentRequests.length) {
      container.innerHTML = `<p class="text-muted">${t('fees.noPendingParentPayments')}</p>`;
      return;
    }
    container.innerHTML = `
      <div class="table-wrapper table-responsive">
        <table class="table">
          <thead><tr>
            <th>${t('parentPortal.requestNumber')}</th>
            <th>${t('parentPortal.student')}</th>
            <th>${t('fees.parent')}</th>
            <th>${t('parentPortal.month')}</th>
            <th>${t('parentPortal.amount')}</th>
            <th>${t('parentPortal.method')}</th>
            <th>${t('parentPortal.transactionId')}</th>
            <th>${t('common.actions')}</th>
          </tr></thead>
          <tbody>${this.paymentRequests.map(request => `
            <tr>
              <td>${escapeHtml(request.requestNo)}</td>
              <td>${escapeHtml(request.studentId?.nameKh || request.studentId?.code || '—')}</td>
              <td>${escapeHtml(request.parentId?.name || '—')}</td>
              <td>${escapeHtml(request.invoiceId?.month || request.studentFeeChargeId?.itemNameKm || '—')}</td>
              <td>${app.formatCurrency(request.amountCents)}</td>
              <td>${Badge.renderPaymentMethod(request.method)}</td>
              <td>${escapeHtml(request.transactionReference || request.requestNo || '—')}</td>
              <td>
                <button type="button" class="btn btn-primary btn-sm" data-confirm-payment-request="${escapeHtml(request._id)}">${t('fees.confirmParentPayment')}</button>
                <button type="button" class="btn btn-ghost btn-sm" data-reject-payment-request="${escapeHtml(request._id)}">${t('fees.rejectParentPayment')}</button>
              </td>
            </tr>
          `).join('')}</tbody>
        </table>
      </div>
    `;
  }

  async confirmPaymentRequest(requestId) {
    const confirmed = await confirmDialog(
      t('fees.verifyParentPaymentPrompt'),
      { title: t('fees.confirmParentPayment'), okText: t('common.confirm') }
    );
    if (!confirmed) return;

    try {
      const result = await api.confirmPaymentRequest(requestId);
      toast.success(`${t('fees.parentPaymentConfirmed')}: ${result.payment.receiptNo}`);
      await Promise.all([this.loadInvoices(), this.loadPaymentRequests()]);
      this.openConfirmedPaymentReceipt(result.payment);
    } catch (error) {
      console.error('Failed to confirm parent payment:', error);
      toast.error(error.data?.error || t('messages.error'));
    }
  }

  async rejectPaymentRequest(requestId) {
    const confirmed = await confirmDialog(
      t('fees.rejectParentPaymentPrompt'),
      { title: t('fees.rejectParentPayment'), okText: t('fees.rejectParentPayment'), danger: true }
    );
    if (!confirmed) return;

    try {
      await api.rejectPaymentRequest(requestId);
      toast.success(t('fees.parentPaymentRejected'));
      await this.loadPaymentRequests();
    } catch (error) {
      console.error('Failed to reject parent payment:', error);
      toast.error(error.data?.error || t('messages.error'));
    }
  }

  openConfirmedPaymentReceipt(payment) {
    this.modal.open({
      title: `${t('print.receipt')} ${payment.receiptNo}`,
      content: `
        <article class="receipt-print">
          <h2>${t('print.schoolName')}</h2>
          <h3>${t('print.receipt')}</h3>
          <p><strong>${t('print.receiptNumber')}:</strong> ${escapeHtml(payment.receiptNo)}</p>
          <p><strong>${t('print.student')}:</strong> ${escapeHtml(payment.studentId?.nameKh || payment.studentId?.nameEn || '—')}</p>
          <p><strong>${t('print.month')}:</strong> ${escapeHtml(payment.invoiceId?.month || '—')}</p>
          <p><strong>${t('print.amountPaid')}:</strong> ${app.formatCurrency(payment.amountCents)}</p>
          <p><strong>${t('print.paymentMethod')}:</strong> ${Badge.renderPaymentMethod(payment.method)}</p>
          <p><strong>${t('parentPortal.transactionId')}:</strong> ${escapeHtml(payment.transactionReference || payment.note || '—')}</p>
          <p><strong>${t('print.date')}:</strong> ${escapeHtml(new Date(payment.paidAt).toLocaleString())}</p>
          <p>${t('print.thankYou')}</p>
        </article>
      `,
      footer: `
        <button type="button" class="btn btn-secondary" id="confirmedReceiptClose">${t('common.close')}</button>
        <button type="button" class="btn btn-primary" id="confirmedReceiptPrint">${t('fees.printReceipt')}</button>
      `,
    });
    document.getElementById('confirmedReceiptClose').addEventListener('click', () => this.modal.close());
    document.getElementById('confirmedReceiptPrint').addEventListener('click', printReceipt);
  }

  async openGenerateModal() {
    const classes = Array.isArray(this.classes) ? this.classes : [];

    this.modal.open({
      title: t('fees.generateInvoices'),
      content: `
        <form id="generateForm" novalidate>
          <div class="form-group">
            <label for="genMonth">${t('fees.generateForMonth')} <span class="required">*</span></label>
            <select id="genMonth" name="month" required>
              ${this.getMonthOptions()}
            </select>
          </div>
          <div class="form-group">
            <label for="genClass">${t('fees.selectClass')}</label>
            <select id="genClass" name="classId">
              <option value="">${t('fees.selectAllClasses')}</option>
              ${classes.map(c => `<option value="${c._id}">${c.name}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label for="genDueDate">${t('fees.dueDate')} <span class="required">*</span></label>
            <input type="date" id="genDueDate" name="dueDate" required value="${this.getDefaultDueDate()}">
          </div>
          <div class="form-group">
            <label>${t('fees.applyDiscount')}</label>
            <div class="checkbox-group">
              <label class="checkbox-label">
                <input type="checkbox" id="applyDiscount" name="applyDiscount">
                <span>${t('fees.discountPerStudent')}</span>
              </label>
            </div>
          </div>
          <div id="discountFields" class="discount-fields" hidden>
            <p class="help-text">${t('fees.discountPerStudent')} - Enter discount per student (optional)</p>
            <div id="discountList" class="discount-list"></div>
          </div>
          <div id="formError" class="error-message"></div>
        </form>
      `,
      footer: `
        <button type="button" class="btn btn-secondary" id="modalCancel">${t('common.cancel')}</button>
        <button type="button" class="btn btn-primary" id="modalGenerate">${t('fees.generateInvoices')}</button>
      `,
    });

    // Load discount fields if checkbox checked
    document.getElementById('applyDiscount')?.addEventListener('change', async (e) => {
      const discountFields = document.getElementById('discountFields');
      const discountList = document.getElementById('discountList');
      if (e.target.checked) {
        discountFields.hidden = false;
        const classId = document.getElementById('genClass').value;
        await this.loadDiscountFields(classId, discountList);
      } else {
        discountFields.hidden = true;
      }
    });

    // Reload discounts when class changes
    document.getElementById('genClass')?.addEventListener('change', async (e) => {
      if (document.getElementById('applyDiscount').checked) {
        const discountList = document.getElementById('discountList');
        await this.loadDiscountFields(e.target.value, discountList);
      }
    });

    document.getElementById('modalCancel').addEventListener('click', () => this.modal.close());
    document.getElementById('modalGenerate').addEventListener('click', () => this.generateInvoices());
    document.getElementById('generateForm').addEventListener('submit', (e) => {
      e.preventDefault();
      this.generateInvoices();
    });
  }

  getDefaultDueDate() {
    const now = new Date();
    const due = new Date(now.getFullYear(), now.getMonth() + 1, 15);
    return due.toISOString().split('T')[0];
  }

  async loadDiscountFields(classId, container) {
    try {
      let students;
      if (classId) {
        students = await api.getStudents({ classId, status: 'active', limit: 100 });
      } else {
        students = await api.getStudents({ status: 'active', limit: 200 });
      }

      const studentList = Array.isArray(students?.students) ? students.students : [];
      container.innerHTML = studentList.map(s => `
        <div class="discount-row">
          <label for="discount_${s._id}">
            ${s.code} - ${s.nameKh}
            <input type="number" id="discount_${s._id}" name="discount_${s._id}" min="0" max="4000" step="100" placeholder="0" data-student-id="${s._id}">
            <span>${t('common.currencyName')}</span>
          </label>
        </div>
      `).join('');
    } catch (error) {
      console.error('Failed to load students for discounts:', error);
    }
  }

  async generateInvoices() {
    const form = document.getElementById('generateForm');
    const errorDiv = document.getElementById('formError');
    const generateBtn = document.getElementById('modalGenerate');

    const formData = new FormData(form);
    const month = formData.get('month');
    const classId = formData.get('classId') || null;
    const dueDate = formData.get('dueDate');
    const applyDiscount = formData.get('applyDiscount') === 'on';

    if (!month || !dueDate) {
      errorDiv.textContent = t('validation.required');
      return;
    }

    // Build discount map
    const discountMap = {};
    if (applyDiscount) {
      document.querySelectorAll('#discountList input[name^="discount_"]').forEach(input => {
        const studentId = input.dataset.studentId;
        const value = parseInt(input.value) || 0;
        if (value > 0) discountMap[studentId] = value * 100; // Convert to cents
      });
    }

    generateBtn.classList.add('loading');
    errorDiv.textContent = '';

    try {
      const result = await api.generateInvoices({ month, classId, dueDate, discountMap });
      toast.success(`${t('fees.generated')} ${t('common.created')} ${result.created}, ${t('fees.alreadyExists')} ${result.skipped}`);
      this.modal.close();
      this.loadInvoices();
    } catch (error) {
      errorDiv.textContent = error.data?.error || t('messages.error');
    } finally {
      generateBtn.classList.remove('loading');
    }
  }

  async recordPayment(invoice) {
    const availableBalanceCents = invoice.availableBalanceCents ?? invoice.balanceCents;
    this.modal.open({
      title: `${t('fees.recordPayment')} - ${invoice.number}`,
      content: `
        <form id="paymentForm" novalidate>
          <div class="form-group">
            <label>${t('fees.studentName')}</label>
            <p class="form-static">${invoice.studentId?.nameKh || '—'}</p>
          </div>
          <div class="form-group">
            <label>${t('fees.balance')}</label>
            <p class="form-static text-danger font-semibold">${app.formatCurrency(invoice.balanceCents)}</p>
            ${invoice.pendingPaymentCents ? `
              <p class="help-text">${t('parentPortal.payPending')}: ${app.formatCurrency(invoice.pendingPaymentCents)}</p>
            ` : ''}
          </div>
          <div class="form-group">
            <label for="payAmount">${t('fees.paymentAmount')} <span class="required">*</span></label>
            <input type="number" id="payAmount" name="amountCents" required min="1" max="${availableBalanceCents}" step="100" value="${availableBalanceCents}">
            <span class="help-text">${t('common.currencyName')}</span>
          </div>
          <div class="form-group">
            <label for="payMethod">${t('fees.paymentMethod')} <span class="required">*</span></label>
            <select id="payMethod" name="method" required>
              <option value="cash">${t('fees.cash')}</option>
              <option value="bank">${t('fees.bank')}</option>
              <option value="qr">${t('fees.qr')}</option>
            </select>
          </div>
          <div class="form-group">
            <label for="payDate">${t('common.date')} <span class="required">*</span></label>
            <input type="date" id="payDate" name="paidAt" required value="${app.getCurrentDate()}">
          </div>
          <div class="form-group">
            <label for="payNote">${t('fees.paymentNote')}</label>
            <textarea id="payNote" name="note" rows="2" maxlength="200"></textarea>
          </div>
          <div id="formError" class="error-message"></div>
        </form>
      `,
      footer: `
        <button type="button" class="btn btn-secondary" id="modalCancel">${t('common.cancel')}</button>
        <button type="button" class="btn btn-primary" id="modalPay">${t('fees.recordPayment')}</button>
      `,
    });

    setTimeout(() => document.getElementById('payAmount')?.focus(), 100);

    document.getElementById('modalCancel').addEventListener('click', () => this.modal.close());
    document.getElementById('modalPay').addEventListener('click', () => this.savePayment(invoice._id));
    document.getElementById('paymentForm').addEventListener('submit', (e) => {
      e.preventDefault();
      this.savePayment(invoice._id);
    });
  }

  async savePayment(invoiceId) {
    const form = document.getElementById('paymentForm');
    const errorDiv = document.getElementById('formError');
    const payBtn = document.getElementById('modalPay');

    const formData = new FormData(form);
    const data = {
      amountCents: parseInt(formData.get('amountCents')),
      method: formData.get('method'),
      paidAt: new Date(formData.get('paidAt')),
      note: formData.get('note') || '',
    };

    if (!data.amountCents || data.amountCents <= 0) {
      errorDiv.textContent = t('validation.positiveNumber');
      return;
    }

    payBtn.classList.add('loading');
    errorDiv.textContent = '';

    try {
      await api.recordPayment(invoiceId, data);
      toast.success(t('fees.paymentSuccess'));
      this.modal.close();
      this.loadInvoices();
    } catch (error) {
      errorDiv.textContent = error.data?.error || t('messages.error');
    } finally {
      payBtn.classList.remove('loading');
    }
  }

  async voidPayment(invoice) {
    // Find the payment for this invoice
    try {
      // We need to find the payment to void
      const payments = await api.getInvoices({ studentId: invoice.studentId?._id });
      const payment = payments.invoices?.find(p => p.paidCents > 0);

      const confirmed = await confirmDialog(
        t('fees.confirmVoid'),
        { title: t('fees.voidPayment'), danger: true }
      );

      if (!confirmed) return;

      // Note: Would need payment ID to void - simplified for now
      toast.error(t('messages.error'));
    } catch (error) {
      toast.error(t('messages.error'));
    }
  }

  viewInvoiceDetails(invoice) {
    // Could open a detailed modal
    console.log('View invoice:', invoice);
  }

  destroy() {
    this.modal?.close();
    this.table = null;
  }
}

function escapeHtml(value) {
  const element = document.createElement('div');
  element.textContent = value == null ? '' : String(value);
  return element.innerHTML;
}

function printReceipt() {
  document.body.classList.add('printing-receipt');
  window.print();
  document.body.classList.remove('printing-receipt');
}