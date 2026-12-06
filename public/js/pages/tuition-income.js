import { app, t } from '../app.js';
import { api } from '../api.js';
import { toast } from '../components/toast.js';
import { Modal, confirmDialog } from '../components/modal.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function statusLabel(status) {
  if (status === 'confirmed') return t('tuitionIncome.approved');
  if (status === 'rejected') return t('tuitionIncome.rejected');
  return t('tuitionIncome.pending');
}

export default class TuitionIncomePage {
  constructor() {
    this.container = null;
    this.modal = null;
    this.abortController = null;
    this.summary = {
      totalReceivedCents: 0,
      totalRemainingCents: 0,
      pendingRequestCount: 0,
    };
    this.requests = [];
    this.charges = [];
    this.filter = 'all';
    this.search = '';
  }

  async render(container) {
    this.container = container;
    this.modal = new Modal();
    this.abortController = new AbortController();
    this.container.innerHTML = `<section class="page"><p>${t('common.loading')}</p></section>`;
    this.bindEvents();
    await this.loadData();
  }

  async loadData() {
    try {
      const result = await api.getTuitionIncomeOverview();
      this.summary = result.summary || this.summary;
      this.requests = result.requests || [];
      this.charges = result.storeCharges || [];
      this.renderPage();
    } catch (error) {
      console.error('Failed to load tuition income overview:', error);
      toast.error(error.data?.error || t('messages.error'));
      this.container.innerHTML = `
        <section class="page">
          <p class="text-muted">${escapeHtml(t('messages.error'))}</p>
          <button type="button" class="btn btn-secondary" data-income-refresh>${t('tuitionIncome.refresh')}</button>
        </section>`;
    }
  }

  bindEvents() {
    this.container.addEventListener('input', event => {
      if (event.target.id !== 'tuitionIncomeSearch') return;
      this.search = event.target.value;
      this.renderPage();
      const input = this.container.querySelector('#tuitionIncomeSearch');
      input?.focus();
      input?.setSelectionRange(this.search.length, this.search.length);
    }, { signal: this.abortController.signal });

    this.container.addEventListener('click', event => {
      const refreshButton = event.target.closest('[data-income-refresh]');
      if (refreshButton) {
        this.loadData();
        return;
      }

      const filterButton = event.target.closest('[data-income-filter]');
      if (filterButton) {
        this.filter = filterButton.dataset.incomeFilter;
        this.renderPage();
        return;
      }

      const receiptButton = event.target.closest('[data-income-receipt]');
      if (receiptButton) {
        const request = this.requests.find(item => String(item._id) === receiptButton.dataset.incomeReceipt);
        if (request) this.openReceipt(request);
        return;
      }

      const approveButton = event.target.closest('[data-income-approve]');
      if (approveButton) {
        const request = this.requests.find(item => String(item._id) === approveButton.dataset.incomeApprove);
        if (request) this.openApproval(request);
        return;
      }

      const rejectButton = event.target.closest('[data-income-reject]');
      if (rejectButton) {
        const request = this.requests.find(item => String(item._id) === rejectButton.dataset.incomeReject);
        if (request) this.rejectRequest(request);
      }
    }, { signal: this.abortController.signal });
  }

  getFilteredRequests() {
    const query = this.search.trim().toLocaleLowerCase();
    return this.requests.filter(request => {
      const status = request.status === 'confirmed' ? 'approved' : request.status;
      if (this.filter !== 'all' && status !== this.filter) return false;
      if (!query) return true;
      const fields = [
        request.requestNo,
        request.studentId?.nameKh,
        request.studentId?.nameEn,
        request.studentId?.code,
        request.className,
        request.parentId?.name,
        request.invoiceId?.month,
        request.billingItemNameKm,
        request.billingItemNameEn,
        request.assignedByTeacherName,
        request.transactionReference,
        request.requestNo,
      ];
      return fields.some(value => String(value || '').toLocaleLowerCase().includes(query));
    });
  }

