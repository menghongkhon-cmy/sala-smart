import { app, t } from '../app.js';
import { api } from '../api.js';
import { toast } from '../components/toast.js';
import { Modal } from '../components/modal.js';

const PAYMENT_EXPENSE_CATEGORIES = [
  'salary', 'rent', 'utilities', 'supplies',
  'maintenance', 'marketing', 'tax', 'other',
];

export default class SalaryPage {
  constructor() {
    this.staff = [];
    this.payments = [];
    this.summary = null;
    this.selectedMonth = app.getCurrentMonth();
    this.historyAllMonths = false;
    this.modal = null;
    this.container = null;
    this.selectedRecipients = new Map();
  }

  async render(container) {
    this.container = container;
    this.modal = new Modal();
    this.selectedMonth = app.getCurrentMonth();
    container.innerHTML = `<section class="page"><p>${t('common.loading')}</p></section>`;
    try {
      const canPay = ['owner', 'admin'].includes(app.user?.role);
      const canViewPayroll = ['owner', 'admin', 'accountant'].includes(app.user?.role);
      const [payments, staff, summary] = await Promise.all([
        api.getSalaryPayments(),
        canPay ? api.getSalaryStaff() : Promise.resolve([]),
        canViewPayroll ? api.getSalarySummary(this.selectedMonth) : Promise.resolve(null),
      ]);
      this.payments = payments;
      this.staff = staff;
      this.summary = summary;
      this.selectedRecipients.clear();
      container.innerHTML = this.getHTML();
      this.bindEvents();
    } catch (error) {
      console.error('Failed to load salary page:', error);
      toast.error(error.data?.error || t('messages.error'));
      container.innerHTML = `<section class="page"><p class="text-muted">${escapeHtml(error.data?.error || t('messages.error'))}</p></section>`;
    }
  }

  getHTML() {
    const canPay = ['owner', 'admin'].includes(app.user?.role);
    const canViewPayroll = ['owner', 'admin', 'accountant'].includes(app.user?.role);
    const teachers = this.staff.filter(person => person.role === 'teacher');
    return `
      <section class="page salary-page">
        <header class="page-header"><h1>${t(canPay ? 'salary.title' : canViewPayroll ? 'salary.payoutHistory' : 'salary.mySalary')}</h1></header>
        ${canViewPayroll ? this.renderSummarySection() : ''}
        ${canPay ? `
          <section class="card">
            <div class="card-header"><h2 class="card-title">${t('salary.payStaffSalary')}</h2></div>
            <div class="card-body">
              <form id="salaryPaymentForm" class="salary-payment-form" novalidate>
                <div class="form-row salary-payment-row salary-payment-row-one">
                  <div class="form-group">
                    <label for="salaryCategory">
                      <span class="salary-form-label-text">${t('salary.formCategory')}</span><span class="required">*</span>
                    </label>
                    <select id="salaryCategory" name="category" required>
                      ${PAYMENT_EXPENSE_CATEGORIES.map(category => `
                        <option value="${category}">${t(`salary.expenseCategories.${category}`)}</option>
                      `).join('')}
                    </select>
                  </div>
                  <div class="form-group" id="salaryRecipientField">
                    <label for="salaryRecipientSummary" id="salaryRecipientLabel">
                      <span class="salary-form-label-text" id="salaryRecipientLabelText">${t('salary.selectStaffShort')}</span><span class="required">*</span>
                    </label>
                    <button type="button" class="salary-recipient-summary" id="salaryRecipientSummary" aria-controls="salaryRecipientPanel">
                      <span id="salaryRecipientSummaryText">${t('salary.selectedRecipientCount', { count: 0 })}</span>
                      <span aria-hidden="true">⌄</span>
                    </button>
                    <input type="text" id="salaryExpenseRecipient" name="recipientDescription" maxlength="150" placeholder="${t('salary.expenseRecipientPlaceholder')}" hidden>
                  </div>
                  <div class="form-group" id="salaryMonthField">
                    <label for="salaryMonth">
                      <span class="salary-form-label-text">${t('salary.paymentMonthShort')}</span><span class="required">*</span>
                    </label>
                    <input type="month" id="salaryMonth" name="month" value="${app.getCurrentMonth()}" required>
                  </div>
                  <div class="form-group" id="salaryExpenseDateField" hidden>
                    <label for="salaryExpenseDate">
                      <span class="salary-form-label-text">${t('salary.expenseDate')}</span><span class="required">*</span>
                    </label>
                    <input type="date" id="salaryExpenseDate" name="date" value="${this.getTodayDate()}">
                  </div>
                </div>
                <section class="salary-recipient-panel" id="salaryRecipientPanel" aria-label="${t('salary.recipientPicker')}">
                  <div class="salary-recipient-toolbar">
                    <div class="salary-recipient-quick-actions">
                      <button type="button" class="salary-recipient-action" data-select-recipients="teachers">${t('salary.selectAllTeachers', { count: teachers.length })}</button>
                      <button type="button" class="salary-recipient-action" data-select-recipients="staff">${t('salary.selectAllStaff')}</button>
                      <button type="button" class="salary-recipient-action" data-select-recipients="all">${t('salary.selectAll')}</button>
                      <button type="button" class="salary-recipient-action salary-recipient-action-muted" data-select-recipients="clear">${t('salary.clearSelection')}</button>
                    </div>
                    <input type="search" id="salaryRecipientSearch" class="salary-recipient-search" placeholder="${t('salary.searchRecipients')}" aria-label="${t('salary.searchRecipients')}">
                  </div>
                  <div class="salary-recipient-list" id="salaryRecipientList" role="group" aria-label="${t('salary.recipientPicker')}">
                    ${this.renderRecipientChoices()}
                  </div>
                  <div class="salary-selected-section">
                    <div class="salary-selected-heading">
                      <strong>${t('salary.selectedRecipients')}</strong>
                      <span id="salarySelectedCount">${t('salary.selectedRecipientCount', { count: 0 })}</span>
                    </div>
                    <div class="salary-selected-recipients" id="salarySelectedRecipients">
                      <p class="salary-selected-empty">${t('salary.noRecipientsSelected')}</p>
                    </div>
                  </div>
                </section>
                <div class="form-row salary-payment-row salary-payment-row-two">
                  <div class="form-group salary-payment-amount">
                    <label for="salaryAmount">
                      <span class="salary-form-label-text">${t('salary.amountUsd')}</span><span class="required">*</span>
                    </label>
                    <div class="salary-amount-control">
                      <span aria-hidden="true">$</span>
                      <input type="number" id="salaryAmount" name="amount" min="0.01" step="0.01" placeholder="0.00" required>
                    </div>
                    <div class="salary-amount-presets" aria-label="${t('salary.amountPresets')}">
                      ${[150, 250, 350, 500].map(amount => `
                        <button type="button" class="salary-amount-preset" data-salary-amount="${amount}" aria-label="${t('salary.fillAmount', { amount })}">$${amount}</button>
                      `).join('')}
                    </div>
                  </div>
                  <div class="form-group" id="salaryMethodField">
                    <label for="salaryMethod">
                      <span class="salary-form-label-text">${t('salary.method')}</span><span class="required">*</span>
                    </label>
                    <select id="salaryMethod" name="method" required>
                      <option value="bank">${t('salary.bank')}</option>
                      <option value="cash">${t('salary.cash')}</option>
                      <option value="qr">${t('salary.khqr')}</option>
                      <option value="acleda">${t('salary.acledaMobile')}</option>
                    </select>
                  </div>
                  <div class="form-group" id="salaryBankField">
                    <span class="salary-form-group-label" id="salaryBankCardLabel">${t('salary.bankCard')}</span>
                    <div class="salary-bank-card is-empty" id="salaryBankCard" role="group" aria-labelledby="salaryBankCardLabel" aria-live="polite">
                      <span class="salary-bank-card-empty">${t('salary.bankCardEmpty')}</span>
                    </div>
                  </div>
                </div>
                <div class="form-row salary-payment-row salary-payment-row-three">
                  <div class="form-group">
                    <label for="salaryNote">
                      <span class="salary-form-label-text">${t('salary.noteShort')}</span>
                    </label>
                    <input type="text" id="salaryNote" name="note" maxlength="300">
                  </div>
                  <div class="salary-payment-actions">
                    <button type="submit" class="btn btn-primary" id="salarySubmit">${t('salary.payAndRecord')}</button>
                    <button type="button" class="btn btn-secondary" id="salaryReset">${t('salary.clearForm')}</button>
                  </div>
                </div>
                <div id="salaryFormError" class="error-message" role="alert"></div>
              </form>
            </div>
          </section>
        ` : ''}
        <section class="card">
          <div class="card-header"><h2 class="card-title">${t('salary.payoutHistory')}</h2></div>
          <div class="card-body salary-history-content" id="salaryHistory">${this.renderHistory()}</div>
        </section>
      </section>
    `;
  }

