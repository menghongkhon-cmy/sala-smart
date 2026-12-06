import { app, t } from '../app.js';
import { api } from '../api.js';
import { toast } from '../components/toast.js';
import { getLanguage } from '../lang.js';

const SUBJECTS = ['english', 'computer', 'generalKnowledge', 'culture'];

export default class ScorePage {
  constructor() {
    this.container = null;
    this.analytics = null;
    this.selectedMonth = app.getCurrentMonth();
    this.selectedClassId = null;
    this.requestId = 0;
    this.isSavingGrades = false;
    this.isExportingPdf = false;
    this.isDestroyed = false;
  }

  async render(container) {
    this.container = container;
    this.isDestroyed = false;
    await this.loadAnalytics();
  }

  destroy() {
    this.isDestroyed = true;
    this.requestId++;
  }

  async loadAnalytics() {
    const requestId = ++this.requestId;
    const params = { month: this.selectedMonth };
    if (this.selectedClassId) params.classId = this.selectedClassId;

    try {
      const analytics = await api.getTeacherAnalytics(params);
      if (requestId !== this.requestId || this.isDestroyed) return;
      this.analytics = analytics;
      this.selectedMonth = analytics.month || this.selectedMonth;
      this.selectedClassId = analytics.classId || null;
      this.renderGradebook();
    } catch (error) {
      console.error('Failed to load score table:', error);
      if (requestId !== this.requestId || this.isDestroyed) return;
      toast.error(t('messages.error'));
      this.container.innerHTML = `<section class="page"><div class="card"><div class="card-body text-danger">${t('messages.error')}</div></div></section>`;
    }
  }

  renderGradebook() {
    if (!this.container || this.isDestroyed) return;
    this.container.innerHTML = this.getHTML();
    this.bindEvents();
  }

