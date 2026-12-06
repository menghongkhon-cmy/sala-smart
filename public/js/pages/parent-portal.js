/**
 * Parent Portal
 */

import { app, t } from '../app.js';
import { api } from '../api.js';
import { toast } from '../components/toast.js';
import { Badge } from '../components/badge.js';
import { Modal } from '../components/modal.js';

export default class ParentPortalPage {
  constructor() {
    this.data = {
      students: [],
      attendance: [],
      absenceNotifications: [],
      invoices: [],
      payments: [],
      paymentRequests: [],
      storeCharges: [],
      familyAttendance: [],
    };
    this.modal = null;
    this.container = null;
    this.receiptPreviewUrl = null;
    this.paymentSubmitting = false;
  }

  async render(container) {
    this.container = container;
    this.modal = new Modal();
    container.innerHTML = `<section class="page"><p>${t('common.loading')}</p></section>`;
    try {
      await this.loadData();
      container.innerHTML = this.getHTML();
      this.bindEvents(container);
    } catch (error) {
      console.error('Failed to load parent portal:', error);
      toast.error(t('parentPortal.loadFailed'));
      container.innerHTML = `<section class="page"><p class="text-muted">${escapeHtml(t('parentPortal.loadFailed'))}</p></section>`;
    }
  }

  async loadData() {
    const [portal, familyAttendance, storeCharges] = await Promise.all([
      api.getParentPortal(),
      api.getParentAttendance(),
      api.getParentStoreCharges(),
    ]);
    this.data = { ...portal, familyAttendance, storeCharges };
  }

  bindEvents(container) {
    container.querySelectorAll('[data-parent-pay-invoice]').forEach(button => {
      button.addEventListener('click', () => {
        const invoice = this.data.invoices.find(item => item._id === button.dataset.parentPayInvoice);
        if (invoice) this.openPaymentModal(invoice);
      });
    });
    container.querySelectorAll('[data-parent-pay-charge]').forEach(button => {
      button.addEventListener('click', () => {
        const charge = (this.data.storeCharges || []).find(item => item._id === button.dataset.parentPayCharge);
        if (charge) this.openPaymentModal(charge, true);
      });
    });
    container.querySelectorAll('[data-print-payment]').forEach(button => {
      button.addEventListener('click', () => {
        const payment = this.data.payments.find(item => item._id === button.dataset.printPayment);
        if (payment) this.openPaymentReceipt(payment);
      });
    });
  }

  getHTML() {
    const students = this.data.students || [];
    const attendance = this.data.attendance || [];
    const absences = this.data.absenceNotifications || [];
    const notifications = this.data.notifications || [];
    const invoices = this.data.invoices || [];
    const payments = this.data.payments || [];
    const paymentRequests = this.data.paymentRequests || [];
    const storeCharges = this.data.storeCharges || [];
    const familyAttendance = this.data.familyAttendance || [];

    return `
      <section class="page">
        <header class="page-header">
          <h1>${t('parentPortal.title')}</h1>
        </header>

        <section class="card">
          <div class="card-header"><h2 class="card-title">${t('parentPortal.linkedChildren')}</h2></div>
          <div class="card-body">
            ${students.length ? `
              <div class="kpi-grid">
                ${students.map(student => `
                  <article class="card">
                    <div class="card-body">
                      <strong>${escapeHtml(student.nameKh)}</strong>
                      <p>${escapeHtml(student.nameEn || student.code)}</p>
                      <p>${escapeHtml(student.classId?.name || '—')}</p>
                    </div>
                  </article>
                `).join('')}
              </div>
            ` : `<p class="text-muted">${t('parentPortal.noChildren')}</p>`}
          </div>
        </section>

        <section class="card">
          ${this.renderFamilyAttendanceSection(familyAttendance)}
        </section>

        <section class="card">
          <div class="card-header"><h2 class="card-title">${t('parentPortal.absenceNotifications')}</h2></div>
          <div class="card-body">
            ${absences.length
              ? this.renderNotificationBanner(absences, notifications)
              : `<p class="text-muted">${t('parentPortal.noNewAlerts')}</p>`}
          </div>
        </section>

        <section class="card">
          <div class="card-header"><h2 class="card-title">${t('parentPortal.attendanceHistory')}</h2></div>
          <div class="card-body">
            ${attendance.length ? this.renderAttendanceTable(attendance) : `<p class="text-muted">${t('parentPortal.noAttendance')}</p>`}
          </div>
        </section>

        <section class="card">
          <div class="card-header"><h2 class="card-title">${t('parentPortal.tuitionHistory')}</h2></div>
          <div class="card-body">
            <h3>${t('parentPortal.invoices')}</h3>
            ${invoices.length ? this.renderInvoicesTable(invoices) : `<p class="text-muted">${t('parentPortal.noInvoices')}</p>`}
            <h3>${t('parentPortal.payments')}</h3>
            ${payments.length ? this.renderPaymentsTable(payments) : `<p class="text-muted">${t('parentPortal.noPayments')}</p>`}
            <h3>${t('parentPortal.paymentRequest')}</h3>
            ${paymentRequests.length
              ? this.renderPaymentRequestsTable(paymentRequests)
              : `<p class="text-muted">${t('parentPortal.noPaymentRequests')}</p>`}
          </div>
        </section>

        <section class="card">
          <div class="card-header">
            <h2 class="card-title">${t('storeCharges.parentSectionTitle')}</h2>
          </div>
          <div class="card-body">
            ${storeCharges.length
              ? this.renderStoreChargesTable(storeCharges)
              : `<p class="text-muted">${t('storeCharges.noParentCharges')}</p>`}
          </div>
        </section>
      </section>
    `;
  }