  renderRecipientChoices(searchValue = '') {
    const query = searchValue.trim().toLocaleLowerCase();
    const matches = this.staff.filter(person => {
      const searchableText = `${person.name || ''} ${person.role || ''} ${person.bankName || ''}`.toLocaleLowerCase();
      return searchableText.includes(query);
    });
    if (!matches.length) return `<p class="salary-recipient-empty">${t('salary.noMatchingStaff')}</p>`;

    return matches.map(person => {
      const recipientId = String(person._id);
      const role = person.role === 'teacher' ? 'teacher' : 'staff';
      const bank = this.getBankBadge(person);
      return `
        <label class="salary-recipient-option ${this.selectedRecipients.has(recipientId) ? 'is-selected' : ''}">
          <input type="checkbox" data-salary-recipient="${escapeHtml(recipientId)}" ${this.selectedRecipients.has(recipientId) ? 'checked' : ''}>
          <span class="salary-recipient-option-copy">
            <strong title="${escapeHtml(person.name || '')}">${escapeHtml(person.name || '—')}</strong>
            <span class="salary-role-badge salary-role-${role}">${t(role === 'teacher' ? 'salary.teacherRole' : 'salary.staffRole')}</span>
          </span>
          <span class="salary-recipient-bank ${bank.className}">${escapeHtml(bank.label)}</span>
        </label>
      `;
    }).join('');
  }

  renderSelectedRecipients() {
    const selectedPeople = this.staff.filter(person => this.selectedRecipients.has(String(person._id)));
    if (!selectedPeople.length) return `<p class="salary-selected-empty">${t('salary.noRecipientsSelected')}</p>`;

    return selectedPeople.map(person => {
      const recipientId = String(person._id);
      const role = person.role === 'teacher' ? 'teacher' : 'staff';
      const amountCents = this.selectedRecipients.get(recipientId);
      const amountValue = Number.isSafeInteger(amountCents) && amountCents > 0
        ? (amountCents / 100).toFixed(2)
        : '';
      return `
        <div class="salary-selected-recipient">
          <div class="salary-selected-recipient-person">
            <strong title="${escapeHtml(person.name || '')}">${escapeHtml(person.name || '—')}</strong>
            <span class="salary-role-badge salary-role-${role}">${t(role === 'teacher' ? 'salary.teacherRole' : 'salary.staffRole')}</span>
          </div>
          <label class="salary-individual-amount">
            <span>${t('salary.recipientAmount')}</span>
            <span class="salary-individual-amount-control">
              <span aria-hidden="true">$</span>
              <input type="number" min="0.01" step="0.01" placeholder="0.00" value="${amountValue}" data-recipient-amount="${escapeHtml(recipientId)}" aria-label="${escapeHtml(t('salary.amountForRecipient', { name: person.name || '' }))}">
            </span>
          </label>
        </div>
      `;
    }).join('');
  }

  getTodayDate() {
    const today = new Date();
    return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  }

  getBankBadge(person) {
    const bankName = String(person?.bankName || '').replace(/\s+Bank$/i, '').trim();
    const normalizedBankName = bankName.toLowerCase();
    return {
      label: normalizedBankName.includes('aba')
        ? 'ABA'
        : normalizedBankName.includes('acleda')
          ? 'ACLEDA'
          : bankName || '—',
      className: normalizedBankName.includes('aba')
        ? 'salary-recipient-bank-aba'
        : normalizedBankName.includes('acleda')
          ? 'salary-recipient-bank-acleda'
          : 'salary-recipient-bank-other',
    };
  }

  getInitialAmountCents(person) {
    const baseAmount = this.parseAmountCents(document.getElementById('salaryAmount')?.value);
    if (baseAmount) return baseAmount;
    return Number.isSafeInteger(person.baseMonthlySalaryCents) && person.baseMonthlySalaryCents > 0
      ? person.baseMonthlySalaryCents
      : 35000;
  }