  getHTML() {
    const classes = this.analytics?.classes || [];
    const students = this.analytics?.students || [];
    const selectedClass = classes.find(classDoc => String(classDoc._id) === String(this.selectedClassId));

    return `
      <section class="page score-page">
        <header class="page-header">
          <div>
            <h1>${t('nav.score')}</h1>
            <p class="text-muted">${t('dashboard.analytics.gradebookTitle')} · ${escapeHtml(selectedClass?.name || selectedClass?.fullName || '')} · ${escapeHtml(this.selectedMonth)}</p>
          </div>
        </header>

        <section class="card gradebook-card">
          <div class="card-header gradebook-card-header">
            <div class="gradebook-toolbar">
              <label class="analytics-field">
                <span>${t('dashboard.analytics.gradebookMonth')}</span>
                <input id="scoreMonth" type="month" value="${escapeHtml(this.selectedMonth)}">
              </label>
              ${classes.length > 1 ? `
                <label class="analytics-field">
                  <span>${t('dashboard.analytics.class')}</span>
                  <select id="scoreClass">
                    ${classes.map(classDoc => `
                      <option value="${escapeHtml(classDoc._id)}" ${String(classDoc._id) === String(this.selectedClassId) ? 'selected' : ''}>
                        ${escapeHtml(classDoc.name || classDoc.fullName)}
                      </option>
                    `).join('')}
                  </select>
                </label>
              ` : ''}
              <div class="gradebook-toolbar-actions">
                <button type="button" class="btn btn-gradebook-save" id="saveAllGradesBtn"
                  ${students.length && !this.isSavingGrades ? '' : 'disabled'}>
                  ${this.isSavingGrades ? t('dashboard.analytics.savingGrades') : t('dashboard.analytics.saveAllGrades')}
                </button>
                <button type="button" class="btn btn-gradebook-pdf" id="exportScoresPdfBtn" ${students.length ? '' : 'disabled'}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M6 9V3h12v6"></path>
                    <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path>
                    <path d="M6 14h12v7H6z"></path>
                    <path d="M17 12h.01"></path>
                  </svg>
                  <span>${t('dashboard.analytics.exportGradesPdf')}</span>
                </button>
                <button type="button" class="btn btn-gradebook-export" id="exportGradesCsvBtn" ${students.length ? '' : 'disabled'}>
                  ${t('dashboard.analytics.exportGradesCsv')}
                </button>
              </div>
            </div>
          </div>
          <div class="card-body gradebook-card-body">
            <div class="gradebook-table-scroll" role="region" tabindex="0" aria-label="${t('dashboard.analytics.gradebookTitle')}">
              <table class="gradebook-table" id="teacherGradebookTable">
                <thead>
                  <tr>
                    <th class="gradebook-number-col">${t('dashboard.analytics.serialNumber')}</th>
                    <th class="gradebook-name-col">${t('students.nameKhmer')}</th>
                    <th>${t('dashboard.analytics.subjectEnglish')}</th>
                    <th>${t('dashboard.analytics.subjectComputer')}</th>
                    <th>${t('dashboard.analytics.subjectGeneralKnowledge')}</th>
                    <th>${t('dashboard.analytics.subjectCulture')}</th>
                    <th>${t('dashboard.analytics.totalScore')}</th>
                    <th>${t('dashboard.analytics.averageScore')}</th>
                    <th>${t('dashboard.analytics.rank')}</th>
                  </tr>
                </thead>
                <tbody>
                  ${students.length ? students.map((student, index) => {
                    const displayName = formatDisplayName(student.fullName);
                    return `
                      <tr data-student-id="${escapeHtml(student.studentId)}" data-student-name="${escapeHtml(displayName)}">
                        <td class="gradebook-number-col">${index + 1}</td>
                        <td class="gradebook-name-col">${escapeHtml(displayName)}</td>
                        ${SUBJECTS.map(subject => `
                          <td class="gradebook-input-cell">
                            <input type="number" min="0" max="100" step="0.01" inputmode="decimal"
                              value="${formatGradeValue(student[subject])}"
                              data-grade-input="${subject}"
                              aria-label="${escapeHtml(displayName)} — ${t(`dashboard.analytics.subject${subject[0].toUpperCase()}${subject.slice(1)}`)}">
                          </td>
                        `).join('')}
                        <td class="gradebook-total-cell" data-total-score>${formatGradeValue(student.totalScore)}</td>
                        <td class="gradebook-average-cell" data-average-score>${formatGradeValue(student.averageScore)}</td>
                        <td class="gradebook-rank-cell" data-rank-cell>${renderGradeRank(student.rank)}</td>
                      </tr>
                    `;
                  }).join('') : `
                    <tr><td class="gradebook-empty-cell" colspan="9">${t(classes.length ? 'dashboard.analytics.noStudents' : 'dashboard.analytics.noClass')}</td></tr>
                  `}
                </tbody>
              </table>
            </div>
            <p class="gradebook-hint">${t('dashboard.analytics.gradebookKeyboardHint')}</p>
          </div>
        </section>
      </section>
    `;
  }