  renderPage() {
    const requests = this.getFilteredRequests();
    const filters = ['all', 'pending', 'approved', 'rejected'];
    this.container.innerHTML = `
      <section class="page tuition-income-page">
        <header class="page-header">
          <h1>${t('tuitionIncome.title')}</h1>
          <button type="button" class="btn btn-secondary" data-income-refresh>${t('tuitionIncome.refresh')}</button>
        </header>

        <section class="kpi-grid" aria-label="${escapeHtml(t('tuitionIncome.title'))}">
          <article class="card"><div class="card-body">
            <p class="stat-label">${t('tuitionIncome.totalReceived')}</p>
            <strong class="stat-value">${app.formatCurrency(this.summary.totalReceivedCents)}</strong>
          </div></article>
          <article class="card"><div class="card-body">
            <p class="stat-label">${t('tuitionIncome.totalRemaining')}</p>
            <strong class="stat-value">${app.formatCurrency(this.summary.totalRemainingCents)}</strong>
          </div></article>
          <article class="card"><div class="card-body">
            <p class="stat-label">${t('tuitionIncome.pendingRequests')}</p>
            <strong class="stat-value">${Number(this.summary.pendingRequestCount || 0).toLocaleString()}</strong>
          </div></article>
        </section>
        <section class="kpi-grid tuition-income-category-summary" aria-label="${escapeHtml(t('storeCharges.combinedRevenue'))}">
          <article class="card"><div class="card-body">
            <p class="stat-label">${t('storeCharges.tuitionRevenue')}</p>
            <strong class="stat-value">${app.formatCurrency(this.summary.tuitionReceivedCents || 0)}</strong>
            <p class="text-muted">${t('parentPortal.balance')}: ${app.formatCurrency(this.summary.tuitionRemainingCents || 0)}</p>
          </div></article>
          <article class="card"><div class="card-body">
            <p class="stat-label">${t('storeCharges.storeRevenue')}</p>
            <strong class="stat-value">${app.formatCurrency(this.summary.storeReceivedCents || 0)}</strong>
            <p class="text-muted">${t('parentPortal.balance')}: ${app.formatCurrency(this.summary.storeRemainingCents || 0)}</p>
          </div></article>
        </section>

        <section class="card">
          <div class="card-body tuition-income-controls">
            <label class="sr-only" for="tuitionIncomeSearch">${t('tuitionIncome.search')}</label>
            <input id="tuitionIncomeSearch" class="form-control" type="search"
              placeholder="${escapeHtml(t('tuitionIncome.search'))}" value="${escapeHtml(this.search)}">
            <div class="tuition-income-filters" role="group" aria-label="${escapeHtml(t('tuitionIncome.title'))}">
              ${filters.map(filter => `
                <button type="button"
                  class="btn ${this.filter === filter ? 'btn-primary' : 'btn-secondary'}"
                  data-income-filter="${filter}">${t(`tuitionIncome.${filter}`)}</button>
              `).join('')}
            </div>
          </div>
          <div class="table-wrapper table-responsive">
            <table class="table tuition-income-table">
              <thead><tr>
                <th>${t('tuitionIncome.requestNo')}</th>
                <th>${t('tuitionIncome.studentClass')}</th>
                <th>${t('storeCharges.category')}</th>
                <th>${t('storeCharges.assignedBy')}</th>
                <th>${t('tuitionIncome.parent')}</th>
                <th>${t('tuitionIncome.month')}</th>
                <th>${t('tuitionIncome.invoiceTotal')}</th>
                <th>${t('tuitionIncome.submittedAmount')}</th>
                <th>${t('tuitionIncome.remainingAfterApproval')}</th>
                <th>${t('tuitionIncome.transactionId')}</th>
                <th>${t('tuitionIncome.aiCheck')}</th>
                <th>${t('tuitionIncome.viewReceipt')}</th>
                <th>${t('common.actions')}</th>
              </tr></thead>
              <tbody>
                ${requests.length ? requests.map(request => this.renderRequestRow(request)).join('') : `
                  <tr><td colspan="13" class="text-center text-muted">${t('tuitionIncome.noRequests')}</td></tr>
                `}
              </tbody>
            </table>
          </div>
        </section>
        <section class="card">
          <div class="card-header"><h2 class="card-title">${t('storeCharges.chargesLedger')}</h2></div>
          <div class="table-wrapper table-responsive">
            <table class="table">
              <thead><tr>
                <th>${t('tuitionIncome.studentClass')}</th>
                <th>${t('storeCharges.item')}</th>
                <th>${t('storeCharges.category')}</th>
                <th>${t('storeCharges.assignedBy')}</th>
                <th>${t('storeCharges.quantity')}</th>
                <th>${t('storeCharges.total')}</th>
                <th>${t('parentPortal.paid')}</th>
                <th>${t('parentPortal.balance')}</th>
                <th>${t('parentPortal.status')}</th>
              </tr></thead>
              <tbody>
                ${this.charges.length ? this.charges.map(charge => this.renderChargeRow(charge)).join('') : `
                  <tr><td colspan="9" class="text-center text-muted">${t('storeCharges.noCharges')}</td></tr>
                `}
              </tbody>
            </table>
          </div>
        </section>
      </section>
    `;

  }

