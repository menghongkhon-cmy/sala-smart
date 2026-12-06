import { app, t } from '../app.js';
import { api } from '../api.js';
import { toast } from '../components/toast.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export default class TeacherChargesPage {
  constructor() {
    this.container = null;
    this.abortController = null;
    this.catalog = [];
    this.students = [];
    this.history = [];
    this.classId = '';
  }

  async render(container) {
    this.container = container;
    this.abortController = new AbortController();
    this.container.innerHTML = `<section class="page"><p>${t('common.loading')}</p></section>`;
    this.bindEvents();
    await this.loadData();
  }

  bindEvents() {
    this.container.addEventListener('click', event => {
      if (event.target.closest('[data-charge-refresh]')) {
        this.loadData();
        return;
      }
      if (event.target.closest('[data-charge-select-all]')) {
        const checkboxes = [...this.container.querySelectorAll('input[name="studentIds"]')];
        const shouldSelect = checkboxes.some(checkbox => !checkbox.checked);
        checkboxes.forEach(checkbox => { checkbox.checked = shouldSelect; });
        this.updateSelectedCount();
      }
    }, { signal: this.abortController.signal });

    this.container.addEventListener('change', event => {
      if (event.target.id === 'chargeItemId') this.updateUnitPrice();
      if (event.target.matches('input[name="studentIds"]')) this.updateSelectedCount();
    }, { signal: this.abortController.signal });

    this.container.addEventListener('submit', event => {
      if (event.target.id !== 'teacherChargeForm') return;
      event.preventDefault();
      this.submitAssignment();
    }, { signal: this.abortController.signal });
  }

  async loadData() {
    try {
      const [classes, catalog, history] = await Promise.all([
        api.getClasses(),
        api.getSchoolCatalog(),
        api.getTeacherChargeHistory(),
      ]);
      this.classId = classes[0]?._id || '';
      this.classInfo = classes[0] || null;
      this.catalog = catalog.filter(item => item.isActive);
      this.history = history;
      if (this.classId) {
        const result = await api.getStudents({ status: 'active', classId: this.classId, limit: 100 });
        this.students = result.students || [];
      } else {
        this.students = [];
      }
      this.renderPage();
    } catch (error) {
      console.error('Failed to load teacher store charges:', error);
      toast.error(error.data?.error || t('storeCharges.loadFailed'));
      this.container.innerHTML = `
        <section class="page">
          <p class="text-muted">${escapeHtml(t('storeCharges.loadFailed'))}</p>
          <button type="button" class="btn btn-secondary" data-charge-refresh>${t('storeCharges.retry')}</button>
        </section>`;
    }
  }

  renderPage() {
    const className = this.classInfo?.name
      || (this.classInfo ? `${this.classInfo.gradeLevel}${this.classInfo.section}` : '—');
    this.container.innerHTML = `
      <section class="page teacher-charges-page">
        <header class="page-header">
          <div>
            <h1>${t('storeCharges.teacherTitle')}</h1>
            <p class="text-muted">${t('storeCharges.class')}: ${escapeHtml(className)}</p>
          </div>
          <button type="button" class="btn btn-secondary" data-charge-refresh>${t('storeCharges.refresh')}</button>
        </header>
        <section class="card">
          <div class="card-header"><h2 class="card-title">${t('storeCharges.sendInvoices')}</h2></div>
          <div class="card-body">
            ${this.catalog.length ? this.renderAssignmentForm() : `<p class="text-muted">${t('storeCharges.noItems')}</p>`}
          </div>
        </section>
        <section class="card">
          <div class="card-header"><h2 class="card-title">${t('storeCharges.teacherHistory')}</h2></div>
          <div class="table-wrapper table-responsive">
            <table class="table">
              <thead><tr>
                <th>${t('storeCharges.item')}</th>
                <th>${t('storeCharges.students')}</th>
                <th>${t('storeCharges.quantity')}</th>
                <th>${t('storeCharges.unitPrice')}</th>
                <th>${t('storeCharges.total')}</th>
                <th>${t('parentPortal.paid')}</th>
                <th>${t('parentPortal.balance')}</th>
                <th>${t('parentPortal.status')}</th>
                <th>${t('parentPortal.date')}</th>
              </tr></thead>
              <tbody>
                ${this.history.length ? this.history.map(charge => this.renderHistoryRow(charge)).join('') : `
                  <tr><td colspan="9" class="text-center text-muted">${t('storeCharges.noHistory')}</td></tr>
                `}
              </tbody>
            </table>
          </div>
        </section>
      </section>
    `;
    this.updateUnitPrice();
  }

  renderAssignmentForm() {
    return `
      <form id="teacherChargeForm" class="teacher-charge-form" novalidate>
        <div class="teacher-charge-fields">
          <div class="form-group">
            <label for="chargeItemId">${t('storeCharges.item')}</label>
            <select id="chargeItemId" name="itemId" required>
              ${this.catalog.map(item => `
                <option value="${escapeHtml(item._id)}">${escapeHtml(item.nameKm)} / ${escapeHtml(item.nameEn)}</option>
              `).join('')}
            </select>
            <p id="chargeUnitPrice" class="help-text" aria-live="polite"></p>
          </div>
          <div class="form-group">
            <label for="chargeQuantity">${t('storeCharges.quantity')}</label>
            <input id="chargeQuantity" name="quantity" type="number" min="1" max="1000" step="1" value="1" required>
          </div>
          <div class="form-group">
            <label for="chargeNote">${t('storeCharges.note')}</label>
            <input id="chargeNote" name="note" type="text" maxlength="500">
          </div>
        </div>
        <div class="teacher-charge-students-heading">
          <strong>${t('storeCharges.students')}</strong>
          <button type="button" class="btn btn-secondary btn-sm" data-charge-select-all
            ${this.students.length ? '' : 'disabled'}>${t('storeCharges.selectAll')}</button>
        </div>
        ${this.students.length ? `
          <div class="teacher-charge-student-list">
            ${this.students.map(student => `
              <label class="checkbox-label teacher-charge-student">
                <input type="checkbox" name="studentIds" value="${escapeHtml(student._id)}">
                <span>${escapeHtml(student.nameKh)}${student.nameEn ? ` (${escapeHtml(student.nameEn)})` : ''}</span>
                <small>${escapeHtml(student.code)}</small>
              </label>
            `).join('')}
          </div>
        ` : `<p class="text-muted">${t('storeCharges.noStudents')}</p>`}
        <p id="chargeSelectedCount" class="help-text">${t('storeCharges.selectedCount')}: 0</p>
        <div id="teacherChargeError" class="error-message"></div>
        <button type="submit" class="btn btn-primary" ${this.students.length ? '' : 'disabled'}>
          ${t('storeCharges.sendInvoices')}
        </button>
      </form>
    `;
  }

  renderHistoryRow(charge) {
    const paidCents = Math.round(Number(charge.paidAmountUsd || 0) * 100);
    const remainingCents = Math.round(Number(charge.remainingAmountUsd || 0) * 100);
    const totalCents = Math.round(Number(charge.totalAmountUsd || 0) * 100);
    return `
      <tr>
        <td>${escapeHtml(charge.itemNameKm)} / ${escapeHtml(charge.itemNameEn)}</td>
        <td>${escapeHtml(charge.studentId?.nameKh || charge.studentId?.code || '—')}</td>
        <td>${escapeHtml(charge.quantity)}</td>
        <td>${app.formatCurrency(Math.round(Number(charge.unitPriceUsd || 0) * 100))}</td>
        <td>${app.formatCurrency(totalCents)}</td>
        <td>${app.formatCurrency(paidCents)}</td>
        <td>${app.formatCurrency(remainingCents)}</td>
        <td>${charge.status === 'partial'
          ? `<span class="badge badge-warning">${t('parentPortal.partial')}</span>`
          : `<span class="badge ${charge.status === 'paid' ? 'badge-success' : 'badge-secondary'}">${t(`common.${charge.status}`)}</span>`}</td>
        <td>${escapeHtml(app.formatShortDate(charge.createdAt))}</td>
      </tr>
    `;
  }

  updateUnitPrice() {
    const itemId = this.container.querySelector('#chargeItemId')?.value;
    const item = this.catalog.find(entry => String(entry._id) === String(itemId));
    const output = this.container.querySelector('#chargeUnitPrice');
    if (output && item) output.textContent = `${t('storeCharges.unitPrice')}: $${Number(item.unitPriceUsd).toFixed(2)}`;
  }

  updateSelectedCount() {
    const count = this.container.querySelectorAll('input[name="studentIds"]:checked').length;
    const output = this.container.querySelector('#chargeSelectedCount');
    if (output) output.textContent = `${t('storeCharges.selectedCount')}: ${count}`;
  }

  async submitAssignment() {
    const form = this.container.querySelector('#teacherChargeForm');
    const errorElement = this.container.querySelector('#teacherChargeError');
    const formData = new FormData(form);
    const itemId = String(formData.get('itemId') || '');
    const quantity = Number(formData.get('quantity'));
    const selectedIds = [...this.container.querySelectorAll('input[name="studentIds"]:checked')]
      .map(input => input.value);
    if (!itemId || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000 || !selectedIds.length) {
      errorElement.textContent = t('storeCharges.assignmentInvalid');
      return;
    }
    const submitButton = form.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    errorElement.textContent = '';
    try {
      const allStudents = selectedIds.length === this.students.length;
      const result = await api.assignStudentCharges({
        itemId,
        quantity,
        classId: this.classId,
        studentIds: allStudents ? undefined : selectedIds,
        allStudents,
        note: String(formData.get('note') || '').trim(),
      });
      toast.success(`${t('storeCharges.assignmentSuccess')} (${result.assignedCount})`);
      await this.loadData();
    } catch (error) {
      console.error('Failed to assign fees to students:', error);
      errorElement.textContent = error.data?.error || t('messages.error');
      submitButton.disabled = false;
    }
  }

  destroy() {
    this.abortController?.abort();
  }
}