  bindEvents() {
    this.container.querySelector('#scoreMonth')?.addEventListener('change', event => {
      if (!event.target.value) return;
      this.selectedMonth = event.target.value;
      this.loadAnalytics();
    });
    this.container.querySelector('#scoreClass')?.addEventListener('change', event => {
      this.selectedClassId = event.target.value || null;
      this.loadAnalytics();
    });
    this.container.querySelector('#teacherGradebookTable')?.addEventListener('input', () => {
      this.recalculateGradebook();
    });
    this.container.querySelector('#teacherGradebookTable')?.addEventListener('keydown', event => {
      if (!event.target.matches('[data-grade-input]') || !['Enter', 'ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      const nextRow = event.target.closest('tr')?.nextElementSibling;
      nextRow?.querySelector(`[data-grade-input="${event.target.dataset.gradeInput}"]`)?.focus();
    });
    this.container.querySelector('#saveAllGradesBtn')?.addEventListener('click', () => this.saveAllGrades());
    this.container.querySelector('#exportScoresPdfBtn')?.addEventListener('click', () => this.exportScoresPdf());
    this.container.querySelector('#exportGradesCsvBtn')?.addEventListener('click', () => this.exportGradebookCsv());
  }

  recalculateGradebook() {
    const table = this.container?.querySelector('#teacherGradebookTable');
    if (!table) return;
    const grades = [...table.querySelectorAll('tbody tr[data-student-id]')].map((row, index) => {
      let totalScore = 0;
      let isValid = true;
      row.querySelectorAll('[data-grade-input]').forEach(input => {
        const score = input.value.trim() === '' ? 0 : Number(input.value);
        const valid = Number.isFinite(score) && score >= 0 && score <= 100;
        input.classList.toggle('is-invalid', !valid);
        input.setAttribute('aria-invalid', String(!valid));
        if (!valid) isValid = false;
        totalScore += valid ? score : 0;
      });
      totalScore = Number(totalScore.toFixed(2));
      row.querySelector('[data-total-score]').textContent = formatGradeValue(totalScore);
      row.querySelector('[data-average-score]').textContent = formatGradeValue(totalScore / SUBJECTS.length);
      return { row, index, totalScore, isValid };
    });

    const ranked = grades
      .filter(grade => grade.isValid && grade.totalScore > 0)
      .slice()
      .sort((left, right) => right.totalScore - left.totalScore || left.index - right.index);
    let rank = 0;
    let previousTotal = null;
    ranked.forEach((grade, index) => {
      if (grade.totalScore !== previousTotal) rank = index + 1;
      grade.rank = rank;
      previousTotal = grade.totalScore;
    });
    grades.forEach(grade => {
      const rankCell = grade.row.querySelector('[data-rank-cell]');
      rankCell.innerHTML = renderGradeRank(grade.isValid && grade.totalScore > 0 ? grade.rank : null);
    });
  }

  async saveAllGrades() {
    if (!this.selectedClassId) {
      toast.error(t('dashboard.analytics.noClass'));
      return;
    }
    const table = this.container?.querySelector('#teacherGradebookTable');
    const rows = [...(table?.querySelectorAll('tbody tr[data-student-id]') || [])];
    if (!rows.length) return;

    for (const input of table.querySelectorAll('[data-grade-input]')) {
      if (!input.checkValidity()) {
        input.reportValidity();
        input.focus();
        return;
      }
    }

    this.recalculateGradebook();
    const grades = rows.map(row => {
      const subjectScores = {};
      row.querySelectorAll('[data-grade-input]').forEach(input => {
        subjectScores[input.dataset.gradeInput] = input.value.trim() === '' ? 0 : Number(input.value);
      });
      return { studentId: row.dataset.studentId, ...subjectScores };
    });

    this.isSavingGrades = true;
    this.setControlsDisabled(true);
    try {
      const result = await api.saveTeacherGradesBulk({
        classId: this.selectedClassId,
        month: this.selectedMonth,
        rows: grades,
      });
      this.analytics = { ...this.analytics, ...result };
      this.isSavingGrades = false;
      if (!this.isDestroyed) this.renderGradebook();
      toast.success(t('dashboard.analytics.gradesSaved'));
    } catch (error) {
      console.error('Failed to save class grades:', error);
      if (!this.isDestroyed) toast.error(error.data?.error || t('messages.error'));
    } finally {
      this.isSavingGrades = false;
      if (!this.isDestroyed) this.setControlsDisabled(false);
    }
  }

  setControlsDisabled(disabled) {
    const saveButton = this.container?.querySelector('#saveAllGradesBtn');
    if (saveButton) {
      saveButton.disabled = disabled || !(this.analytics?.students?.length);
      saveButton.textContent = disabled
        ? t('dashboard.analytics.savingGrades')
        : t('dashboard.analytics.saveAllGrades');
    }
    this.container?.querySelectorAll(
      '#scoreMonth, #scoreClass, #exportScoresPdfBtn, #exportGradesCsvBtn, [data-grade-input]'
    ).forEach(control => {
      control.disabled = disabled;
    });
  }

  exportGradebookCsv() {
    const table = this.container?.querySelector('#teacherGradebookTable');
    const rows = [...(table?.querySelectorAll('tbody tr[data-student-id]') || [])];
    if (!rows.length) return;
    this.recalculateGradebook();

    const headers = [
      t('dashboard.analytics.serialNumber'),
      t('students.nameKhmer'),
      t('dashboard.analytics.subjectEnglish'),
      t('dashboard.analytics.subjectComputer'),
      t('dashboard.analytics.subjectGeneralKnowledge'),
      t('dashboard.analytics.subjectCulture'),
      t('dashboard.analytics.totalScore'),
      t('dashboard.analytics.averageScore'),
      t('dashboard.analytics.rank'),
    ];
    const csvRows = [
      headers,
      ...rows.map((row, index) => [
        index + 1,
        row.dataset.studentName,
        ...SUBJECTS.map(subject => {
          const value = row.querySelector(`[data-grade-input="${subject}"]`).value;
          return value.trim() === '' ? 0 : value;
        }),
        row.querySelector('[data-total-score]').textContent,
        row.querySelector('[data-average-score]').textContent,
        row.querySelector('[data-rank-cell] [data-rank-value]')?.dataset.rankValue || '—',
      ]),
    ];
    const csv = `\uFEFF${csvRows.map(row => row.map(escapeCsvCell).join(',')).join('\r\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const className = this.analytics?.classes
      ?.find(classDoc => String(classDoc._id) === String(this.selectedClassId))
      ?.name || 'class';
    const safeClassName = className.replace(/[<>:"/\\|?*]/g, '-');
    link.href = url;
    link.download = `gradebook-${safeClassName}-${this.selectedMonth}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  renderScoresPdf(report) {
    const tableRows = report.rows.map(row => `
      <tr>
        <td class="center">${row.number}</td>
        <td class="student-name">${escapeHtml(row.name)}</td>
        <td class="number">${escapeHtml(row.english)}</td>
        <td class="number">${escapeHtml(row.computer)}</td>
        <td class="number">${escapeHtml(row.generalKnowledge)}</td>
        <td class="number">${escapeHtml(row.culture)}</td>
        <td class="number total">${escapeHtml(row.total)}</td>
        <td class="number average">${escapeHtml(row.average)}</td>
        <td class="center rank">${escapeHtml(row.rank)}</td>
      </tr>
    `).join('');

    return `<!doctype html>
      <html lang="km">
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1">
          <title>Scores-${escapeHtml(report.className)}-${escapeHtml(report.month)}</title>
          <link id="scorePdfFonts" rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&amp;family=Noto+Sans+Khmer:wght@400;500;600;700&amp;display=swap">
          <style>
            @page { size: A4 portrait; margin: 12mm; }
            * { box-sizing: border-box; }
            body {
              margin: 0;
              color: #0f172a;
              font: 8pt/1.5 Inter, "Noto Sans Khmer", "Khmer OS System", sans-serif;
              -webkit-print-color-adjust: exact;
              print-color-adjust: exact;
            }
            .report-header { padding-bottom: 10px; border-bottom: 2px solid #0f172a; text-align: center; }
            .report-brand { display: flex; align-items: center; justify-content: center; gap: 12px; }
            .school-name { margin: 0 0 3px; color: #b45309; font-size: 15pt; font-weight: 700; }
            h1 { margin: 0; font-size: 13pt; line-height: 1.5; }
            .report-meta {
              display: flex;
              flex-wrap: wrap;
              justify-content: center;
              gap: 4px 18px;
              margin-top: 8px;
              color: #334155;
              font-size: 8pt;
            }
            .report-meta strong { color: #0f172a; }
            table { width: 100%; margin-top: 12px; border-collapse: collapse; table-layout: fixed; font-size: 7pt; }
            th, td { padding: 4px 3px; border: 1px solid #cbd5e1; vertical-align: middle; overflow-wrap: anywhere; }
            th { background: #f1f5f9; color: #1e293b; font-weight: 700; line-height: 1.35; text-align: center; }
            td { line-height: 1.4; }
            th:nth-child(1) { width: 4%; }
            th:nth-child(2) { width: 21%; }
            th:nth-child(3) { width: 9%; }
            th:nth-child(4) { width: 10%; }
            th:nth-child(5) { width: 19%; }
            th:nth-child(6) { width: 9%; }
            th:nth-child(7) { width: 10%; }
            th:nth-child(8) { width: 10%; }
            th:nth-child(9) { width: 8%; }
            .student-name { text-align: left; }
            .number { text-align: right; font-variant-numeric: tabular-nums; }
            .center { text-align: center; }
            .total, .average { font-weight: 700; }
            .rank { color: #92400e; font-weight: 700; }
            thead { display: table-header-group; }
            tr { break-inside: avoid; page-break-inside: avoid; }
            .class-summary {
              margin-top: 10px;
              padding: 8px 10px;
              border: 1px solid #fcd34d;
              border-radius: 5px;
              background: #fffbeb;
              text-align: right;
              font-size: 9pt;
              font-weight: 700;
            }
            .signatures {
              display: grid;
              grid-template-columns: 1fr 1fr;
              gap: 50px;
              margin-top: 19mm;
              break-inside: avoid;
              page-break-inside: avoid;
            }
            .signature-line { height: 24px; border-bottom: 1px solid #64748b; }
            .signature-label { margin-top: 6px; text-align: center; font-weight: 600; }
            @media screen {
              body { max-width: 210mm; margin: 0 auto; padding: 12mm; background: #fff; }
            }
          </style>
        </head>
        <body>
          <header class="report-header">
            <div class="report-brand">
              <img src="${window.location.origin}/images/sala-smart-logo.jpg" alt="Sala Smart" style="width: 54px; height: 54px; object-fit: cover; border-radius: 50%; border: 1.5px solid #D97706;">
              <div>
                <p class="school-name">Sala Smart</p>
                <h1>តារាងពិន្ទុ និងចំណាត់ថ្នាក់សិស្សប្រចាំខែ</h1>
              </div>
            </div>
            <div class="report-meta">
              <span>ថ្នាក់ / Class: <strong>${escapeHtml(report.className)}</strong></span>
              <span>គ្រូបន្ទុកថ្នាក់ / Homeroom Teacher: <strong>${escapeHtml(report.teacherName)}</strong></span>
              <span>ខែ / Month: <strong>${escapeHtml(report.month)}</strong></span>
            </div>
          </header>
          <table>
            <thead>
              <tr>
                <th>ល.រ<br>(No.)</th>
                <th>ឈ្មោះសិស្ស<br>(Student Name)</th>
                <th>ភាសាអង់គ្លេស<br>(English)</th>
                <th>កុំព្យូទ័រ<br>(Computer)</th>
                <th>ចំណេះដឹងទូទៅ<br>(General Knowledge)</th>
                <th>វប្បធម៌<br>(Culture)</th>
                <th>ពិន្ទុសរុប<br>(Total)</th>
                <th>មធ្យមភាគ<br>(Average)</th>
                <th>ចំណាត់ថ្នាក់<br>(Rank)</th>
              </tr>
            </thead>
            <tbody>${tableRows}</tbody>
          </table>
          <div class="class-summary">
            មធ្យមភាគថ្នាក់ / Class Average: ${escapeHtml(report.classAverage)} / 100
          </div>
          <footer class="signatures">
            <div>
              <div class="signature-line"></div>
              <div class="signature-label">គ្រូបន្ទុកថ្នាក់ / Homeroom Teacher</div>
            </div>
            <div>
              <div class="signature-line"></div>
              <div class="signature-label">នាយកសាលា / Principal</div>
            </div>
          </footer>
        </body>
      </html>`;
  }

  async exportScoresPdf() {
    if (this.isExportingPdf) return;
    const table = this.container?.querySelector('#teacherGradebookTable');
    const rows = [...(table?.querySelectorAll('tbody tr[data-student-id]') || [])];
    if (!rows.length) return;
    for (const input of table.querySelectorAll('[data-grade-input]')) {
      if (!input.checkValidity()) {
        input.reportValidity();
        input.focus();
        return;
      }
    }

    this.recalculateGradebook();
    const reportRows = rows.map((row, index) => {
      const student = this.analytics?.students?.find(item => String(item.studentId) === row.dataset.studentId);
      return {
        number: index + 1,
        name: formatKhmerStudentName(student?.fullName || row.dataset.studentName),
        english: row.querySelector('[data-grade-input="english"]').value || '0',
        computer: row.querySelector('[data-grade-input="computer"]').value || '0',
        generalKnowledge: row.querySelector('[data-grade-input="generalKnowledge"]').value || '0',
        culture: row.querySelector('[data-grade-input="culture"]').value || '0',
        total: row.querySelector('[data-total-score]').textContent,
        average: row.querySelector('[data-average-score]').textContent,
        rank: row.querySelector('[data-rank-cell] [data-rank-value]')?.dataset.rankValue || '—',
      };
    });
    const classAverages = reportRows.map(row => Number(row.average) || 0);
    const classAverage = classAverages.length
      ? formatGradeValue(classAverages.reduce((sum, value) => sum + value, 0) / classAverages.length)
      : '0.00';
    const selectedClass = this.analytics?.classes
      ?.find(classDoc => String(classDoc._id) === String(this.selectedClassId));
    const report = {
      rows: reportRows,
      className: selectedClass?.fullName || selectedClass?.name || '—',
      teacherName: app.user?.name || '—',
      month: this.selectedMonth,
      classAverage,
    };
    const button = this.container.querySelector('#exportScoresPdfBtn');
    let frame;
    this.isExportingPdf = true;
    if (button) button.disabled = true;
    try {
      frame = document.createElement('iframe');
      frame.title = t('dashboard.analytics.exportGradesPdf');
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
      if (!printDocument || !printWindow) throw new Error('Unable to open the score report print frame');
      printDocument.open();
      printDocument.write(this.renderScoresPdf(report));
      const fontStylesheet = printDocument.getElementById('scorePdfFonts');
      if (!fontStylesheet) throw new Error('Score report font stylesheet is missing');
      const stylesheetReady = new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Timed out while loading Khmer score report fonts')), 15000);
        const loaded = () => {
          clearTimeout(timeout);
          resolve();
        };
        const failed = () => {
          clearTimeout(timeout);
          reject(new Error('Unable to load Khmer score report fonts'));
        };
        if (fontStylesheet.sheet) {
          loaded();
        } else {
          fontStylesheet.addEventListener('load', loaded, { once: true });
          fontStylesheet.addEventListener('error', failed, { once: true });
        }
      });
      printDocument.close();
      await stylesheetReady;
      await printDocument.fonts.ready;
      const loadedFonts = await Promise.all([
        printDocument.fonts.load('400 10px "Noto Sans Khmer"', 'តារាងពិន្ទុសិស្ស'),
        printDocument.fonts.load('400 10px Inter'),
      ]);
      if (loadedFonts.some(fonts => !fonts.length)) {
        throw new Error('Required PDF fonts were not available after loading');
      }

      printWindow.addEventListener('afterprint', () => frame?.remove(), { once: true });
      printWindow.focus();
      printWindow.print();
      window.setTimeout(() => frame?.remove(), 60000);
    } catch (error) {
      console.error('Failed to generate Khmer-safe score PDF:', error);
      toast.error(t('dashboard.analytics.pdfExportFailed'));
      frame?.remove();
    } finally {
      this.isExportingPdf = false;
      const currentButton = this.container?.querySelector('#exportScoresPdfBtn');
      if (currentButton) currentButton.disabled = !(this.analytics?.students?.length);
    }
  }
}

function formatDisplayName(rawName) {
  const name = String(rawName || '').trim();
  const englishName = name.match(/\(([^()]*)\)\s*$/);
  if (getLanguage() === 'en') return englishName?.[1].trim() || name;
  return englishName ? name.slice(0, englishName.index).trim() : name;
}

function formatGradeValue(value) {
  const score = Number(value);
  return Number.isFinite(score) ? score.toFixed(2) : '0.00';
}

function formatKhmerStudentName(rawName) {
  const name = String(rawName || '').trim();
  const englishName = name.match(/\s*\([^()]*\)\s*$/);
  return englishName ? name.slice(0, englishName.index).trim() : name;
}

function renderGradeRank(rank) {
  if (!Number.isInteger(rank) || rank < 1) {
    return '<span class="gradebook-rank-badge is-unranked">—</span>';
  }
  const rankClass = rank === 1 ? 'is-gold' : rank === 2 ? 'is-silver' : rank === 3 ? 'is-bronze' : 'is-standard';
  const medal = rank === 1 ? '🥇 ' : rank === 2 ? '🥈 ' : rank === 3 ? '🥉 ' : '';
  return `<span class="gradebook-rank-badge ${rankClass}" data-rank-value="${rank}" aria-label="Rank ${rank}">${medal}#${rank}</span>`;
}

function escapeHtml(value) {
  const element = document.createElement('div');
  element.textContent = value == null ? '' : String(value);
  return element.innerHTML;
}

function escapeCsvCell(value) {
  const text = String(value == null ? '' : value);
  const safeText = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safeText.replace(/"/g, '""')}"`;
}