  renderRequestRow(request) {
    const status = request.status === 'confirmed' ? 'approved' : request.status;
    const aiVerified = request.aiVerification?.verified === true;
    const amountCents = request.amountCents || 0;
    const remainingCents = request.remainingAfterApprovalCents ?? 0;
    const isPending = request.status === 'pending';
    const isStoreCharge = request.billingCategory !== 'tuition';
    const categoryLabel = isStoreCharge
      ? t(`storeCharges.${request.billingCategory}`)
      : t('storeCharges.tuitionRevenue');
    return `
      <tr>
        <td>
          <strong>${escapeHtml(request.requestNo)}</strong><br>
          <span class="badge ${status === 'approved' ? 'badge-success' : status === 'rejected' ? 'badge-danger' : 'badge-warning'}">${statusLabel(request.status)}</span>
        </td>
        <td>${escapeHtml(request.studentId?.nameKh || request.studentId?.nameEn || request.studentId?.code || '—')}<br>
          <span class="text-muted">${escapeHtml(request.className || '—')}</span></td>
        <td>${escapeHtml(categoryLabel)}${isStoreCharge
          ? `<br><span class="text-muted">${escapeHtml(request.billingItemNameKm)} / ${escapeHtml(request.billingItemNameEn)}</span>`
          : ''}</td>
        <td>${escapeHtml(request.assignedByTeacherName || '—')}</td>
        <td>${escapeHtml(request.parentId?.name || '—')}</td>
        <td>${escapeHtml(request.invoiceId?.month || (isStoreCharge ? request.billingItemNameEn : '') || '—')}</td>
        <td>${app.formatCurrency(request.invoiceTotalCents || 0)}</td>
        <td>${app.formatCurrency(amountCents)}</td>
        <td>${app.formatCurrency(remainingCents)}</td>
        <td>${escapeHtml(request.transactionReference || request.requestNo || '—')}</td>
        <td><span class="badge ${aiVerified ? 'badge-success' : 'badge-warning'}" title="${escapeHtml(request.aiVerification?.summaryKm || '')}">
          ${aiVerified ? t('parentPortal.aiVerified') : t('parentPortal.aiManualReview')}
        </span></td>
        <td>
          ${request.receiptUrl ? `<button type="button" class="btn btn-secondary btn-sm" data-income-receipt="${escapeHtml(request._id)}">${t('tuitionIncome.viewReceipt')}</button>` : '—'}
        </td>
        <td>
          ${isPending ? `
            <div class="tuition-income-actions">
              <button type="button" class="btn btn-primary btn-sm" data-income-approve="${escapeHtml(request._id)}">${t('tuitionIncome.approve')}</button>
              <button type="button" class="btn btn-ghost btn-sm" data-income-reject="${escapeHtml(request._id)}">${t('tuitionIncome.reject')}</button>
            </div>
          ` : '—'}
        </td>
      </tr>
    `;
  }

  renderChargeRow(charge) {
    return `
      <tr>
        <td>${escapeHtml(charge.studentId?.nameKh || charge.studentId?.nameEn || charge.studentId?.code || '—')}<br>
          <span class="text-muted">${escapeHtml(charge.classId?.name || '—')}</span></td>
        <td>${escapeHtml(charge.itemNameKm)} / ${escapeHtml(charge.itemNameEn)}</td>
        <td>${t(`storeCharges.${charge.category}`)}</td>
        <td>${escapeHtml(charge.assignedByTeacherName || '—')}</td>
        <td>${escapeHtml(charge.quantity)}</td>
        <td>${app.formatCurrency(charge.totalAmountCents || 0)}</td>
        <td>${app.formatCurrency(charge.paidAmountCents || 0)}</td>
        <td>${app.formatCurrency(charge.remainingAmountCents || 0)}</td>
        <td>${charge.status === 'partial'
          ? `<span class="badge badge-warning">${t('parentPortal.partial')}</span>`
          : `<span class="badge ${charge.status === 'paid' ? 'badge-success' : 'badge-secondary'}">${t(`common.${charge.status}`)}</span>`}</td>
      </tr>
    `;
  }

