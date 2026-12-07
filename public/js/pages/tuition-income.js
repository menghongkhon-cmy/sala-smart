import { app, t } from '../app.js';
import { api } from '../api.js';
import { toast } from '../components/toast.js';
import { Modal, confirmDialog } from '../components/modal.js';
import { getLanguage } from '../lang.js';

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

function formatDisplayName(rawName, englishName = '') {
  const name = String(rawName || '').trim();
  const english = String(englishName || '').trim();
  const englishMatch = name.match(/\(([^()]*)\)\s*$/);
  if (getLanguage() === 'en') {
    return english || englishMatch?.[1].trim() || name;
  }
  return englishMatch ? name.slice(0, englishMatch.index).trim() : name || english;
}

function formatStudentName(student) {
  if (student?.nameKh) return formatDisplayName(student.nameKh, student.nameEn);
  return formatDisplayName(student?.nameEn);
}

function formatDateOnly(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toISOString().slice(0, 10);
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
    this.classBreakdown = [];
    this.filter = 'all';
    this.search = '';
    this.month = '';
    this.classFilter = 'all';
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
      const result = await api.getTuitionIncomeOverview(this.month);
      this.summary = result.summary || this.summary;
      this.requests = result.requests || [];
      this.charges = result.storeCharges || [];
      this.classBreakdown = result.classBreakdown || [];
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

    this.container.addEventListener('change', event => {
      if (event.target.id === 'tuitionIncomeMonth') {
        this.month = event.target.value;
        this.loadData();
        return;
      }
      if (event.target.id === 'tuitionIncomeClass') {
        this.classFilter = event.target.value || 'all';
        this.renderPage();
      }
    }, { signal: this.abortController.signal });

    this.container.addEventListener('click', event => {
      const refreshButton = event.target.closest('[data-income-refresh]');
      if (refreshButton) {
        this.loadData();
        return;
      }

      const allMonthsButton = event.target.closest('[data-income-all-months]');
      if (allMonthsButton) {
        this.month = '';
        this.loadData();
        return;
      }

      const printAllButton = event.target.closest('[data-revenue-print-all]');
      if (printAllButton) {
        this.printAllClassRevenuePdf();
        return;
      }

      const printClassButton = event.target.closest('[data-revenue-print-class]');
      if (printClassButton) {
        this.printClassRevenuePdf(printClassButton.dataset.revenuePrintClass);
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
    const isKh = getLanguage() !== 'en';
    const visibleClasses = this.classFilter === 'all'
      ? this.classBreakdown
      : this.classBreakdown.filter(item => item.classId === this.classFilter);
    this.container.innerHTML = `
      <section class="page tuition-income-page">
        <header class="page-header">
          <h1>${t('tuitionIncome.title')}</h1>
          <button type="button" class="btn btn-secondary" data-income-refresh>${t('tuitionIncome.refresh')}</button>
        </header>

        <section class="card tuition-income-breakdown-controls">
          <div class="card-body">
            <div class="tuition-income-period-controls">
              <div class="form-group">
                <label for="tuitionIncomeMonth">ខែ / Month</label>
                <input id="tuitionIncomeMonth" class="form-control" type="month" value="${escapeHtml(this.month)}">
              </div>
              <button type="button" class="btn ${this.month ? 'btn-secondary' : 'btn-primary'}"
                data-income-all-months>គ្រប់ខែ / All Months</button>
              <div class="form-group">
                <label for="tuitionIncomeClass">ថ្នាក់រៀន / Class</label>
                <select id="tuitionIncomeClass" class="form-control">
                  <option value="all">គ្រប់ថ្នាក់ / All Classes</option>
                  ${this.classBreakdown.map(item => `
                    <option value="${escapeHtml(item.classId)}" ${item.classId === this.classFilter ? 'selected' : ''}>
                      ${escapeHtml(item.className)}
                    </option>
                  `).join('')}
                </select>
              </div>
            </div>
          </div>
        </section>

        <section class="card tuition-income-breakdown">
          <div class="card-header tuition-income-breakdown-header">
            <h2 class="card-title">«របាយការណ៍ចំណូលបែងចែកតាមថ្នាក់រៀន (Class-by-Class Revenue Breakdown)»</h2>
            <button type="button" class="btn btn-primary" data-revenue-print-all>
              បោះពុម្ព PDF សរុបគ្រប់ថ្នាក់ (Print All Classes PDF)
            </button>
          </div>
          <div class="table-wrapper table-responsive">
            <table class="table tuition-income-breakdown-table">
              <thead><tr>
                <th>ថ្នាក់រៀន (Class) &amp; គ្រូបន្ទុកថ្នាក់ (Homeroom Teacher)</th>
                <th>ថ្លៃសិក្សា (Tuition)</th>
                <th>ឯកសណ្ឋាន (Uniforms)</th>
                <th>សម្ភារៈសិក្សា (Materials)</th>
                <th>ថ្លៃប្រឡង (Exam Fees)</th>
                <th>ថ្នាក់បន្ថែម (Extra Classes)</th>
                <th>ចំណូលសរុប (Total Collected)</th>
                <th>នៅសល់ (Remaining)</th>
                <th>សកម្មភាព (Action)</th>
              </tr></thead>
              <tbody>
                ${visibleClasses.length ? visibleClasses.map(item => this.renderClassBreakdownRow(item)).join('') : `
                  <tr><td colspan="9" class="text-center text-muted">មិនមានទិន្នន័យ / No class revenue data</td></tr>
                `}
              </tbody>
            </table>
          </div>
        </section>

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
            <p class="stat-label">${t('storeCharges.otherFeeRevenue')}</p>
            <strong class="stat-value">${app.formatCurrency(
              Math.max(0, (this.summary.storeReceivedCents || 0) - (this.summary.extraClassReceivedCents || 0))
            )}</strong>
            <p class="text-muted">${t('parentPortal.balance')}: ${app.formatCurrency(
              Math.max(0, (this.summary.storeRemainingCents || 0) - (this.summary.extraClassRemainingCents || 0))
            )}</p>
          </div></article>
          <article class="card"><div class="card-body">
            <p class="stat-label">${t('extraClasses.revenue')}</p>
            <strong class="stat-value">${app.formatCurrency(this.summary.extraClassReceivedCents || 0)}</strong>
            <p class="text-muted">${t('parentPortal.balance')}: ${app.formatCurrency(this.summary.extraClassRemainingCents || 0)}</p>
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
          <div class="table-wrapper table-responsive tuition-income-request-wrapper">
            <table class="table tuition-income-table">
              <thead><tr>
                <th>${t('tuitionIncome.requestNo')}</th>
                <th>${isKh ? 'សិស្ស និងមាតាបិតា' : 'Student &amp; Parent'}</th>
                <th>${isKh ? 'ប្រភេទ និងមុខទំនិញ' : 'Category &amp; Item'}</th>
                <th>${isKh ? 'ទឹកប្រាក់' : 'Amount'}</th>
                <th>${isKh ? 'ស្ថានភាព និង AI' : 'Status &amp; AI'}</th>
                <th>${isKh ? 'វិក្កយបត្រ និងសកម្មភាព' : 'Receipt &amp; Actions'}</th>
              </tr></thead>
              <tbody>
                ${requests.length ? requests.map(request => this.renderRequestRow(request)).join('') : `
                  <tr>
                    <td colspan="6">
                      <div class="tuition-income-empty-state">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
                          <rect x="3" y="5" width="18" height="14" rx="2"></rect>
                          <path d="M3 9h18M7 15h3m8-3h-2a2 2 0 0 0 0 4h2v-4Z"></path>
                        </svg>
                        <strong>${isKh ? 'មិនមានសំណើបង់ប្រាក់ទេ' : 'No payment requests'}</strong>
                        <span>${isKh
                          ? 'សំណើបង់ប្រាក់របស់មាតាបិតានឹងបង្ហាញនៅទីនេះដោយស្វ័យប្រវត្តិ'
                          : 'Parent payment requests will appear here automatically.'}</span>
                      </div>
                    </td>
                  </tr>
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
    const classSelect = this.container.querySelector('#tuitionIncomeClass');
    if (classSelect) classSelect.value = this.classFilter;
  }

  formatRevenue(amount) {
    return app.formatCurrency(Math.round(Number(amount || 0) * 100));
  }

  renderClassBreakdownRow(item) {
    return `
      <tr>
        <td><strong>${escapeHtml(item.className || '—')}</strong><br>
          <span class="text-muted">${escapeHtml(formatDisplayName(item.teacherName) || '—')} · ${Number(item.studentCount || 0).toLocaleString()} students</span></td>
        <td>${this.renderRevenueCell(item.tuitionCollected, item.tuitionRemaining)}</td>
        <td>${this.renderRevenueCell(item.uniformCollected, item.uniformRemaining)}</td>
        <td>${this.renderRevenueCell(item.materialCollected, item.materialRemaining)}</td>
        <td>${this.renderRevenueCell(item.examCollected, item.examRemaining)}</td>
        <td>${this.renderRevenueCell(item.extraClassCollected, item.extraClassRemaining)}</td>
        <td><strong>${this.formatRevenue(item.totalCollected)}</strong></td>
        <td><strong>${this.formatRevenue(item.totalRemaining)}</strong></td>
        <td><button type="button" class="btn btn-secondary btn-sm"
          data-revenue-print-class="${escapeHtml(item.classId)}">បោះពុម្ព PDF (Print Class PDF)</button></td>
      </tr>
    `;
  }

  renderRevenueCell(collected, remaining) {
    return `<strong>${this.formatRevenue(collected)}</strong><br>
      <span class="text-muted">នៅសល់ / Remaining: ${this.formatRevenue(remaining)}</span>`;
  }

  printClassRevenuePdf(classId) {
    const classRevenue = this.classBreakdown.find(item => item.classId === classId);
    if (!classRevenue) {
      toast.error('Class revenue data is unavailable.');
      return;
    }
    this.openRevenuePrint([classRevenue]);
  }

  printAllClassRevenuePdf() {
    if (!this.classBreakdown.length) {
      toast.error('Class revenue data is unavailable.');
      return;
    }
    this.openRevenuePrint(this.classBreakdown);
  }

  openRevenuePrint(classes) {
    const period = this.month || 'គ្រប់ខែ / All Months';
    const reports = classes.map(item => {
      const sourceRows = [
        ['Tuition', item.tuitionCollected, item.tuitionRemaining],
        ['Uniforms', item.uniformCollected, item.uniformRemaining],
        ['Study Materials', item.materialCollected, item.materialRemaining],
        ['Exam Fees', item.examCollected, item.examRemaining],
        ['Extra Classes', item.extraClassCollected, item.extraClassRemaining],
      ];
      const transactions = item.transactions || [];
      return `
        <article class="revenue-report">
          <header class="school-header">
            <div class="school-brand">
              <img src="${window.location.origin}/images/sala-smart-logo.jpg" alt="Sala Smart" style="width: 54px; height: 54px; object-fit: cover; border-radius: 50%; border: 1.5px solid #D97706;">
              <div>
                <h1>${escapeHtml(t('print.schoolName'))}</h1>
                <h2>Sala Smart Revenue Statement</h2>
              </div>
            </div>
            <p>Class: <strong>${escapeHtml(item.className || '—')}</strong>
              &nbsp; | &nbsp; Homeroom Teacher: <strong>${escapeHtml(formatDisplayName(item.teacherName) || '—')}</strong></p>
            <p>Period: <strong>${escapeHtml(period)}</strong></p>
          </header>
          <section class="revenue-boxes">
            ${sourceRows.map(([label, collected, remaining]) => `
              <div class="revenue-box">
                <h3>${label}</h3>
                <p>Collected: <strong>${escapeHtml(this.formatRevenue(collected))}</strong></p>
                <p>Remaining: <strong>${escapeHtml(this.formatRevenue(remaining))}</strong></p>
              </div>
            `).join('')}
          </section>
          <p class="student-count">Students enrolled: ${Number(item.studentCount || 0).toLocaleString()}</p>
          <h3 class="transactions-title">Itemized Transactions</h3>
          <table class="transactions-table">
            <thead><tr>
              <th>Date</th><th>Student</th><th>Source / Description</th><th>Assigned By</th>
              <th>Paid</th><th>Remaining</th><th>Status</th>
            </tr></thead>
            <tbody>
              ${transactions.length ? transactions.map(transaction => `
                <tr>
                  <td>${escapeHtml(transaction.date ? new Date(transaction.date).toLocaleDateString() : '—')}</td>
                  <td>${escapeHtml(transaction.studentName || '—')}</td>
                  <td>${escapeHtml(transaction.sourceCategory === 'extra_class' ? 'Extra Class' : transaction.sourceCategory || '—')}<br>${escapeHtml(transaction.itemDescription || '—')}</td>
                  <td>${escapeHtml(transaction.assignedByTeacher || '—')}</td>
                  <td>${escapeHtml(this.formatRevenue(transaction.paidAmount))}</td>
                  <td>${escapeHtml(this.formatRevenue(transaction.remainingAmount))}</td>
                  <td>${escapeHtml(transaction.status || '—')}</td>
                </tr>
              `).join('') : '<tr><td colspan="7" class="empty-row">No transactions for this period</td></tr>'}
            </tbody>
          </table>
          <footer class="signatures">
            <div><strong>គណនេយ្យ / Accountant</strong><span>Signature &amp; Date</span></div>
            <div><strong>គ្រូបន្ទុកថ្នាក់ / Homeroom Teacher</strong><span>Signature &amp; Date</span></div>
            <div><strong>នាយកសាលា / Principal</strong><span>Signature &amp; Date</span></div>
          </footer>
        </article>
      `;
    }).join('');
    const printFrame = document.createElement('iframe');
    printFrame.setAttribute('title', 'Sala Smart Revenue Statement');
    printFrame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
    printFrame.srcdoc = `<!doctype html>
      <html lang="en"><head><meta charset="utf-8">
        <link rel="preconnect" href="https://fonts.googleapis.com">
        <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Noto+Sans+Khmer:wght@400;500;600;700&display=swap" rel="stylesheet">
        <style>
          @page { size: A4 portrait; margin: 12mm; }
          * { box-sizing: border-box; }
          body { color: #172033; font: 10pt Inter, "Noto Sans Khmer", sans-serif; margin: 0; }
          .revenue-report { min-height: 270mm; page-break-after: always; }
          .revenue-report:last-child { page-break-after: auto; }
          .school-header { border-bottom: 2px solid #163b72; margin-bottom: 16px; padding-bottom: 12px; text-align: center; }
          .school-brand { display: flex; align-items: center; justify-content: center; gap: 12px; }
          .school-header h1 { color: #163b72; font-size: 19pt; margin: 0 0 4px; }
          .school-header h2 { font-size: 14pt; margin: 0 0 10px; }
          .school-header p { margin: 4px 0; }
          .revenue-boxes { display: grid; grid-template-columns: repeat(2, 1fr); gap: 9px; }
          .revenue-box { border: 1px solid #b9c5d5; border-radius: 5px; padding: 9px 11px; }
          .revenue-box h3 { color: #163b72; font-size: 11pt; margin: 0 0 7px; }
          .revenue-box p { display: flex; justify-content: space-between; gap: 8px; margin: 4px 0; }
          .student-count { color: #526174; margin: 12px 0; }
          .transactions-title { font-size: 12pt; margin: 15px 0 7px; }
          .transactions-table { border-collapse: collapse; font-size: 8pt; width: 100%; }
          .transactions-table th, .transactions-table td { border: 1px solid #cbd3df; padding: 6px; text-align: left; vertical-align: top; }
          .transactions-table th { background: #edf2f8; }
          .empty-row { color: #687589; text-align: center !important; }
          .signatures { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px; margin-top: 40px; page-break-inside: avoid; }
          .signatures div { min-height: 68px; text-align: center; }
          .signatures span { border-top: 1px solid #667085; display: block; margin-top: 48px; padding-top: 5px; }
          @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
        </style>
      </head><body>${reports}</body></html>`;
    printFrame.onload = () => {
      const printWindow = printFrame.contentWindow;
      const cleanup = () => printFrame.remove();
      printWindow?.addEventListener('afterprint', cleanup, { once: true });
      printWindow?.focus();
      printWindow?.print();
      window.setTimeout(cleanup, 60000);
    };
    document.body.appendChild(printFrame);
  }

  renderRequestRow(request) {
    const status = request.status === 'confirmed' ? 'approved' : request.status;
    const aiVerified = request.aiVerification?.verified === true;
    const isKh = getLanguage() !== 'en';
    const amountCents = request.amountCents || 0;
    const totalCents = request.invoiceTotalCents || 0;
    const remainingCents = request.remainingAfterApprovalCents
      ?? Math.max(0, totalCents - amountCents);
    const isPending = request.status === 'pending';
    const isApproved = request.status === 'confirmed';
    const isRejected = request.status === 'rejected';
    const isStoreCharge = request.billingCategory !== 'tuition';
    const categoryLabels = isKh
      ? { tuition: 'ថ្លៃសិក្សា', uniform: 'ឯកសណ្ឋាន', material: 'សម្ភារៈសិក្សា', exam: 'ថ្លៃប្រឡង', extra_class: 'ថ្នាក់បន្ថែម' }
      : { tuition: 'Tuition', uniform: 'Uniform', material: 'Study materials', exam: 'Exam fee', extra_class: 'Extra class' };
    const categoryLabel = categoryLabels[request.billingCategory] || t(`storeCharges.${request.billingCategory}`);
    const itemName = formatDisplayName(request.billingItemNameKm, request.billingItemNameEn);
    const assignedByLabel = isKh ? 'កំណត់ដោយ៖' : 'Assigned by:';
    const reference = request.aiVerification?.detectedRef || request.transactionReference || '';
    const showReference = reference && reference !== request.requestNo;
    const studentName = formatStudentName(request.studentId);
    const parentName = formatDisplayName(request.parentId?.name);
    const dateLabel = isStoreCharge
      ? formatDateOnly(request.requestedAt || request.createdAt)
      : request.invoiceId?.month || formatDateOnly(request.requestedAt || request.createdAt);
    const amountLabel = app.formatCurrency(amountCents);
    const totalLabel = app.formatCurrency(totalCents);
    const remainingLabel = app.formatCurrency(remainingCents);
    const actionStatus = isApproved
      ? (isKh ? 'បានបញ្ជាក់ ✓' : 'Approved ✓')
      : isRejected ? (isKh ? 'បានបដិសេធ' : 'Rejected') : '';
    const aiSummary = isKh
      ? request.aiVerification?.summaryKm
      : request.aiVerification?.summaryEn || request.aiVerification?.summaryKm;
    return `
      <tr>
        <td class="tuition-income-request-cell">
          <strong class="tuition-income-request-number">${escapeHtml(request.requestNo || '—')}</strong>
          <span class="tuition-income-request-date">${escapeHtml(dateLabel)}</span>
        </td>
        <td>
          <div class="tuition-income-student-line">
            <strong class="tuition-income-student-name">${escapeHtml(studentName || request.studentId?.code || '—')}</strong>
            <span class="badge badge-secondary tuition-income-class-pill">${escapeHtml(request.className || '—')}</span>
          </div>
          <span class="tuition-income-parent-name">${escapeHtml(parentName || '—')}</span>
        </td>
        <td>
          <span class="badge tuition-income-category-badge tuition-income-category-${escapeHtml(request.billingCategory || 'tuition')}">${escapeHtml(categoryLabel)}</span>
          ${itemName ? `<span class="tuition-income-item-name" title="${escapeHtml(itemName)}">${escapeHtml(itemName)}</span>` : ''}
          ${request.assignedByTeacherName ? `
            <span class="tuition-income-assigned-by" title="${escapeHtml(formatDisplayName(request.assignedByTeacherName))}">${assignedByLabel} ${escapeHtml(formatDisplayName(request.assignedByTeacherName))}</span>
          ` : ''}
        </td>
        <td class="tuition-income-amount-summary">
          <strong>${escapeHtml(amountLabel)}</strong>
          <span class="${remainingCents === 0 ? 'tuition-income-remaining-paid' : 'tuition-income-remaining-due'}">
            ${isKh ? 'សរុប' : 'Total'} ${escapeHtml(totalLabel)} · ${isKh ? 'សល់' : 'Due'} ${escapeHtml(remainingLabel)}
          </span>
        </td>
        <td class="tuition-income-status-cell">
          <span class="badge tuition-income-request-status ${status === 'approved' ? 'badge-success' : status === 'rejected' ? 'badge-danger' : 'badge-warning'}">${statusLabel(request.status)}</span>
          <span class="badge tuition-income-ai-badge ${aiVerified ? 'badge-success' : 'badge-warning'}"
            title="${escapeHtml(aiSummary || '')}">
            <span aria-hidden="true">${aiVerified ? '✓' : '!'}</span>
            ${aiVerified
              ? (isKh ? 'AI ត្រឹមត្រូវ' : 'AI verified')
              : (isKh ? 'ត្រូវការពិនិត្យ' : 'Review needed')}
          </span>
          ${showReference ? `<span class="tuition-income-ai-reference" title="${escapeHtml(reference)}">${escapeHtml(reference)}</span>` : ''}
        </td>
        <td>
          <div class="tuition-income-actions tuition-income-compact-actions">
            ${request.receiptUrl ? `<button type="button" class="btn btn-secondary btn-sm tuition-income-receipt-button" data-income-receipt="${escapeHtml(request._id)}">${isKh ? 'មើលវិក្កយបត្រ' : 'View receipt'}</button>` : ''}
          ${isPending ? `
            <button type="button" class="btn btn-primary btn-sm" data-income-approve="${escapeHtml(request._id)}">${t('tuitionIncome.approve')}</button>
            <button type="button" class="btn btn-ghost btn-sm" data-income-reject="${escapeHtml(request._id)}">${t('tuitionIncome.reject')}</button>
          ` : actionStatus ? `<span class="tuition-income-action-status">${actionStatus}</span>` : ''}
          </div>
        </td>
      </tr>
    `;
  }

  renderChargeRow(charge) {
    return `
      <tr>
        <td>${escapeHtml(formatStudentName(charge.studentId) || charge.studentId?.code || '—')}<br>
          <span class="text-muted">${escapeHtml(charge.classId?.name || '—')}</span></td>
        <td>${escapeHtml(formatDisplayName(charge.itemNameKm, charge.itemNameEn))}</td>
        <td>${t(`storeCharges.${charge.category}`)}</td>
        <td>${escapeHtml(formatDisplayName(charge.assignedByTeacherName) || '—')}</td>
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
          <p><strong>${escapeHtml(formatStudentName(request.studentId) || '—')}</strong> · ${escapeHtml(request.invoiceId?.month || formatDisplayName(request.billingItemNameKm, request.billingItemNameEn) || '—')}</p>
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