  renderNotificationBanner(records, notifications) {
    const notificationByAttendance = new Map(
      notifications.map(notification => [String(notification.attendanceId), notification])
    );

    return `
      <div class="parent-alert-banner" role="status">
        <h3>${t('parentPortal.newAttendanceAlerts')}</h3>
        <ul class="parent-alert-list">
          ${records.map(record => {
            const notification = notificationByAttendance.get(String(record._id));
            return `
              <li>
                <strong>${escapeHtml(record.studentId?.nameKh || record.studentId?.code || '—')}</strong>
                ${Badge.renderAttendanceStatus(record.status === 'permission' ? 'excused' : record.status)}
                <span>${escapeHtml(app.formatShortDate(record.date))}</span>
                ${(notification?.message || record.teacherNote || record.note)
                  ? `<p>${escapeHtml(notification?.message || record.teacherNote || record.note)}</p>`
                  : ''}
              </li>
            `;
          }).join('')}
        </ul>
      </div>
    `;
  }

  renderAttendanceTable(records) {
    return `
      <div class="table-wrapper table-responsive">
        <table class="table">
          <thead>
            <tr>
              <th>${t('parentPortal.student')}</th>
              <th>${t('parentPortal.class')}</th>
              <th>${t('parentPortal.date')}</th>
              <th>${t('parentPortal.status')}</th>
              <th>${t('parentPortal.teacherNote')}</th>
              <th>${t('parentPortal.recordedBy')}</th>
              <th>${t('parentPortal.notifiedAt')}</th>
              <th>${t('parentPortal.notifiedBy')}</th>
            </tr>
          </thead>
          <tbody>
            ${records.map(record => `
              <tr>
                <td>${escapeHtml(record.studentId?.nameKh || record.studentId?.code || '—')}</td>
                <td>${escapeHtml(record.classId?.name || '—')}</td>
                <td>${escapeHtml(app.formatShortDate(record.date))}</td>
                <td>${Badge.renderAttendanceStatus(record.status === 'permission' ? 'excused' : record.status)}</td>
                <td>${escapeHtml(record.teacherNote || record.note || '—')}</td>
                <td>${escapeHtml(record.recordedBy?.name || record.markedBy?.name || '—')}</td>
                <td>${record.sentToParentsAt || record.sentAt || record.notifiedAt ? escapeHtml(app.formatShortDate(record.sentToParentsAt || record.sentAt || record.notifiedAt)) : '—'}</td>
                <td>${escapeHtml(record.notifiedBy?.name || record.recordedBy?.name || record.markedBy?.name || '—')}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  renderFamilyAttendanceSection(records) {
    const counts = records.reduce((summary, record) => {
      const status = record.status === 'permission' ? 'excused' : record.status;
      if (Object.prototype.hasOwnProperty.call(summary, status)) summary[status]++;
      return summary;
    }, { present: 0, late: 0, excused: 0, absent: 0 });

    const recentCutoff = new Date();
    recentCutoff.setDate(recentCutoff.getDate() - 7);
    const recentCutoffDate = [
      recentCutoff.getFullYear(),
      String(recentCutoff.getMonth() + 1).padStart(2, '0'),
      String(recentCutoff.getDate()).padStart(2, '0'),
    ].join('-');
    const recentAlerts = records.filter(record =>
      record.date >= recentCutoffDate && ['absent', 'excused', 'permission'].includes(record.status)
    );

    return `
      <div class="card-header">
        <h2 class="card-title">${t('parentPortal.teacherAttendance')}</h2>
      </div>
      <div class="card-body">
        <div class="kpi-grid">
          ${[
            ['present', t('parentPortal.totalPresent')],
            ['late', t('attendance.late')],
            ['excused', t('parentPortal.totalExcused')],
            ['absent', t('parentPortal.totalAbsent')],
          ].map(([status, label]) => `
            <article class="card">
              <div class="card-body">
                <strong class="stat-value">${counts[status]}</strong>
                <p>${label}</p>
              </div>
            </article>
          `).join('')}
        </div>
        ${recentAlerts.length ? `
          <div class="parent-alert-banner" role="alert">
            <h3>${t('parentPortal.recentFamilyAlerts')}</h3>
            <ul class="parent-alert-list">
              ${recentAlerts.map(record => `
                <li>
                  <strong>${escapeHtml(record.studentId?.nameKh || record.studentId?.code || '—')}</strong>
                  ${Badge.renderAttendanceStatus(record.status === 'permission' ? 'excused' : record.status)}
                  <span>${escapeHtml(app.formatShortDate(record.date))}</span>
                  ${(record.teacherNote || record.note) ? `<p>${escapeHtml(record.teacherNote || record.note)}</p>` : ''}
                </li>
              `).join('')}
            </ul>
          </div>
        ` : ''}
        ${records.length
          ? this.renderFamilyAttendanceTable(records)
          : `<p class="text-muted">${t('parentPortal.noFamilyAttendance')}</p>`}
      </div>
    `;
  }

  renderFamilyAttendanceTable(records) {
    return `
      <div class="table-wrapper table-responsive">
        <table class="table">
          <thead>
            <tr>
              <th>${t('parentPortal.date')}</th>
              <th>${t('parentPortal.student')}</th>
              <th>${t('parentPortal.class')}</th>
              <th>${t('parentPortal.status')}</th>
              <th>${t('parentPortal.teacherNote')}</th>
            </tr>
          </thead>
          <tbody>
            ${records.map(record => `
              <tr>
                <td>${escapeHtml(app.formatShortDate(record.date))}</td>
                <td>${escapeHtml(record.studentId?.nameKh || record.studentId?.code || '—')}</td>
                <td>${escapeHtml(record.classId?.name || '—')}</td>
                <td>${Badge.renderAttendanceStatus(record.status === 'permission' ? 'excused' : record.status)}</td>
                <td>${escapeHtml(record.teacherNote || record.note || '—')}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  openPaymentModal(invoice, isStoreCharge = false) {
    const remainingCents = isStoreCharge
      ? Math.round(Number(invoice.remainingAmountUsd || 0) * 100)
      : Number.isFinite(Number(invoice.remainingCents))
        ? Number(invoice.remainingCents)
        : Number.isFinite(Number(invoice.remainingBalance))
          ? Math.round(Number(invoice.remainingBalance) * 100)
          : Math.max(
            0,
            invoice.amountCents - (invoice.discountCents || 0) - (invoice.paidCents || 0)
          );
    if (remainingCents <= 0) return;
    const availableCents = isStoreCharge
      ? Math.round(Number(invoice.availableAmountUsd ?? invoice.remainingAmountUsd) * 100)
      : invoice.availableCents ?? remainingCents;
    if (availableCents <= 0) {
      toast.info(t('parentPortal.payPending'));
      return;
    }
    const description = isStoreCharge
      ? `${invoice.itemNameKm} / ${invoice.itemNameEn}`
      : invoice.month;
    const pendingCents = isStoreCharge
      ? Math.round(Number(invoice.pendingAmountUsd || 0) * 100)
      : invoice.pendingPaymentCents || 0;

    this.modal.open({
      title: t('parentPortal.paySchoolFees'),
      content: `
        <form id="parentPaymentForm" novalidate>
          <div class="checkout-step-heading"><strong>${t('parentPortal.checkoutStep', { step: 1 })}:</strong> ${t('parentPortal.chooseAmountAndMethod')}</div>
          <div class="form-group">
            <label>${t('parentPortal.student')}</label>
            <p class="form-static">${escapeHtml(invoice.studentId?.nameKh || invoice.studentId?.code || '—')}</p>
          </div>
          <div class="form-group">
            <label>${isStoreCharge ? t('storeCharges.item') : t('parentPortal.month')}</label>
            <p class="form-static">${escapeHtml(description)}</p>
          </div>
          <div class="form-group">
            <label>${t('parentPortal.balance')}</label>
            <p class="form-static text-danger font-semibold">${app.formatCurrency(remainingCents)}</p>
            ${pendingCents ? `
              <p class="help-text">${t('parentPortal.payPending')}: ${app.formatCurrency(pendingCents)}</p>
            ` : ''}
          </div>
          <div class="form-group">
            <label for="parentPaymentAmount">${t('parentPortal.paymentAmount')} <span class="required">*</span></label>
            <input
              type="number"
              id="parentPaymentAmount"
              name="amountUsd"
              required
              min="0.01"
              max="${(availableCents / 100).toFixed(2)}"
              step="0.01"
              value="${(availableCents / 100).toFixed(2)}"
            >
            <span class="help-text">${t('common.currencyName')}</span>
          </div>
          <div class="form-group">
            <label for="parentPaymentMethod">${t('parentPortal.method')} <span class="required">*</span></label>
            <select id="parentPaymentMethod" name="method" required>
              <option value="qr">${t('parentPortal.khqr')}</option>
              <option value="bank">${t('parentPortal.bankTransfer')}</option>
            </select>
          </div>
          <div class="checkout-step-heading"><strong>${t('parentPortal.checkoutStep', { step: 2 })}:</strong> ${t('parentPortal.paymentInstructions')}</div>
          <section id="parentPaymentInstructions" class="payment-instructions" aria-live="polite"></section>
          <div class="checkout-step-heading"><strong>${t('parentPortal.checkoutStep', { step: 3 })}:</strong> ${t('parentPortal.transactionReference')}</div>
          <div class="form-group">
            <label for="parentPaymentReference">${t('parentPortal.transactionReference')} <span class="required">*</span></label>
            <input type="text" id="parentPaymentReference" name="transactionReference" required minlength="3" maxlength="120" autocomplete="off">
          </div>
          <div class="form-group">
            <label for="parentPaymentReceipt">${t('parentPortal.paymentReceipt')} <span class="required">*</span></label>
            <label class="payment-receipt-dropzone" for="parentPaymentReceipt" id="parentPaymentReceiptDropzone">
              <input
                type="file"
                id="parentPaymentReceipt"
                name="receipt"
                accept="image/png,image/jpeg,image/webp"
                required
                hidden
              >
              <span class="payment-receipt-prompt">${t('parentPortal.receiptUploadPrompt')}</span>
              <span class="payment-receipt-help">${t('parentPortal.receiptUploadHelp')}</span>
            </label>
            <div class="payment-receipt-preview" id="parentPaymentReceiptPreview" hidden>
              <img alt="${t('parentPortal.receiptPreviewAlt')}">
              <div class="payment-receipt-preview-actions">
                <span class="payment-receipt-file-name"></span>
                <button type="button" class="btn btn-secondary btn-sm" id="parentPaymentReceiptClear">${t('parentPortal.replaceReceipt')}</button>
              </div>
            </div>
          </div>
          <div id="parentPaymentError" class="error-message"></div>
        </form>
      `,
      footer: `
        <button type="button" class="btn btn-secondary" id="parentPaymentCancel">${t('common.cancel')}</button>
        <button type="button" class="btn btn-primary" id="parentPaymentSubmit">${t('parentPortal.submitPaymentRequest')}</button>
      `,
    });

    document.getElementById('parentPaymentCancel').addEventListener('click', () => this.modal.close());
    document.getElementById('parentPaymentSubmit').addEventListener('click', () =>
      this.saveParentPayment(invoice, availableCents, isStoreCharge));
    document.getElementById('parentPaymentForm').addEventListener('submit', event => {
      event.preventDefault();
      this.saveParentPayment(invoice, availableCents, isStoreCharge);
    });
    document.getElementById('parentPaymentMethod').addEventListener('change', () => this.renderPaymentInstructions());
    document.getElementById('parentPaymentAmount').addEventListener('input', () => {
      clearTimeout(this.qrDebounce);
      this.qrDebounce = setTimeout(() => this.renderPaymentInstructions(), 250);
    });
    document.getElementById('parentPaymentInstructions').addEventListener('click', event => {
      const copyButton = event.target.closest('[data-copy-value]');
      if (copyButton) this.copyBankDetails(copyButton.dataset.copyValue);
    });
    document.getElementById('parentPaymentReceipt').addEventListener('change', event => {
      this.previewPaymentReceipt(event.target.files?.[0] || null);
    });
    document.getElementById('parentPaymentReceiptClear').addEventListener('click', () => {
      const input = document.getElementById('parentPaymentReceipt');
      input.value = '';
      this.previewPaymentReceipt(null);
      input.click();
    });
    this.renderPaymentInstructions();
  }

  async saveParentPayment(invoice, availableCents, isStoreCharge = false) {
    if (this.paymentSubmitting) return;
    const form = document.getElementById('parentPaymentForm');
    const errorDiv = document.getElementById('parentPaymentError');
    const payButton = document.getElementById('parentPaymentSubmit');
    const formData = new FormData(form);
    const amount = Number(formData.get('amountUsd'));
    const amountCents = Math.round(amount * 100);
    const transactionReference = String(formData.get('transactionReference') || '').trim();

    if (
      !Number.isFinite(amount)
      || Math.abs(amount * 100 - amountCents) > 1e-7
      || amountCents <= 0
      || amountCents > availableCents
    ) {
      errorDiv.textContent = t('parentPortal.invalidPaymentAmount');
      return;
    }
    if (transactionReference.length < 3) {
      errorDiv.textContent = t('parentPortal.transactionReferenceRequired');
      return;
    }
    const receipt = formData.get('receipt');
    if (!(receipt instanceof File) || receipt.size === 0) {
      errorDiv.textContent = t('parentPortal.receiptRequired');
      return;
    }
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(receipt.type)) {
      errorDiv.textContent = t('parentPortal.receiptInvalidType');
      return;
    }
    if (receipt.size > 5 * 1024 * 1024) {
      errorDiv.textContent = t('parentPortal.receiptTooLarge');
      return;
    }

    this.paymentSubmitting = true;
    payButton.classList.add('loading');
    payButton.disabled = true;
    payButton.textContent = t('parentPortal.aiCheckingReceipt');
    errorDiv.textContent = '';
    try {
      const paymentData = new FormData();
      paymentData.append(isStoreCharge ? 'chargeId' : 'invoiceId', invoice._id);
      paymentData.append('amountUsd', amount.toFixed(2));
      paymentData.append('method', String(formData.get('method') || ''));
      paymentData.append('transactionReference', transactionReference);
      paymentData.append('receipt', receipt);
      const result = await api.payParentInvoice(paymentData);
      this.paymentSubmitting = false;
      this.clearReceiptPreviewUrl();
      this.modal.close();
      this.modal.open({
        title: t('parentPortal.paymentRequestSubmitted'),
        content: `
          <div class="payment-request-confirmation">
            <p class="text-warning">${t('parentPortal.paymentRequestPending')}</p>
            ${renderAiVerificationBadge(result.paymentRequest?.aiVerification)}
            <p><strong>${t('parentPortal.requestNumber')}:</strong> ${escapeHtml(result.paymentRequest.requestNo)}</p>
            ${isStoreCharge ? `<p><strong>${t('storeCharges.item')}:</strong> ${escapeHtml(`${invoice.itemNameKm} / ${invoice.itemNameEn}`)}</p>` : ''}
            <p><strong>${t('parentPortal.student')}:</strong> ${escapeHtml(invoice.studentId?.nameKh || invoice.studentId?.code || '—')}</p>
            <p><strong>${t('parentPortal.amount')}:</strong> ${app.formatCurrency(amountCents)}</p>
            <p><strong>${t('parentPortal.transactionId')}:</strong> ${escapeHtml(transactionReference)}</p>
          </div>
        `,
        footer: `<button type="button" class="btn btn-primary" id="parentPaymentDone">${t('common.close')}</button>`,
      });
      document.getElementById('parentPaymentDone').addEventListener('click', () => this.modal.close());
    } catch (error) {
      errorDiv.textContent = error.data?.error || t('messages.error');
      payButton.classList.remove('loading');
      payButton.disabled = false;
      payButton.textContent = t('parentPortal.submitPaymentRequest');
      this.paymentSubmitting = false;
      return;
    }

    toast.success(t('parentPortal.paymentRequestSubmitted'));

    try {
      await this.loadData();
      this.container.innerHTML = this.getHTML();
      this.bindEvents(this.container);
    } catch (error) {
      console.error('Failed to refresh parent portal after payment:', error);
      toast.error(t('parentPortal.loadFailed'));
    }
  }

  renderPaymentInstructions() {
    const panel = document.getElementById('parentPaymentInstructions');
    const method = document.getElementById('parentPaymentMethod')?.value;
    const amount = Number(document.getElementById('parentPaymentAmount')?.value);
    const amountCents = Math.round(amount * 100);
    if (!panel) return;

    if (method === 'bank') {
      panel.innerHTML = `
        <div class="bank-details-card">
          <h3>${t('parentPortal.bankTransferDetails')}</h3>
          ${[
            [t('parentPortal.abaBank'), '001 234 567'],
            [t('parentPortal.acledaBank'), '012 987 654'],
          ].map(([bank, account]) => `
            <div class="bank-detail-row">
              <div><strong>${bank}</strong><br><span>${t('parentPortal.bankAccountName')}: ${t('parentPortal.merchantName')}</span><br><code>${account}</code></div>
              <button type="button" class="btn btn-secondary btn-sm" data-copy-value="${account}">${t('parentPortal.copy')}</button>
            </div>
          `).join('')}
        </div>
      `;
      return;
    }

    if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
      panel.innerHTML = `<p class="help-text">${t('parentPortal.invalidPaymentAmount')}</p>`;
      return;
    }

    if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
      panel.innerHTML = `<p class="help-text">${t('parentPortal.invalidPaymentAmount')}</p>`;
      return;
    }