  openReceipt(request) {
    this.modal.open({
      title: t('tuitionIncome.receiptPreview'),
      content: `
        <div class="tuition-income-receipt-preview">
          <img src="${escapeHtml(request.receiptUrl)}" alt="${escapeHtml(t('tuitionIncome.receiptPreview'))}">
        </div>
      `,
      footer: `<button type="button" class="btn btn-secondary" id="tuitionReceiptClose">${t('common.close')}</button>`,
    });
    document.querySelector('.tuition-income-receipt-preview img')
      ?.addEventListener('error', event => {
        const message = document.createElement('p');
        message.className = 'text-muted';
        message.textContent = t('tuitionIncome.receiptLoadFailed');
        event.currentTarget.replaceWith(message);
      }, { once: true });
    document.getElementById('tuitionReceiptClose').addEventListener('click', () => this.modal.close());
  }

  openApproval(request) {
    const submittedUsd = Number(request.amountUsd ?? (request.amountCents || 0) / 100);
    const availableCents = Math.max(0, request.availableForApprovalCents ?? request.amountCents ?? 0);
    const maxUsd = (availableCents / 100).toFixed(2);
    this.modal.open({
      title: t('tuitionIncome.approveTitle'),
      content: `
        <form id="tuitionIncomeApprovalForm" novalidate>
          <p>${t('tuitionIncome.adjustAmount')}</p>
          <p><strong>${escapeHtml(request.studentId?.nameKh || request.studentId?.nameEn || '—')}</strong> · ${escapeHtml(request.invoiceId?.month || request.billingItemNameEn || '—')}</p>
          <p>${t('tuitionIncome.submittedAmount')}: ${app.formatCurrency(request.amountCents || 0)}</p>
          <div class="form-group">
            <label for="tuitionApprovedAmount">${t('tuitionIncome.amountToApprove')}</label>
            <input id="tuitionApprovedAmount" name="amountUsd" type="number" min="0.01"
              max="${maxUsd}" step="0.01" value="${Math.min(submittedUsd, Number(maxUsd)).toFixed(2)}" required>
            <span class="help-text">${t('parentPortal.balance')}: ${app.formatCurrency(availableCents)}</span>
          </div>
          <div id="tuitionApprovalError" class="error-message"></div>
        </form>
      `,
      footer: `
        <button type="button" class="btn btn-secondary" id="tuitionApprovalCancel">${t('common.cancel')}</button>
        <button type="button" class="btn btn-primary" id="tuitionApprovalConfirm">${t('tuitionIncome.approve')}</button>
      `,
    });
    document.getElementById('tuitionApprovalCancel').addEventListener('click', () => this.modal.close());
    document.getElementById('tuitionApprovalConfirm').addEventListener('click', () =>
      this.approveRequest(request, availableCents));
  }

  async approveRequest(request, availableCents) {
    const input = document.getElementById('tuitionApprovedAmount');
    const confirmButton = document.getElementById('tuitionApprovalConfirm');
    if (!input || !confirmButton) return;
    const amountUsd = Number(input.value);
    const amountCents = Math.round(amountUsd * 100);
    const errorElement = document.getElementById('tuitionApprovalError');
    if (!Number.isFinite(amountUsd) || amountCents < 1 || amountCents > availableCents
      || Math.abs(amountUsd - amountCents / 100) > 1e-7) {
      if (errorElement) errorElement.textContent = t('tuitionIncome.amountInvalid');
      return;
    }

    confirmButton.disabled = true;
    try {
      await api.approveTuitionPayment(request._id, amountCents / 100);
      this.modal.close();
      toast.success(t('tuitionIncome.approveSuccess'));
      await this.loadData();
    } catch (error) {
      console.error('Failed to approve tuition payment:', error);
      if (errorElement) errorElement.textContent = error.data?.error || t('messages.error');
      if (confirmButton.isConnected) confirmButton.disabled = false;
    }
  }

  async rejectRequest(request) {
    const confirmed = await confirmDialog(
      t('tuitionIncome.rejectConfirm'),
      { title: t('tuitionIncome.reject'), okText: t('tuitionIncome.reject'), danger: true }
    );
    if (!confirmed) return;
    try {
      await api.rejectTuitionPayment(request._id);
      toast.success(t('tuitionIncome.rejectSuccess'));
      await this.loadData();
    } catch (error) {
      console.error('Failed to reject tuition payment:', error);
      toast.error(error.data?.error || t('messages.error'));
    }
  }

  destroy() {
    this.abortController?.abort();
    this.modal?.close();
  }
}