  parseAmountCents(value) {
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount <= 0) return null;
    const amountCents = Math.round(amount * 100);
    if (!Number.isSafeInteger(amountCents) || Math.abs(amount * 100 - amountCents) > 1e-7) return null;
    return amountCents;
  }

  formatBulkTotal(amountCents) {
    return `$${(amountCents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  updateRecipientChoices() {
    const search = document.getElementById('salaryRecipientSearch');
    const list = document.getElementById('salaryRecipientList');
    if (list) list.innerHTML = this.renderRecipientChoices(search?.value || '');
  }

  updateSelectedRecipients() {
    const recipients = document.getElementById('salarySelectedRecipients');
    if (recipients) recipients.innerHTML = this.renderSelectedRecipients();
    const count = document.getElementById('salarySelectedCount');
    if (count) count.textContent = t('salary.selectedRecipientCount', { count: this.selectedRecipients.size });
    this.updateBulkSummary();
    this.updateBankCard();
  }

  updateBulkSummary() {
    const count = this.selectedRecipients.size;
    const selectedText = t('salary.selectedRecipientCount', { count });
    const selectedSummary = document.getElementById('salaryRecipientSummaryText');
    const selectedCount = document.getElementById('salarySelectedCount');
    if (selectedSummary) selectedSummary.textContent = selectedText;
    if (selectedCount) selectedCount.textContent = selectedText;

    const totalCents = [...this.selectedRecipients.values()].reduce(
      (total, amountCents) => Number.isSafeInteger(amountCents) && amountCents > 0 ? total + amountCents : total,
      0
    );
    const hasInvalidAmount = [...this.selectedRecipients.values()].some(
      amountCents => !Number.isSafeInteger(amountCents) || amountCents <= 0
    );
    const isSalary = document.getElementById('salaryCategory')?.value === 'salary';
    const submit = document.getElementById('salarySubmit');
    if (submit && isSalary) {
      submit.textContent = count
        ? t('salary.bulkPayButton', {
          count,
          total: hasInvalidAmount ? '—' : this.formatBulkTotal(totalCents),
        })
        : t('salary.payAndRecord');
    }
  }

  updateBankCard() {
    const bankCard = document.getElementById('salaryBankCard');
    if (!bankCard) return;
    const selectedPeople = this.staff.filter(person => this.selectedRecipients.has(String(person._id)));
    if (!selectedPeople.length) {
      bankCard.classList.add('is-empty');
      bankCard.innerHTML = `<span class="salary-bank-card-empty">${t('salary.bankCardEmpty')}</span>`;
      return;
    }

    bankCard.classList.remove('is-empty');
    if (selectedPeople.length > 1) {
      const bankCounts = selectedPeople.reduce((counts, person) => {
        const bank = this.getBankBadge(person).label;
        if (bank === 'ABA' || bank === 'ACLEDA') counts[bank] += 1;
        return counts;
      }, { ABA: 0, ACLEDA: 0 });
      bankCard.innerHTML = `
        <span class="salary-bank-card-count">${t('salary.selectedRecipientCount', { count: selectedPeople.length })}</span>
        ${bankCounts.ABA ? `<span class="salary-bank-badge salary-bank-badge-aba">ABA · ${bankCounts.ABA}</span>` : ''}
        ${bankCounts.ACLEDA ? `<span class="salary-bank-badge salary-bank-badge-acleda">ACLEDA · ${bankCounts.ACLEDA}</span>` : ''}
      `;
      return;
    }

    const person = selectedPeople[0];
    const bank = this.getBankBadge(person);
    const accountNumber = String(person.bankAccountNumber || '');
    bankCard.innerHTML = `
      <span class="salary-bank-badge ${bank.className.replace('salary-recipient-bank-', 'salary-bank-badge-')}">${escapeHtml(bank.label)}</span>
      <span class="salary-bank-card-account" title="${escapeHtml(accountNumber)}">${escapeHtml(accountNumber || '—')}</span>
      ${accountNumber ? `
        <button type="button" class="salary-bank-copy" data-copy-bank-account="${escapeHtml(accountNumber)}" aria-label="${t('parentPortal.copy')}" title="${t('parentPortal.copy')}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
            <rect x="8" y="8" width="12" height="12" rx="2"></rect>
            <path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"></path>
          </svg>
        </button>
      ` : ''}
    `;
  }

  async copySalaryBankAccount(accountNumber) {
    try {
      await navigator.clipboard.writeText(accountNumber);
      toast.success(t('parentPortal.copied'));
    } catch (error) {
      console.error('Failed to copy salary bank account:', error);
      toast.error(t('messages.error'));
    }
  }

  renderSummarySection() {
    if (!this.summary) return '';
    const summary = this.summary;
    return `
      <section class="salary-summary" id="salarySummary">
        <div class="salary-summary-toolbar">
          <label for="salarySummaryMonth">${t('salary.reportMonth')}</label>
          <input type="month" id="salarySummaryMonth" value="${escapeHtml(this.selectedMonth)}">
          <button type="button" class="btn btn-secondary btn-sm salary-export-pdf" id="salaryExportPdf">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
              <path d="M7 3h7l5 5v13H7z"></path>
              <path d="M14 3v6h6M9 15h8M9 18h5"></path>
            </svg>
            <span>${t('salary.exportPdf')}</span>
          </button>
        </div>
        <div class="salary-summary-grid">
          <article class="salary-summary-card">
            <span class="salary-summary-label">${t('salary.monthlyPayroll')}</span>
            <strong>${app.formatCurrency(summary.monthlyPayrollTotal)}</strong>
            <small>${t('salary.teacherPayroll')}: ${app.formatCurrency(summary.teacherTotal)} · ${t('salary.staffPayroll')}: ${app.formatCurrency(summary.staffTotal)}</small>
          </article>
          <article class="salary-summary-card">
            <span class="salary-summary-label">${t('salary.monthlyOtherExpenses')}</span>
            <strong>${app.formatCurrency(summary.monthlyOtherExpensesTotal)}</strong>
            <small>${escapeHtml(this.selectedMonth)}</small>
          </article>
          <article class="salary-summary-card salary-summary-card-highlight">
            <span class="salary-summary-label">${t('salary.monthlyGrandTotal')}</span>
            <strong>${app.formatCurrency(summary.monthlyGrandTotal)}</strong>
            <small>${t('salary.oneMonth')}</small>
          </article>
          <article class="salary-summary-card salary-summary-card-year">
            <span class="salary-summary-label">${t('salary.yearlyGrandTotal')} · ${escapeHtml(summary.year)}</span>
            <strong>${app.formatCurrency(summary.yearlyGrandTotal)}</strong>
            <small>${t('salary.oneYear')}</small>
          </article>
        </div>
        <details class="salary-year-breakdown">
          <summary>${t('salary.yearBreakdown')}</summary>
          <div class="table-wrapper">
            <table class="table salary-breakdown-table">
              <thead><tr>
                <th>${t('salary.month')}</th>
                <th>${t('salary.payroll')}</th>
                <th>${t('salary.otherExpenses')}</th>
                <th>${t('salary.totalSpending')}</th>
              </tr></thead>
              <tbody>${summary.monthlyBreakdown.map(row => `
                <tr>
                  <td>${t(`salary.monthNames.${row.month}`)}</td>
                  <td>${app.formatCurrency(row.payroll)}</td>
                  <td>${app.formatCurrency(row.otherExpenses)}</td>
                  <td><strong>${app.formatCurrency(row.total)}</strong></td>
                </tr>
              `).join('')}</tbody>
              <tfoot><tr>
                <th>${t('salary.yearlyTotal')}</th>
                <th>${app.formatCurrency(summary.yearlyPayrollTotal)}</th>
                <th>${app.formatCurrency(summary.yearlyOtherExpensesTotal)}</th>
                <th>${app.formatCurrency(summary.yearlyGrandTotal)}</th>
              </tr></tfoot>
            </table>
          </div>
        </details>
      </section>
    `;
  }

  renderHistory() {
    const visiblePayments = this.historyAllMonths
      ? this.payments
      : this.payments.filter(payment => payment.month === this.selectedMonth);
    return `
      <div class="salary-history-toolbar">
        <label for="salaryHistoryMonthFilter">${t('salary.historyMonth')}</label>
        <select id="salaryHistoryMonthFilter">
          <option value="selected" ${this.historyAllMonths ? '' : 'selected'}>${escapeHtml(this.selectedMonth)}</option>
          <option value="all" ${this.historyAllMonths ? 'selected' : ''}>${t('salary.allMonths')}</option>
        </select>
      </div>
      ${visiblePayments.length ? `
      <div class="table-wrapper table-responsive salary-history-desktop">
        <table class="table salary-history-table">
          <thead><tr>
            <th>លេខបង្កាន់ដៃ &amp; កាលបរិច្ឆេទ (Receipt &amp; Date)</th>
            <th>${t('salary.teacher')}</th>
            <th>ខែបើកប្រាក់ (Month)</th>
            <th>គណនីធនាគារ (Bank Account)</th>
            <th>ចំនួនទឹកប្រាក់ &amp; វិធីបង់ (Amount &amp; Method)</th>
            <th>ស្ថានភាព &amp; បើកដោយ (Status &amp; Paid By)</th>
            <th>${t('common.actions')}</th>
          </tr></thead>
          <tbody>${visiblePayments.map(payment => `
            <tr>
              ${this.renderReceiptCell(payment)}
              ${this.renderTeacherCell(payment)}
              <td class="salary-history-nowrap"><span class="salary-month-pill">${escapeHtml(payment.month || '—')}</span></td>
              ${this.renderBankCell(payment)}
              <td class="salary-history-amount">
                <strong>${app.formatCurrency(payment.amountCents)}</strong>
                <span class="salary-history-subline">${this.renderMethod(payment.method)}</span>
              </td>
              <td>
                <span class="salary-status-pill">✓ ${escapeHtml(t('salary.statusPaid'))}</span>
                <span class="salary-history-subline">ដោយ ${escapeHtml(payment.paidBy?.name || '—')}</span>
              </td>
              <td class="salary-history-nowrap">
                <button type="button" class="btn btn-secondary btn-sm salary-print-button" data-print-salary="${escapeHtml(payment._id)}">
                  <span aria-hidden="true">🖨️</span> ${escapeHtml(t('salary.printReceipt'))}
                </button>
              </td>
            </tr>
          `).join('')}</tbody>
        </table>
      </div>
      <div class="salary-history-cards">
        ${visiblePayments.map(payment => this.renderHistoryCard(payment)).join('')}
      </div>
      ` : `<p class="text-muted salary-history-empty">${t(this.payments.length ? 'salary.noPaymentsForMonth' : 'salary.noSalaryPayments')}</p>`}
    `;
  }

  renderHistoryCard(payment) {
    const paidAt = new Date(payment.paidAt);
    const dateLabel = Number.isNaN(paidAt.getTime())
      ? '—'
      : new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(paidAt);
    const bankName = payment.bankName || payment.teacherId?.bankName || '';
    const accountNumber = payment.bankAccountNumber || payment.teacherId?.bankAccountNumber || '';
    const bankLabel = bankName.toLocaleLowerCase().includes('aba')
      ? 'ABA'
      : bankName.toLocaleLowerCase().includes('acleda')
        ? 'ACLEDA'
        : bankName;

    return `
      <article class="salary-payment-card">
        <header class="salary-payment-card-header">
          <div>
            <strong class="salary-receipt-code">${escapeHtml(payment.receiptNo || '—')}</strong>
            <span class="salary-history-subline">${escapeHtml(dateLabel)}</span>
          </div>
          <span class="salary-status-pill">✓ ${escapeHtml(t('salary.statusPaid'))}</span>
        </header>
        <div class="salary-payment-card-teacher">
          ${this.renderTeacherIdentity(payment)}
        </div>
        <div class="salary-payment-card-details">
          <div class="salary-payment-card-detail">
            <span class="salary-card-label">ខែបើកប្រាក់ (Month)</span>
            <span><span class="salary-month-pill">${escapeHtml(payment.month || '—')}</span></span>
          </div>
          <div class="salary-payment-card-detail">
            <span class="salary-card-label">គណនីធនាគារ (Bank Account)</span>
            <span class="salary-bank-cell">
              ${bankLabel ? `<span class="salary-bank-chip ${bankName.toLocaleLowerCase().includes('aba') ? 'salary-bank-chip-aba' : bankName.toLocaleLowerCase().includes('acleda') ? 'salary-bank-chip-acleda' : 'salary-bank-chip-other'}">${escapeHtml(bankLabel)}</span>` : ''}
              <span class="salary-bank-account">${escapeHtml(accountNumber || '—')}</span>
            </span>
          </div>
          <div class="salary-payment-card-detail salary-payment-card-total">
            <span class="salary-card-label">ចំនួនទឹកប្រាក់ &amp; វិធីបង់ (Amount &amp; Method)</span>
            <strong>${app.formatCurrency(payment.amountCents)}</strong>
            <span class="salary-history-subline">${this.renderMethod(payment.method)}</span>
          </div>
        </div>
        <footer class="salary-payment-card-footer">
          <span class="salary-history-subline">បើកដោយ ${escapeHtml(payment.paidBy?.name || '—')}</span>
          <button type="button" class="btn btn-secondary btn-sm salary-print-button" data-print-salary="${escapeHtml(payment._id)}">
            <span aria-hidden="true">🖨️</span> ${escapeHtml(t('salary.printReceipt'))}
          </button>
        </footer>
      </article>
    `;
  }

  renderReceiptCell(payment) {
    const paidAt = new Date(payment.paidAt);
    const dateLabel = Number.isNaN(paidAt.getTime())
      ? '—'
      : new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(paidAt);
    return `
      <td class="salary-history-nowrap">
        <strong class="salary-receipt-code">${escapeHtml(payment.receiptNo || '—')}</strong>
        <span class="salary-history-subline">${escapeHtml(dateLabel)}</span>
      </td>
    `;
  }

  renderTeacherCell(payment) {
    return `<td>${this.renderTeacherIdentity(payment)}</td>`;
  }

  renderTeacherIdentity(payment) {
    const teacherName = payment.teacherId?.name || app.user?.name || '—';
    const nameWithoutEnglish = teacherName.split('(')[0].trim();
    const initial = Array.from(nameWithoutEnglish)[0] || '?';
    const recipientType = payment.recipientType || (payment.teacherId?.role === 'teacher' ? 'teacher' : 'staff');
    const roleClass = recipientType === 'teacher' ? 'teacher' : 'staff';
    return `
      <div class="salary-teacher-cell">
        <span class="salary-teacher-avatar" aria-hidden="true">${escapeHtml(initial)}</span>
        <strong class="salary-teacher-name" title="${escapeHtml(teacherName)}">${escapeHtml(teacherName)}</strong>
        <span class="salary-role-badge salary-role-${roleClass}">${t(roleClass === 'teacher' ? 'salary.teacherRole' : 'salary.staffRole')}</span>
      </div>
    `;
  }

  renderBankCell(payment) {
    const bankName = payment.bankName || payment.teacherId?.bankName || '';
    const accountNumber = payment.bankAccountNumber || payment.teacherId?.bankAccountNumber || '';
    if (!bankName && !accountNumber) {
      return '<td><span class="salary-bank-missing">—</span></td>';
    }

    const normalizedBankName = bankName.toLocaleLowerCase();
    const bankClass = normalizedBankName.includes('aba')
      ? 'salary-bank-chip-aba'
      : normalizedBankName.includes('acleda')
        ? 'salary-bank-chip-acleda'
        : 'salary-bank-chip-other';
    const bankLabel = normalizedBankName.includes('aba')
      ? 'ABA'
      : normalizedBankName.includes('acleda')
        ? 'ACLEDA'
        : bankName || 'Bank';

    return `
      <td class="salary-history-nowrap">
        <div class="salary-bank-cell">
          ${bankName ? `<span class="salary-bank-chip ${bankClass}">${escapeHtml(bankLabel)}</span>` : ''}
          ${accountNumber ? `<span class="salary-bank-account">${escapeHtml(accountNumber)}</span>` : ''}
        </div>
      </td>
    `;
  }

  renderMethod(method) {
    const methodLabel = this.paymentMethodLabel(method);
    const icon = method === 'bank' ? '🏦' : method === 'qr' ? '▦' : method === 'acleda' ? '📱' : '💵';
    return `<span aria-hidden="true">${icon}</span> ${escapeHtml(methodLabel)}`;
  }

  paymentMethodLabel(method) {
    const methodKeys = {
      bank: 'bank',
      cash: 'cash',
      qr: 'khqr',
      acleda: 'acledaMobile',
    };
    const methodKey = methodKeys[method];
    return methodKey ? t(`salary.${methodKey}`) : '—';
  }

  bindEvents() {
    document.getElementById('salaryCategory')?.addEventListener('change', () => {
      this.updateCategoryForm();
      const error = document.getElementById('salaryFormError');
      if (error) error.textContent = '';
    });
    document.getElementById('salaryRecipientSummary')?.addEventListener('click', () => {
      document.getElementById('salaryRecipientPanel')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      document.getElementById('salaryRecipientSearch')?.focus();
    });
    document.querySelectorAll('[data-select-recipients]').forEach(button => {
      button.addEventListener('click', () => this.selectRecipients(button.dataset.selectRecipients));
    });
    document.getElementById('salaryRecipientSearch')?.addEventListener('input', () => {
      this.updateRecipientChoices();
    });
    document.getElementById('salaryRecipientList')?.addEventListener('change', event => {
      const checkbox = event.target.closest('[data-salary-recipient]');
      if (!checkbox) return;
      const recipientId = checkbox.dataset.salaryRecipient;
      const recipient = this.staff.find(person => String(person._id) === recipientId);
      if (!recipient) return;
      if (checkbox.checked) {
        this.selectedRecipients.set(recipientId, this.getInitialAmountCents(recipient));
      } else {
        this.selectedRecipients.delete(recipientId);
      }
      checkbox.closest('.salary-recipient-option')?.classList.toggle('is-selected', checkbox.checked);
      this.updateSelectedRecipients();
    });
    document.querySelectorAll('[data-salary-amount]').forEach(button => {
      button.addEventListener('click', () => {
        const amountInput = document.getElementById('salaryAmount');
        if (!amountInput) return;
        amountInput.value = Number(button.dataset.salaryAmount).toFixed(2);
        amountInput.dispatchEvent(new Event('input', { bubbles: true }));
        amountInput.focus();
      });
    });
    document.getElementById('salaryAmount')?.addEventListener('input', event => {
      const amountCents = this.parseAmountCents(event.target.value);
      if (!amountCents || !this.selectedRecipients.size) return;
      this.selectedRecipients.forEach((value, recipientId) => {
        this.selectedRecipients.set(recipientId, amountCents);
      });
      this.updateSelectedRecipients();
    });
    document.getElementById('salarySelectedRecipients')?.addEventListener('input', event => {
      const amountInput = event.target.closest('[data-recipient-amount]');
      if (!amountInput) return;
      this.selectedRecipients.set(amountInput.dataset.recipientAmount, this.parseAmountCents(amountInput.value));
      this.updateBulkSummary();
    });
    document.getElementById('salaryBankCard')?.addEventListener('click', event => {
      const copyButton = event.target.closest('[data-copy-bank-account]');
      if (copyButton) this.copySalaryBankAccount(copyButton.dataset.copyBankAccount);
    });
    document.getElementById('salaryReset')?.addEventListener('click', () => {
      document.getElementById('salaryPaymentForm')?.reset();
      this.selectedRecipients.clear();
      const error = document.getElementById('salaryFormError');
      if (error) error.textContent = '';
      this.updateCategoryForm();
      this.updateRecipientChoices();
      this.updateSelectedRecipients();
    });
    document.getElementById('salaryPaymentForm')?.addEventListener('submit', event => {
      event.preventDefault();
      this.submitTransaction();
    });
    this.updateCategoryForm();
    this.updateRecipientChoices();
    this.updateSelectedRecipients();
    this.bindHistoryEvents();
    this.bindSummaryEvents();
  }

  selectRecipients(selection) {
    if (selection === 'clear') {
      this.selectedRecipients.clear();
    } else {
      const recipients = this.staff.filter(person => {
        if (selection === 'teachers') return person.role === 'teacher';
        if (selection === 'staff') return person.role !== 'teacher';
        return true;
      });
      recipients.forEach(person => {
        const recipientId = String(person._id);
        if (!this.selectedRecipients.has(recipientId)) {
          this.selectedRecipients.set(recipientId, this.getInitialAmountCents(person));
        }
      });
    }
    this.updateRecipientChoices();
    this.updateSelectedRecipients();
  }

  updateCategoryForm() {
    const isSalary = document.getElementById('salaryCategory')?.value === 'salary';
    const form = document.getElementById('salaryPaymentForm');
    const conditionalFields = [
      ['salaryBankField', isSalary],
      ['salaryMonthField', isSalary],
      ['salaryMethodField', isSalary],
      ['salaryExpenseDateField', !isSalary],
      ['salaryRecipientPanel', isSalary],
    ];
    conditionalFields.forEach(([id, visible]) => {
      const field = document.getElementById(id);
      if (field) field.hidden = !visible;
    });

    const recipientSummary = document.getElementById('salaryRecipientSummary');
    const expenseRecipient = document.getElementById('salaryExpenseRecipient');
    const recipientLabel = document.getElementById('salaryRecipientLabel');
    const recipientLabelText = document.getElementById('salaryRecipientLabelText');
    const month = document.getElementById('salaryMonth');
    const expenseDate = document.getElementById('salaryExpenseDate');
    const method = document.getElementById('salaryMethod');
    if (recipientSummary) recipientSummary.hidden = !isSalary;
    if (expenseRecipient) expenseRecipient.hidden = isSalary;
    if (recipientLabel) recipientLabel.htmlFor = isSalary ? 'salaryRecipientSummary' : 'salaryExpenseRecipient';
    if (recipientLabelText) {
      recipientLabelText.textContent = t(isSalary ? 'salary.selectStaffShort' : 'salary.expenseRecipientShort');
    }
    if (form) form.classList.toggle('is-expense', !isSalary);
    if (expenseRecipient) expenseRecipient.required = !isSalary;
    if (month) month.required = isSalary;
    if (expenseDate) expenseDate.required = !isSalary;
    if (method) method.required = isSalary;
    const salaryError = document.getElementById('salaryFormError');
    if (salaryError) salaryError.textContent = '';
    const submit = document.getElementById('salarySubmit');
    if (submit) submit.textContent = t(isSalary ? 'salary.payAndRecord' : 'salary.recordExpense');
    this.updateBulkSummary();
  }

  bindHistoryEvents() {
    document.getElementById('salaryHistoryMonthFilter')?.addEventListener('change', event => {
      this.historyAllMonths = event.target.value === 'all';
      this.refreshHistoryView();
    });
    this.bindHistoryPrintEvents();
  }

  bindSummaryEvents() {
    document.getElementById('salarySummaryMonth')?.addEventListener('change', event => {
      this.updateSummaryMonth(event.target.value);
    });
    document.getElementById('salaryExportPdf')?.addEventListener('click', () => this.exportPayrollPdf());
  }

  async updateSummaryMonth(month) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      const monthInput = document.getElementById('salarySummaryMonth');
      if (monthInput) monthInput.value = this.selectedMonth;
      return;
    }
    const monthInput = document.getElementById('salarySummaryMonth');
    if (monthInput) monthInput.disabled = true;
    try {
      const summary = await api.getSalarySummary(month);
      this.selectedMonth = month;
      this.summary = summary;
      const summaryElement = document.getElementById('salarySummary');
      if (summaryElement) summaryElement.outerHTML = this.renderSummarySection();
      this.refreshHistoryView();
      this.bindSummaryEvents();
    } catch (error) {
      console.error('Failed to update salary summary:', error);
      toast.error(error.data?.error || t('salary.summaryFailed'));
      if (monthInput) monthInput.value = this.selectedMonth;
    } finally {
      const currentMonthInput = document.getElementById('salarySummaryMonth');
      if (currentMonthInput) currentMonthInput.disabled = false;
    }
  }

  refreshHistoryView() {
    const history = document.getElementById('salaryHistory');
    if (history) history.innerHTML = this.renderHistory();
    this.bindHistoryEvents();
  }

  renderPayrollPdf(expenses) {
    const summary = this.summary;
    const [year, monthNumber] = this.selectedMonth.split('-').map(Number);
    const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' })
      .format(new Date(year, monthNumber - 1, 1));
    const generatedDate = new Intl.DateTimeFormat('km-KH', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    }).format(new Date());
    const payrollRows = this.payments
      .filter(payment => payment.month === this.selectedMonth)
      .map(payment => ({
        date: payment.paidAt ? new Date(payment.paidAt) : new Date(0),
        name: payment.teacherId?.name || '—',
        role: payment.teacherId?.role === 'teacher' ? t('salary.teacherRole') : t('salary.staffRole'),
        bank: [payment.bankName || payment.teacherId?.bankName, payment.bankAccountNumber || payment.teacherId?.bankAccountNumber]
          .filter(Boolean)
          .join(' · ') || '—',
        method: this.paymentMethodLabel(payment.method),
        amountCents: payment.amountCents,
        status: t('salary.statusPaid'),
      }));
    const expenseRows = expenses.map(expense => ({
      date: expense.date ? new Date(expense.date) : new Date(0),
      name: expense.note || t(`salary.expenseCategories.${expense.category}`),
      role: `ចំណាយផ្សេងៗ (${t(`salary.expenseCategories.${expense.category}`)})`,
      bank: '—',
      method: '—',
      amountCents: expense.amountCents,
      status: t('salary.expenseRecorded'),
    }));
    const rows = [...payrollRows, ...expenseRows]
      .sort((left, right) => left.date - right.date)
      .map((row, index) => `
        <tr>
          <td class="center">${index + 1}</td>
          <td>${escapeHtml(row.name)}</td>
          <td>${escapeHtml(row.role)}</td>
          <td>${escapeHtml(row.bank)}</td>
          <td>${escapeHtml(row.method)}</td>
          <td class="amount">${escapeHtml(app.formatCurrency(row.amountCents))}</td>
          <td>${escapeHtml(row.status)}</td>
        </tr>
      `).join('');
    const monthlyCards = [
      ['ប្រាក់ខែខែនេះ (Monthly Payroll)', summary.monthlyPayrollTotal, `${t('salary.teacherPayroll')}: ${app.formatCurrency(summary.teacherTotal)} · ${t('salary.staffPayroll')}: ${app.formatCurrency(summary.staffTotal)}`],
      ['ចំណាយផ្សេងៗខែនេះ (Monthly Other Expenses)', summary.monthlyOtherExpensesTotal, ''],
      ['ចំណាយសាលាសរុប ១ ខែ (Total 1-Month Spending)', summary.monthlyGrandTotal, ''],
      ['ចំណាយសាលាសរុប ១ ឆ្នាំ (Total 1-Year Spending)', summary.yearlyGrandTotal, String(summary.year)],
    ];

    return `<!doctype html>
      <html lang="km">
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1">
          <title>${escapeHtml(t('salary.pdfTitle'))} - ${escapeHtml(this.selectedMonth)}</title>
          <link id="payrollPdfFonts" rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&amp;family=Noto+Sans+Khmer:wght@400;500;600;700&amp;display=swap">
          <style>
            @page { size: A4 portrait; margin: 14mm; }
            * { box-sizing: border-box; }
            body { margin: 0; color: #0f172a; font: 9pt/1.55 Inter, "Noto Sans Khmer", "Khmer OS System", sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
            .report-header { padding-bottom: 12px; border-bottom: 2px solid #0f172a; text-align: center; }
            .report-brand { display: flex; align-items: center; justify-content: center; gap: 12px; }
            .school-name { margin: 0 0 4px; color: #b45309; font-size: 15pt; font-weight: 700; }
            h1 { margin: 0; font-size: 14pt; line-height: 1.55; }
            .period { margin: 5px 0 0; color: #475569; font-size: 10pt; font-weight: 600; }
            .generated { margin: 4px 0 0; color: #64748b; font-size: 8pt; }
            .summary-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 7px; margin: 14px 0 16px; }
            .summary-card { min-width: 0; padding: 8px; border: 1px solid #cbd5e1; border-radius: 6px; background: #f8fafc; }
            .summary-card:nth-child(3) { border-color: #86efac; background: #f0fdf4; }
            .summary-card:nth-child(4) { border-color: #a5b4fc; background: #eef2ff; }
            .summary-label { display: block; min-height: 28px; color: #475569; font-size: 8pt; line-height: 1.4; }
            .summary-value { display: block; margin-top: 3px; font-size: 12pt; font-weight: 700; }
            .summary-note { display: block; margin-top: 3px; color: #64748b; font-size: 8pt; }
            h2 { margin: 0 0 7px; font-size: 10pt; }
            table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 7.5pt; }
            th, td { padding: 5px 4px; border: 1px solid #cbd5e1; vertical-align: top; overflow-wrap: anywhere; }
            th { background: #f1f5f9; color: #1e293b; font-weight: 700; text-align: left; }
            th:nth-child(1) { width: 5%; }
            th:nth-child(2) { width: 21%; }
            th:nth-child(3) { width: 13%; }
            th:nth-child(4) { width: 19%; }
            th:nth-child(5) { width: 14%; }
            th:nth-child(6) { width: 15%; }
            th:nth-child(7) { width: 13%; }
            .center { text-align: center; }
            .amount { text-align: right; white-space: nowrap; }
            thead { display: table-header-group; }
            tr { break-inside: avoid; page-break-inside: avoid; }
            .grand-total td { background: #f1f5f9; font-size: 8.5pt; font-weight: 700; }
            .grand-total .total-label { text-align: right; }
            .empty-row td { padding: 14px; color: #64748b; text-align: center; }
            .signatures { display: grid; grid-template-columns: 1fr 1fr; gap: 60px; margin-top: 30px; break-inside: avoid; page-break-inside: avoid; }
            .signature { padding-top: 30px; border-bottom: 1px solid #64748b; text-align: center; }
            .signature-label { margin-top: 7px; text-align: center; font-weight: 600; }
            @media screen { body { max-width: 210mm; margin: 0 auto; padding: 14mm; background: #fff; } }
          </style>
        </head>
        <body>
          <header class="report-header">
            <div class="report-brand">
              <img src="${window.location.origin}/images/sala-smart-logo.jpg" alt="Sala Smart" style="width: 54px; height: 54px; object-fit: cover; border-radius: 50%; border: 1.5px solid #D97706;">
              <div>
                <p class="school-name">Sala Smart</p>
                <h1>របាយការណ៍ប្រាក់ខែគ្រូ បុគ្គលិក និងចំណាយសាលា</h1>
              </div>
            </div>
            <p class="period">${escapeHtml(monthLabel)}</p>
            <p class="generated">កាលបរិច្ឆេទបង្កើត / Generated: ${escapeHtml(generatedDate)}</p>
          </header>
          <section class="summary-grid" aria-label="Monthly and yearly spending summary">
            ${monthlyCards.map(([label, amount, note]) => `
              <article class="summary-card">
                <span class="summary-label">${escapeHtml(label)}</span>
                <strong class="summary-value">${escapeHtml(app.formatCurrency(amount))}</strong>
                ${note ? `<small class="summary-note">${escapeHtml(note)}</small>` : ''}
              </article>
            `).join('')}
          </section>
          <section>
            <h2>បញ្ជីប្រាក់ខែ និងចំណាយប្រចាំខែ / Monthly Payroll &amp; Expense Details</h2>
            <table>
              <thead><tr>
                <th>ល.រ (No.)</th>
                <th>ឈ្មោះគ្រូ / បុគ្គលិក (Name)</th>
                <th>តួនាទី (Role)</th>
                <th>ធនាគារ &amp; លេខគណនី (Bank Card)</th>
                <th>វិធីបង់ប្រាក់ (Method)</th>
                <th>ចំនួនទឹកប្រាក់ (Amount USD)</th>
                <th>ស្ថានភាព (Status)</th>
              </tr></thead>
              <tbody>
                ${rows || '<tr class="empty-row"><td colspan="7">មិនមានប្រតិបត្តិការក្នុងខែនេះ / No transactions for this month</td></tr>'}
                <tr class="grand-total">
                  <td colspan="5" class="total-label">សរុបរួម (Grand Total)</td>
                  <td class="amount">${escapeHtml(app.formatCurrency(summary.monthlyGrandTotal))}</td>
                  <td></td>
                </tr>
              </tbody>
            </table>
          </section>
          <footer class="signatures">
            <div><div class="signature"></div><div class="signature-label">អ្នករៀបចំ / គណនេយ្យ</div></div>
            <div><div class="signature"></div><div class="signature-label">ម្ចាស់សាលា / នាយក</div></div>
          </footer>
        </body>
      </html>`;
  }

  async exportPayrollPdf() {
    if (!this.summary) return;
    const button = document.getElementById('salaryExportPdf');
    let frame;
    if (button) button.disabled = true;
    try {
      const expenses = await api.getSalaryReportExpenses(this.selectedMonth);
      if (!Array.isArray(expenses)) throw new Error('Payroll report expenses response was invalid');

      frame = document.createElement('iframe');
      frame.title = t('salary.exportPdf');
      frame.setAttribute('aria-hidden', 'true');
      Object.assign(frame.style, {
        position: 'fixed',
        right: '0',
        bottom: '0',
        width: '1px',
        height: '1px',
        border: '0',
        opacity: '0',
        pointerEvents: 'none',
      });
      document.body.appendChild(frame);

      const printDocument = frame.contentDocument;
      const printWindow = frame.contentWindow;
      if (!printDocument || !printWindow) throw new Error('Unable to open the payroll report print frame');
      printDocument.open();
      printDocument.write(this.renderPayrollPdf(expenses));
      printDocument.close();

      const fontStylesheet = printDocument.getElementById('payrollPdfFonts');
      if (!fontStylesheet) throw new Error('Payroll report font stylesheet is missing');
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Timed out while loading Khmer PDF fonts')), 15000);
        const loaded = () => {
          clearTimeout(timeout);
          resolve();
        };
        const failed = () => {
          clearTimeout(timeout);
          reject(new Error('Unable to load Khmer PDF fonts'));
        };
        fontStylesheet.addEventListener('load', loaded, { once: true });
        fontStylesheet.addEventListener('error', failed, { once: true });
      });
      await printDocument.fonts.ready;
      const loadedFonts = await Promise.all([
        printDocument.fonts.load('400 10px "Noto Sans Khmer"', 'របាយការណ៍ប្រាក់ខែ'),
        printDocument.fonts.load('400 10px Inter'),
      ]);
      if (loadedFonts.some(fonts => !fonts.length)) {
        throw new Error('Required PDF fonts were not available after loading');
      }

      printWindow.addEventListener('afterprint', () => frame?.remove(), { once: true });
      printWindow.focus();
      printWindow.print();
      setTimeout(() => frame?.remove(), 60000);
    } catch (error) {
      console.error('Failed to generate Khmer-safe payroll PDF:', error);
      toast.error(error.data?.error || t('salary.pdfExportFailed'));
      frame?.remove();
    } finally {
      if (button) button.disabled = false;
    }
  }

  async submitTransaction() {
    const form = document.getElementById('salaryPaymentForm');
    const error = document.getElementById('salaryFormError');
    const submit = document.getElementById('salarySubmit');
    const formData = new FormData(form);
    const category = String(formData.get('category') || '');
    const note = String(formData.get('note') || '').trim();

    if (!PAYMENT_EXPENSE_CATEGORIES.includes(category)) {
      error.textContent = t('validation.required');
      return;
    }
    let data;
    if (category === 'salary') {
      if (!this.selectedRecipients.size || this.selectedRecipients.size > 50) {
        error.textContent = t(this.selectedRecipients.size ? 'salary.tooManyRecipients' : 'salary.chooseTeacher');
        return;
      }
      const items = [...this.selectedRecipients.entries()].map(([teacherId, amountCents]) => ({
        teacherId,
        amount: Number.isSafeInteger(amountCents) && amountCents > 0 ? amountCents / 100 : null,
        note,
      }));
      if (items.some(item => item.amount === null)) {
        error.textContent = t('salary.enterAllRecipientAmounts');
        return;
      }
      data = {
        items,
        month: String(formData.get('month') || ''),
        paymentMethod: String(formData.get('method') || ''),
      };
      if (!data.month || !data.paymentMethod) {
        error.textContent = t('validation.required');
        return;
      }
    } else {
      const amountCents = this.parseAmountCents(formData.get('amount'));
      if (!amountCents) {
        error.textContent = t('validation.required');
        return;
      }
      data = {
        category,
        amountCents,
        note,
      };
      data.recipientDescription = String(formData.get('recipientDescription') || '').trim();
      data.date = String(formData.get('date') || '');
      if (!data.recipientDescription || !data.date) {
        error.textContent = t('validation.required');
        return;
      }
      if (`${data.recipientDescription}${data.note ? ` — ${data.note}` : ''}`.length > 300) {
        error.textContent = t('salary.expenseDescriptionTooLong');
        return;
      }
    }

    submit.disabled = true;
    submit.classList.add('loading');
    error.textContent = '';
    try {
      const result = category === 'salary'
        ? await api.paySalaryBulk(data)
        : await api.paySalary(data);
      toast.success(category === 'salary'
        ? t('salary.bulkPaymentsRecorded', {
          count: result.createdCount,
          total: this.formatBulkTotal(Math.round(result.totalAmount * 100)),
        })
        : t('salary.expenseRecorded'));
      form.reset();
      this.selectedRecipients.clear();
      document.getElementById('salaryMonth').value = app.getCurrentMonth();
      document.getElementById('salaryExpenseDate').value = this.getTodayDate();
      this.updateCategoryForm();
      this.updateRecipientChoices();
      this.updateSelectedRecipients();

      try {
        const [payments, summary] = await Promise.all([
          api.getSalaryPayments(),
          this.summary ? api.getSalarySummary(this.selectedMonth) : Promise.resolve(null),
        ]);
        this.payments = payments;
        if (summary) {
          this.summary = summary;
          const summaryElement = document.getElementById('salarySummary');
          if (summaryElement) summaryElement.outerHTML = this.renderSummarySection();
          this.bindSummaryEvents();
        }
        this.refreshHistoryView();
      } catch (refreshError) {
        console.error('Salary was paid but the page could not refresh:', refreshError);
        toast.error(refreshError.data?.error || t('messages.error'));
      }
    } catch (requestError) {
      error.textContent = requestError.data?.error || t('salary.paymentFailed');
    } finally {
      submit.disabled = false;
      submit.classList.remove('loading');
    }
  }

  bindHistoryPrintEvents() {
    document.querySelectorAll('#salaryHistory [data-print-salary]').forEach(button => {
      button.addEventListener('click', () => {
        const payment = this.payments.find(item => item._id === button.dataset.printSalary);
        if (payment) this.openSalaryReceipt(payment);
      });
    });
  }

  openSalaryReceipt(payment) {
    const teacherName = payment.teacherId?.name || app.user?.name || '—';
    const teacherEmail = payment.teacherId?.email || '';
    const receiptDate = payment.paidAt ? new Date(payment.paidAt) : null;
    const dateLabel = !receiptDate || Number.isNaN(receiptDate.getTime())
      ? '—'
      : new Intl.DateTimeFormat('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      }).format(receiptDate);
    const bankDetails = [
      payment.bankName || payment.teacherId?.bankName,
      payment.bankAccountNumber || payment.teacherId?.bankAccountNumber,
    ].filter(Boolean).join(' — ');
    const methodLabel = this.paymentMethodLabel(payment.method);

    this.modal.open({
      title: `${t('salary.receiptTitle')} ${payment.receiptNo}`,
      content: `
        <article class="receipt-print salary-receipt">
          <header class="salary-receipt-header">
            <div class="salary-receipt-brand">
              <span class="salary-receipt-logo" aria-hidden="true">SS</span>
              <div>
                <strong>Sala Smart</strong>
                <span>${escapeHtml(t('print.schoolName'))}</span>
              </div>
            </div>
            <span class="salary-receipt-status">${escapeHtml(t('salary.statusPaid'))}</span>
          </header>

          <section class="salary-receipt-title">
            <div>
              <span class="salary-receipt-eyebrow">PAYROLL RECEIPT · បង្កាន់ដៃប្រាក់ខែ</span>
              <h2>${escapeHtml(t('salary.receiptTitle'))}</h2>
            </div>
            <div class="salary-receipt-number">
              <span>${escapeHtml(t('salary.receiptNumber'))}</span>
              <strong>${escapeHtml(payment.receiptNo || '—')}</strong>
            </div>
          </section>

          <section class="salary-receipt-total">
            <span>${escapeHtml(t('salary.amount'))}</span>
            <strong>${escapeHtml(app.formatCurrency(payment.amountCents))}</strong>
            <span>${escapeHtml(t('salary.month'))}: ${escapeHtml(payment.month || '—')}</span>
          </section>

          <section class="salary-receipt-details" aria-label="Payment details">
            <div class="salary-receipt-detail">
              <span>${escapeHtml(t('salary.teacher'))}</span>
              <strong>${escapeHtml(teacherName)}</strong>
              ${teacherEmail ? `<small>${escapeHtml(teacherEmail)}</small>` : ''}
            </div>
            <div class="salary-receipt-detail">
              <span>${escapeHtml(t('salary.date'))}</span>
              <strong>${escapeHtml(dateLabel)}</strong>
            </div>
            <div class="salary-receipt-detail">
              <span>គណនីធនាគារ (Bank Account)</span>
              <strong>${escapeHtml(bankDetails || 'មិនបានកំណត់ / Not provided')}</strong>
            </div>
            <div class="salary-receipt-detail">
              <span>${escapeHtml(t('salary.method'))}</span>
              <strong>${escapeHtml(methodLabel)}</strong>
            </div>
            <div class="salary-receipt-detail">
              <span>${escapeHtml(t('salary.paidBy'))}</span>
              <strong>${escapeHtml(payment.paidBy?.name || '—')}</strong>
            </div>
            <div class="salary-receipt-detail">
              <span>${escapeHtml(t('common.status'))}</span>
              <strong class="salary-receipt-paid">${escapeHtml(t('salary.statusPaid'))}</strong>
            </div>
          </section>

          ${payment.note ? `
            <section class="salary-receipt-note">
              <span>${escapeHtml(t('salary.note'))}</span>
              <p>${escapeHtml(payment.note)}</p>
            </section>
          ` : ''}

          <footer class="salary-receipt-signatures">
            <div><span>${escapeHtml(t('salary.teacher'))}</span><i></i></div>
            <div><span>${escapeHtml(t('salary.paidBy'))}</span><i></i></div>
          </footer>

          <p class="salary-receipt-footer">Sala Smart · ${escapeHtml(payment.receiptNo || '')}</p>
        </article>
      `,
      footer: `
        <button type="button" class="btn btn-secondary" id="salaryReceiptClose">${t('common.close')}</button>
        <button type="button" class="btn btn-primary" id="salaryReceiptPrint">${t('salary.printReceipt')}</button>
      `,
    });
    document.getElementById('salaryReceiptClose').addEventListener('click', () => this.modal.close());
    document.getElementById('salaryReceiptPrint').addEventListener('click', printReceipt);
  }

  destroy() {
    this.modal?.close();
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