    const khr = Math.round((amountCents / 100) * 4100);
    panel.innerHTML = `
      <div class="khqr-card">
        <strong>${t('parentPortal.merchantName')}</strong>
        <img class="school-payment-qr" src="/images/school-payment-qr.jpeg" alt="${t('parentPortal.khqr')}">
        <p>${t('parentPortal.usdAmount')}: <strong>${app.formatCurrency(amountCents)}</strong></p>
        <p>${t('parentPortal.khrAmount')}: <strong>៛${new Intl.NumberFormat().format(khr)}</strong></p>
        <p class="help-text">${t('parentPortal.exchangeRate')}</p>
        <p class="help-text">${t('parentPortal.qrReferenceOnly')}</p>
      </div>
    `;
  }

  async copyBankDetails(value) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(t('parentPortal.copied'));
    } catch (error) {
      console.error('Failed to copy bank details:', error);
      toast.error(t('messages.error'));
    }
  }

  openPaymentReceipt(payment) {
    const methodLabel = payment.method === 'qr' ? t('parentPortal.khqr') : t('parentPortal.bankTransfer');
    this.modal.open({
      title: `${t('print.receipt')} ${payment.receiptNo || ''}`,
      content: `
        <article class="receipt-print">
          <h2>${t('print.schoolName')}</h2>
          <h3>${t('print.receipt')}</h3>
          <p><strong>${t('print.receiptNumber')}:</strong> ${escapeHtml(payment.receiptNo || '—')}</p>
          <p><strong>${t('print.student')}:</strong> ${escapeHtml(payment.studentId?.nameKh || payment.studentId?.nameEn || '—')}</p>
          <p><strong>${t('print.month')}:</strong> ${escapeHtml(
            payment.invoiceId?.month || payment.studentFeeChargeId?.itemNameKm || '—'
          )}</p>
          <p><strong>${t('print.amountPaid')}:</strong> ${app.formatCurrency(payment.amountCents)}</p>
          <p><strong>${t('print.paymentMethod')}:</strong> ${methodLabel}</p>
          <p><strong>${t('parentPortal.transactionId')}:</strong> ${escapeHtml(payment.transactionReference || payment.note || '—')}</p>
          <p><strong>${t('print.date')}:</strong> ${escapeHtml(new Date(payment.paidAt).toLocaleString())}</p>
          <p>${t('print.thankYou')}</p>
        </article>
      `,
      footer: `
        <button type="button" class="btn btn-secondary" id="paymentReceiptClose">${t('common.close')}</button>
        <button type="button" class="btn btn-primary" id="paymentReceiptPrint">${t('parentPortal.printReceipt')}</button>
      `,
    });
    document.getElementById('paymentReceiptClose').addEventListener('click', () => this.modal.close());
    document.getElementById('paymentReceiptPrint').addEventListener('click', printReceipt);
  }

  renderPaymentRequestsTable(requests) {
    return `
      <div class="table-wrapper table-responsive">
        <table class="table">
          <thead><tr>
            <th>${t('parentPortal.requestNumber')}</th>
            <th>${t('parentPortal.student')}</th>
            <th>${t('parentPortal.month')}</th>
            <th>${t('parentPortal.amount')}</th>
            <th>${t('parentPortal.transactionId')}</th>
            <th>${t('parentPortal.status')}</th>
          </tr></thead>
          <tbody>${requests.map(request => `
            <tr>
              <td>${escapeHtml(request.requestNo)}</td>
              <td>${escapeHtml(request.studentId?.nameKh || request.studentId?.code || '—')}</td>
              <td>${escapeHtml(request.invoiceId?.month || request.studentFeeChargeId?.itemNameKm || '—')}</td>
              <td>${app.formatCurrency(request.amountCents)}</td>
              <td>${escapeHtml(request.transactionReference)}</td>
              <td>
                <span class="badge ${request.status === 'confirmed' ? 'badge-success' : request.status === 'rejected' ? 'badge-danger' : 'badge-warning'}">${t(`parentPortal.${request.status}`)}</span>
                ${renderAiVerificationBadge(request.aiVerification)}
                ${request.receiptUrl ? `<a class="payment-receipt-link" href="${escapeHtml(request.receiptUrl)}" target="_blank" rel="noopener noreferrer">${t('parentPortal.viewReceipt')}</a>` : ''}
              </td>
            </tr>
          `).join('')}</tbody>
        </table>
      </div>
    `;
  }

  renderInvoicesTable(invoices) {
    return `
      <div class="table-wrapper table-responsive">
        <table class="table">
          <thead>
            <tr>
              <th>${t('parentPortal.student')}</th>
              <th>${t('parentPortal.month')}</th>
              <th>${t('parentPortal.amount')}</th>
              <th>${t('parentPortal.paid')}</th>
              <th>${t('parentPortal.balance')}</th>
              <th>${t('parentPortal.status')}</th>
              <th>${t('parentPortal.action')}</th>
            </tr>
          </thead>
          <tbody>
            ${invoices.map(invoice => {
              const balance = Number.isFinite(Number(invoice.remainingCents))
                ? Number(invoice.remainingCents)
                : Number.isFinite(Number(invoice.remainingBalance))
                  ? Math.round(Number(invoice.remainingBalance) * 100)
                  : Math.max(
                    0,
                    invoice.amountCents - (invoice.discountCents || 0) - (invoice.paidCents || 0)
                  );
              const status = invoice.status || (balance <= 0 ? 'paid' : invoice.paidCents > 0 ? 'partial' : 'unpaid');
              const paidCents = Math.round(
                Number(invoice.paidAmount ?? (invoice.paidCents || 0) / 100) * 100
              );
              return `
                <tr>
                  <td>${escapeHtml(invoice.studentId?.nameKh || invoice.studentId?.code || '—')}</td>
                  <td>${escapeHtml(invoice.month)}</td>
                  <td>${app.formatCurrency(invoice.amountCents - (invoice.discountCents || 0))}</td>
                  <td>${app.formatCurrency(paidCents)}</td>
                  <td>${app.formatCurrency(balance)}</td>
                  <td>${status === 'partial'
                    ? `<span class="badge badge-warning">${t('parentPortal.partial')}</span>`
                    : Badge.render(status)}</td>
                  <td>${balance > 0 ? `
                    <button
                      type="button"
                      class="btn btn-primary btn-sm"
                      data-parent-pay-invoice="${escapeHtml(invoice._id)}"
                    >${t('parentPortal.payNow')}</button>
                  ` : '—'}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  renderStoreChargesTable(charges) {
    return `
      <div class="table-wrapper table-responsive">
        <table class="table">
          <thead><tr>
            <th>${t('storeCharges.item')}</th>
            <th>${t('parentPortal.student')}</th>
            <th>${t('storeCharges.quantity')}</th>
            <th>${t('storeCharges.total')}</th>
            <th>${t('parentPortal.paid')}</th>
            <th>${t('parentPortal.balance')}</th>
            <th>${t('parentPortal.status')}</th>
            <th>${t('parentPortal.action')}</th>
          </tr></thead>
          <tbody>
            ${charges.map(charge => {
              const totalCents = Math.round(Number(charge.totalAmountUsd || 0) * 100);
              const paidCents = Math.round(Number(charge.paidAmountUsd || 0) * 100);
              const remainingCents = Math.round(Number(charge.remainingAmountUsd || 0) * 100);
              return `
                <tr>
                  <td>${escapeHtml(charge.itemNameKm)} / ${escapeHtml(charge.itemNameEn)}</td>
                  <td>${escapeHtml(charge.studentId?.nameKh || charge.studentId?.code || '—')}</td>
                  <td>${escapeHtml(charge.quantity)}</td>
                  <td>${app.formatCurrency(totalCents)}</td>
                  <td>${app.formatCurrency(paidCents)}</td>
                  <td>${app.formatCurrency(remainingCents)}</td>
                  <td>${charge.status === 'partial'
                    ? `<span class="badge badge-warning">${t('parentPortal.partial')}</span>`
                    : Badge.render(charge.status)}</td>
                  <td>${remainingCents > 0 ? `
                    <button type="button" class="btn btn-primary btn-sm"
                      data-parent-pay-charge="${escapeHtml(charge._id)}">${t('parentPortal.payNow')}</button>
                  ` : '—'}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  renderPaymentsTable(payments) {
    return `
      <div class="table-wrapper table-responsive">
        <table class="table">
          <thead>
            <tr>
              <th>${t('parentPortal.student')}</th>
              <th>${t('parentPortal.receipt')}</th>
              <th>${t('parentPortal.month')}</th>
              <th>${t('parentPortal.date')}</th>
              <th>${t('parentPortal.amount')}</th>
              <th>${t('parentPortal.method')}</th>
              <th>${t('common.actions')}</th>
            </tr>
          </thead>
          <tbody>
            ${payments.map(payment => `
              <tr>
                <td>${escapeHtml(payment.studentId?.nameKh || payment.studentId?.code || '—')}</td>
                <td>${escapeHtml(payment.receiptNo)}</td>
                <td>${escapeHtml(payment.invoiceId?.month || payment.studentFeeChargeId?.itemNameKm || '—')}</td>
                <td>${escapeHtml(app.formatShortDate(payment.paidAt))}</td>
                <td>${app.formatCurrency(payment.amountCents)}</td>
                <td>${Badge.renderPaymentMethod(payment.method)}</td>
                <td>
                  ${renderAiVerificationBadge(payment.aiVerification)}
                  ${payment.receiptUrl ? `<a class="payment-receipt-link" href="${escapeHtml(payment.receiptUrl)}" target="_blank" rel="noopener noreferrer">${t('parentPortal.viewReceipt')}</a>` : ''}
                  <button type="button" class="btn btn-secondary btn-sm" data-print-payment="${escapeHtml(payment._id)}">${t('parentPortal.printReceipt')}</button>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  destroy() {
    clearTimeout(this.qrDebounce);
    this.clearReceiptPreviewUrl();
    this.modal?.close();
  }

  previewPaymentReceipt(file) {
    const preview = document.getElementById('parentPaymentReceiptPreview');
    const dropzone = document.getElementById('parentPaymentReceiptDropzone');
    if (!preview || !dropzone) return;

    this.clearReceiptPreviewUrl();
    if (!file) {
      preview.hidden = true;
      dropzone.hidden = false;
      return;
    }

    this.receiptPreviewUrl = URL.createObjectURL(file);
    preview.querySelector('img').src = this.receiptPreviewUrl;
    preview.querySelector('.payment-receipt-file-name').textContent = file.name;
    preview.hidden = false;
    dropzone.hidden = true;
  }

  clearReceiptPreviewUrl() {
    if (this.receiptPreviewUrl) {
      URL.revokeObjectURL(this.receiptPreviewUrl);
      this.receiptPreviewUrl = null;
    }
  }
}

function escapeHtml(value) {
  const element = document.createElement('div');
  element.textContent = value == null ? '' : String(value);
  return element.innerHTML;
}

function renderAiVerificationBadge(verification) {
  if (!verification) return '';
  return verification.verified
    ? `<span class="badge badge-success payment-ai-badge">${t('parentPortal.aiVerified')}</span>`
    : `<span class="badge badge-warning payment-ai-badge">${t('parentPortal.aiManualReview')}</span>`;
}

function printReceipt() {
  document.body.classList.add('printing-receipt');
  window.print();
  document.body.classList.remove('printing-receipt');
}
