/**
 * Attendance Page for Sala Smart
 */

import { app, t } from '../app.js';
import { api } from '../api.js';
import { toast } from '../components/toast.js';
import { Modal } from '../components/modal.js';
import { Badge } from '../components/badge.js';
import { getLanguage } from '../lang.js';

export default class AttendancePage {
  constructor(params = {}) {
    this.params = params;
    this.classes = [];
    this.students = [];
    this.enrolledStudents = [];
    this.attendanceData = [];
    this.selectedClassId = null;
    this.selectedDate = app.getCurrentDate();
    this.activeView = params.view === 'monthly' ? 'monthly' : 'daily';
    this.monthlyClassId = null;
    this.selectedMonth = app.getCurrentMonth();
    this.monthlyData = null;
    this.monthlyLoadRequestId = 0;
    this.container = null;
    this.modal = null;
    this.loadRequestId = 0;
  }

  async render(container) {
    this.modal = new Modal();
    this.container = container;
    container.innerHTML = this.getSkeleton();
    await this.loadInitialData();
    if (app.user?.role === 'teacher') {
      this.selectedClassId = this.classes[0]?._id || null;
    }
    this.monthlyClassId = this.selectedClassId || this.classes[0]?._id || null;
    container.innerHTML = this.getHTML();
    this.bindEvents();

    if (this.activeView === 'monthly') {
      await this.loadMonthlyAttendance();
    } else if (app.user?.role === 'teacher' && this.selectedClassId) {
      await this.loadAttendance();
    } else if (['owner', 'admin'].includes(app.user?.role)) {
      await this.loadOwnerAttendance();
    }
  }

  getSkeleton() {
    return `
      <section class="page">
        <header class="page-header">
          <h1 class="skeleton-title"></h1>
        </header>
        <div class="card skeleton-card"><div class="skeleton-block"></div></div>
        <div class="card skeleton-card"><div class="skeleton-block"></div></div>
      </section>
    `;
  }

  async loadInitialData() {
    try {
      const classes = await api.getClasses();
      this.classes = Array.isArray(classes) ? classes.filter(c => c.active) : [];
    } catch (error) {
      console.error('Failed to load classes:', error);
      toast.error(t('messages.error'));
    }
  }

  getAttendanceModeTabs() {
    return `
      <div class="attendance-mode-tabs" role="tablist" aria-label="${t('attendance.viewModes')}">
        <button type="button" class="attendance-mode-tab${this.activeView === 'daily' ? ' is-active' : ''}"
          role="tab" aria-selected="${this.activeView === 'daily'}" data-attendance-view="daily">
          ${t('attendance.dailyAttendance')}
        </button>
        <button type="button" class="attendance-mode-tab${this.activeView === 'monthly' ? ' is-active' : ''}"
          role="tab" aria-selected="${this.activeView === 'monthly'}" data-attendance-view="monthly">
          ${t('attendance.monthlyAttendanceSheet')}
        </button>
      </div>
    `;
  }

  getHTML() {
    if (['owner', 'admin'].includes(app.user?.role)) {
      return this.activeView === 'monthly' ? this.getMonthlyPageHTML() : this.getOwnerHTML();
    }
    if (this.activeView === 'monthly') return this.getMonthlyPageHTML();

    const canCreate = app.can('attendance', 'create');
    const classOptions = this.classes.map(c => `
      <option value="${c._id}" ${this.selectedClassId === c._id ? 'selected' : ''}>
        ${c.name} (${t('classes.grade')} ${c.gradeLevel}${c.section})
      </option>
    `).join('');

    return `
      <section class="page">
        <header class="page-header">
          <h1>${t('nav.attendance')}</h1>
        </header>
        ${this.getAttendanceModeTabs()}

        <!-- Class & Date Selection -->
        <div class="card">
          <div class="card-body">
            <form id="attendanceSelectForm" class="attendance-select-form">
              <div class="form-group">
                <label for="attendanceClass">${t('attendance.selectClass')} <span class="required">*</span></label>
                <select id="attendanceClass" name="classId" required ${app.user?.role === 'teacher' ? 'disabled' : ''}>
                  <option value="">${t('attendance.selectClass')}</option>
                  ${classOptions}
                </select>
              </div>
              <div class="form-group">
                <label for="attendanceDate">${t('attendance.selectDate')} <span class="required">*</span></label>
                <input type="date" id="attendanceDate" name="date" required value="${this.selectedDate}" max="${app.getCurrentDate()}">
              </div>
              <button type="submit" class="btn btn-primary">${t('common.load')}</button>
            </form>
          </div>
        </div>

        <!-- Attendance Grid -->
        ${this.selectedClassId ? `
          <div class="card">
            <div class="card-header">
              <h2 class="card-title">${t('attendance.takeAttendance')}</h2>
              ${canCreate ? `
                <button type="button" class="btn btn-secondary" id="allPresentBtn">
                  ${t('attendance.allPresent')}
                </button>
              ` : ''}
            </div>
            <div class="card-body">
              <form id="attendanceForm">
                <div id="attendanceSummary">${this.renderAttendanceSummary()}</div>
                <div id="attendanceGrid" class="attendance-grid">
                  ${this.renderAttendanceGrid()}
                </div>
                ${canCreate ? `
                  <div class="form-actions attendance-action-buttons attendance-action-buttons-bottom">
                    <button type="button" class="btn attendance-action-owner" data-save-attendance="owner">
                      ${t('attendance.saveAndSendToOwner')}
                    </button>
                    <button type="button" class="btn attendance-action-parents" data-save-attendance="parents">
                      ${t('attendance.saveAndSendToParents')}
                    </button>
                    <button type="button" class="btn attendance-action-pdf" id="attendancePdfBtn">
                      ${t('attendance.saveToPdf')}
                    </button>
                  </div>
                ` : ''}
              </form>
            </div>
          </div>
        ` : ''}
      </section>
    `;
  }

  getOwnerHTML() {
    const classOptions = this.classes.map(classDoc => `
      <option value="${classDoc._id}" ${this.selectedClassId === String(classDoc._id) ? 'selected' : ''}>
        ${classDoc.name} (${t('classes.grade')} ${classDoc.gradeLevel}${classDoc.section})
      </option>
    `).join('');
    const canNotify = app.user?.role === 'owner';

    return `
      <section class="page">
        <header class="page-header">
          <h1>${t('nav.attendance')}</h1>
        </header>
        ${this.getAttendanceModeTabs()}
        <section class="card">
          <div class="card-body">
            <form id="ownerAttendanceFilter" class="attendance-select-form">
              <div class="form-group">
                <label for="ownerAttendanceClass">${t('classes.className')}</label>
                <select id="ownerAttendanceClass" name="classId">
                  <option value="">${t('attendance.allClasses')}</option>
                  ${classOptions}
                </select>
              </div>
              <div class="form-group">
                <label for="ownerAttendanceDate">${t('attendance.selectDate')}</label>
                <input type="date" id="ownerAttendanceDate" name="date" required value="${this.selectedDate}" max="${app.getCurrentDate()}">
              </div>
              <button type="submit" class="btn btn-primary">${t('common.load')}</button>
            </form>
          </div>
        </section>
        <section class="card">
          <div class="card-header">
            <h2 class="card-title">${t('attendance.attendanceRecords')}</h2>
            ${canNotify ? `
              <button type="button" class="btn btn-primary" id="notifyParentsBtn">
                ${t('attendance.notifyParents')}
              </button>
            ` : ''}
          </div>
          <div class="card-body" id="ownerAttendanceResults">
            ${this.renderOwnerAttendance()}
          </div>
        </section>
      </section>
    `;
  }

  getMonthlyPageHTML() {
    const classOptions = this.classes.map(classDoc => `
      <option value="${classDoc._id}" ${String(this.monthlyClassId) === String(classDoc._id) ? 'selected' : ''}>
        ${escapeHtml(classDoc.name)} (${t('classes.grade')} ${classDoc.gradeLevel}${classDoc.section})
      </option>
    `).join('');
    const hasData = this.hasCurrentMonthlyData();

    return `
      <section class="page">
        <header class="page-header">
          <h1>${t('nav.attendance')}</h1>
        </header>
        ${this.getAttendanceModeTabs()}
        <section class="card">
          <div class="card-body">
            <form id="monthlyAttendanceFilter" class="attendance-monthly-filter">
              <div class="form-group">
                <label for="monthlyAttendanceClass">${t('attendance.selectClass')} <span class="required">*</span></label>
                <select id="monthlyAttendanceClass" name="classId" required>
                  <option value="">${t('attendance.selectClass')}</option>
                  ${classOptions}
                </select>
              </div>
              <div class="form-group">
                <label for="monthlyAttendanceMonth">${t('attendance.selectMonth')} <span class="required">*</span></label>
                <input type="month" id="monthlyAttendanceMonth" name="month" required value="${escapeHtml(this.selectedMonth)}">
              </div>
              <button type="submit" class="btn btn-primary">${t('common.view')}</button>
              <div class="attendance-monthly-export-actions">
                <button type="button" class="btn btn-secondary" id="exportMonthlyAttendanceCsv" ${hasData ? '' : 'disabled'}>
                  ${t('attendance.exportCsv')}
                </button>
                <button type="button" class="btn btn-secondary" id="printMonthlyAttendance" ${hasData ? '' : 'disabled'}>
                  ${t('attendance.saveMonthlyPdf')}
                </button>
              </div>
            </form>
          </div>
        </section>
        <section class="card">
          <div class="card-header">
            <h2 class="card-title">${t('attendance.monthlyAttendanceSheet')}</h2>
          </div>
          <div class="card-body" id="monthlyAttendanceResults">
            ${hasData
              ? this.renderMonthlyAttendanceSheet(this.monthlyData)
              : `<p class="text-muted">${t('attendance.loadMonthlyAttendance')}</p>`}
          </div>
        </section>
      </section>
    `;
  }

  hasCurrentMonthlyData() {
    return Boolean(
      this.monthlyData
      && String(this.monthlyData.classId) === String(this.monthlyClassId)
      && this.monthlyData.month === this.selectedMonth
    );
  }

  async loadMonthlyAttendance() {
    if (!this.monthlyClassId || !/^\d{4}-(0[1-9]|1[0-2])$/.test(this.selectedMonth)) {
      toast.error(t('attendance.selectClassAndMonth'));
      return;
    }

    const requestId = ++this.monthlyLoadRequestId;
    const classId = this.monthlyClassId;
    const month = this.selectedMonth;
    const results = document.getElementById('monthlyAttendanceResults');
    if (results) results.innerHTML = `<p class="text-muted">${t('common.loading')}</p>`;
    this.monthlyData = null;
    this.updateMonthlyExportButtons();

    try {
      let report;
      try {
        report = await api.getMonthlyAttendance({ classId, month });
      } catch (error) {
        if (error.status !== 404) throw error;
        console.warn('Monthly attendance endpoint returned 404; using fallback APIs.');
        report = await this.buildMonthlyAttendanceFallback(classId, month);
      }
      if (
        requestId !== this.monthlyLoadRequestId
        || String(classId) !== String(this.monthlyClassId)
        || month !== this.selectedMonth
      ) return;
      this.monthlyData = report;
      const currentResults = document.getElementById('monthlyAttendanceResults');
      if (currentResults) currentResults.innerHTML = this.renderMonthlyAttendanceSheet(report);
      this.updateMonthlyExportButtons();
    } catch (error) {
      console.error('Failed to load monthly attendance:', error);
      if (
        requestId !== this.monthlyLoadRequestId
        || String(classId) !== String(this.monthlyClassId)
        || month !== this.selectedMonth
      ) return;
      const currentResults = document.getElementById('monthlyAttendanceResults');
      if (currentResults) currentResults.innerHTML = `<p class="text-muted">${t('messages.error')}</p>`;
      toast.error(t('messages.error'));
    }
  }

  async buildMonthlyAttendanceFallback(classId, month) {
    const [firstPage, attendanceResult] = await Promise.all([
      api.getStudents({ classId, status: 'active', limit: 100, page: 1 }),
      api.getAttendance({ classId, month }),
    ]);
    const firstPageStudents = Array.isArray(firstPage) ? firstPage : firstPage?.students || [];
    const total = Number(firstPage?.total) || firstPageStudents.length;
    const totalPages = Array.isArray(firstPage)
      ? 1
      : Math.max(Number(firstPage?.totalPages) || 1, Math.ceil(total / 100));
    const remainingPages = await Promise.all(
      Array.from({ length: Math.max(0, totalPages - 1) }, (_, index) =>
        api.getStudents({ classId, status: 'active', limit: 100, page: index + 2 })
      )
    );
    const students = [
      ...firstPageStudents,
      ...remainingPages.flatMap(page => Array.isArray(page) ? page : page?.students || []),
    ]
      .filter(student => student.status === 'active')
      .sort((left, right) =>
        String(left.code || left.studentCode || '').localeCompare(String(right.code || right.studentCode || ''))
      );
    const attendanceRecords = Array.isArray(attendanceResult)
      ? attendanceResult
      : attendanceResult?.records || [];
    const [year, monthNumber] = month.split('-').map(Number);
    const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
    const weekdayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const days = Array.from({ length: daysInMonth }, (_, index) => {
      const day = index + 1;
      const weekday = weekdayNames[new Date(Date.UTC(year, monthNumber - 1, day)).getUTCDay()];
      return {
        day,
        dateStr: `${month}-${String(day).padStart(2, '0')}`,
        weekday,
        isSunday: weekday === 'Sun',
      };
    });
    const studentRows = new Map(students.map(student => {
      const dailyStatus = Object.fromEntries(days.map(day => [String(day.day), null]));
      return [String(student._id), {
        _id: student._id,
        studentCode: student.code || student.studentCode || '',
        khmerName: student.nameKh || student.khmerName || '',
        englishName: student.nameEn || student.englishName || '',
        gender: student.gender,
        dailyStatus,
        presentCount: 0,
        lateCount: 0,
        excusedCount: 0,
        absentCount: 0,
        totalAbsence: 0,
      }];
    }));
    const dailyTotals = Object.fromEntries(days.map(day => [
      String(day.day),
      { present: 0, late: 0, excused: 0, absent: 0 },
    ]));

    attendanceRecords.forEach(record => {
      const recordDate = String(record.date || '').slice(0, 10);
      if (!recordDate.startsWith(`${month}-`)) return;
      const recordClassId = record.classId?._id || record.classId;
      if (recordClassId && String(recordClassId) !== String(classId)) return;
      const recordStudentId = record.studentId?._id || record.studentId;
      const student = studentRows.get(String(recordStudentId));
      const day = Number(recordDate.slice(-2));
      if (!student || !dailyTotals[String(day)]) return;
      const status = record.status === 'permission' ? 'excused' : record.status;
      if (!['present', 'late', 'excused', 'absent'].includes(status)) return;
      student.dailyStatus[String(day)] = status;
      student[`${status}Count`]++;
      dailyTotals[String(day)][status]++;
    });

    const studentList = [...studentRows.values()];
    studentList.forEach(student => {
      student.totalAbsence = student.excusedCount + student.absentCount;
    });
    const summary = studentList.reduce((result, student) => {
      result.presentCount += student.presentCount;
      result.lateCount += student.lateCount;
      result.excusedCount += student.excusedCount;
      result.absentCount += student.absentCount;
      return result;
    }, { presentCount: 0, lateCount: 0, excusedCount: 0, absentCount: 0 });
    summary.totalAbsence = summary.excusedCount + summary.absentCount;
    summary.daily = dailyTotals;

    return {
      classId,
      class: this.classes.find(item => String(item._id) === String(classId)) || { _id: classId, name: '' },
      month,
      days,
      students: studentList,
      summary,
    };
  }

  updateMonthlyExportButtons() {
    const disabled = !this.hasCurrentMonthlyData();
    ['exportMonthlyAttendanceCsv', 'printMonthlyAttendance'].forEach(id => {
      const button = document.getElementById(id);
      if (button) button.disabled = disabled;
    });
  }

  renderMonthlyAttendanceSheet(report) {
    const monthLabel = escapeHtml(report.month);
    const days = report.days || [];
    const totals = report.summary || {
      presentCount: 0,
      lateCount: 0,
      excusedCount: 0,
      absentCount: 0,
      totalAbsence: 0,
      daily: {},
    };
    const statusLabels = {
      present: t('attendance.present'),
      late: t('attendance.late'),
      excused: t('attendance.excused'),
      absent: t('attendance.absent'),
    };
    const statusBadges = { present: '✓', late: 'យ', excused: 'ច', absent: 'អ' };
    const students = report.students || [];

    return `
      <article class="monthly-register-sheet">
        <header class="monthly-register-heading">
          <div>
            <p>Sala Smart</p>
            <h2>Sala Smart — បញ្ជីវត្តមានប្រចាំខែ</h2>
          </div>
          <div class="monthly-register-period">
            <span>${t('classes.className')}</span>
            <strong>${escapeHtml(report.class?.name || '—')}</strong>
            <span>${t('common.month')}</span>
            <strong>${monthLabel}</strong>
          </div>
        </header>
        <div class="monthly-attendance-legend" aria-label="${t('attendance.status')}">
          <span><b class="is-present">✓</b>${t('attendance.present')}</span>
          <span><b class="is-late">យ</b>${t('attendance.late')}</span>
          <span><b class="is-excused">ច</b>${t('attendance.excused')}</span>
          <span><b class="is-absent">អ</b>${t('attendance.absent')}</span>
          <span><b class="is-unrecorded">—</b>${t('attendance.notRecorded')}</span>
          <span class="monthly-register-sunday-key">ឈប់ · Sun</span>
        </div>
        <div class="monthly-attendance-scroll" role="region" tabindex="0" aria-label="${t('attendance.monthlyAttendanceSheet')}">
          <table class="monthly-attendance-table">
            <thead>
              <tr>
                <th class="monthly-sticky-left monthly-col-number">ល.រ</th>
                <th class="monthly-sticky-left monthly-col-code">អត្តលេខ</th>
                <th class="monthly-sticky-left monthly-col-name">គោត្តនាម និងនាម</th>
                <th class="monthly-sticky-left monthly-col-gender">ភេទ</th>
                ${days.map(day => `
                  <th class="monthly-day-column${day.isSunday ? ' is-sunday' : ''}">
                    <span>${day.day}</span>
                    <small>${escapeHtml(day.weekday)}</small>
                    ${day.isSunday ? '<em>ឈប់</em>' : ''}
                  </th>
                `).join('')}
                <th class="monthly-sticky-right monthly-total-present">${t('attendance.present')}</th>
                <th class="monthly-sticky-right monthly-total-late">${t('attendance.late')}</th>
                <th class="monthly-sticky-right monthly-total-excused">${t('attendance.excused')}</th>
                <th class="monthly-sticky-right monthly-total-absent">${t('attendance.absent')}</th>
                <th class="monthly-sticky-right monthly-total-absence">${t('attendance.totalAbsence')}</th>
              </tr>
            </thead>
            <tbody>
              ${students.length ? students.map((student, index) => `
                <tr>
                  <td class="monthly-sticky-left monthly-col-number">${index + 1}</td>
                  <td class="monthly-sticky-left monthly-col-code">${escapeHtml(student.studentCode || student.code || '—')}</td>
                  <td class="monthly-sticky-left monthly-col-name">
                    <span>${escapeHtml(student.khmerName || '—')}</span>
                    ${student.englishName ? `<small>${escapeHtml(student.englishName)}</small>` : ''}
                  </td>
                  <td class="monthly-sticky-left monthly-col-gender">${student.gender === 'male' ? t('students.male') : student.gender === 'female' ? t('students.female') : '—'}</td>
                  ${days.map(day => {
                    const status = student.dailyStatus?.[String(day.day)] || null;
                    return `
                      <td class="monthly-day-cell${day.isSunday ? ' is-sunday' : ''}">
                        <span class="monthly-status-badge ${status ? `is-${status}` : 'is-unrecorded'}"
                          title="${escapeHtml(status ? statusLabels[status] : t('attendance.notRecorded'))}">
                          ${status ? statusBadges[status] : '—'}
                        </span>
                      </td>
                    `;
                  }).join('')}
                  <td class="monthly-sticky-right monthly-total-present">${student.presentCount || 0}</td>
                  <td class="monthly-sticky-right monthly-total-late">${student.lateCount || 0}</td>
                  <td class="monthly-sticky-right monthly-total-excused">${student.excusedCount || 0}</td>
                  <td class="monthly-sticky-right monthly-total-absent">${student.absentCount || 0}</td>
                  <td class="monthly-sticky-right monthly-total-absence">${student.totalAbsence || 0}</td>
                </tr>
              `).join('') : `
                <tr><td class="monthly-empty-cell" colspan="${days.length + 9}">${t('attendance.noStudentsForMonth')}</td></tr>
              `}
            </tbody>
            ${students.length ? `
              <tfoot>
                <tr>
                  <th colspan="4" class="monthly-sticky-left monthly-summary-label">${t('common.total')}</th>
                  ${days.map(day => {
                    const daily = totals.daily?.[String(day.day)] || {};
                    const dailyTitle = `${t('attendance.present')}: ${daily.present || 0}, ${t('attendance.late')}: ${daily.late || 0}, ${t('attendance.excused')}: ${daily.excused || 0}, ${t('attendance.absent')}: ${daily.absent || 0}`;
                    return `<td class="monthly-day-total${day.isSunday ? ' is-sunday' : ''}" title="${escapeHtml(dailyTitle)}">${daily.present || 0}/${daily.late || 0}/${daily.excused || 0}/${daily.absent || 0}</td>`;
                  }).join('')}
                  <th class="monthly-sticky-right monthly-total-present">${totals.presentCount || 0}</th>
                  <th class="monthly-sticky-right monthly-total-late">${totals.lateCount || 0}</th>
                  <th class="monthly-sticky-right monthly-total-excused">${totals.excusedCount || 0}</th>
                  <th class="monthly-sticky-right monthly-total-absent">${totals.absentCount || 0}</th>
                  <th class="monthly-sticky-right monthly-total-absence">${totals.totalAbsence || 0}</th>
                </tr>
              </tfoot>
            ` : ''}
          </table>
        </div>
        <p class="monthly-daily-totals-note">${t('attendance.dailyTotalsLegend')}: ${t('attendance.present')} / ${t('attendance.late')} / ${t('attendance.excused')} / ${t('attendance.absent')}</p>
      </article>
    `;
  }

  exportMonthlyAttendanceCsv() {
    if (!this.hasCurrentMonthlyData()) {
      toast.error(t('attendance.loadMonthlyAttendance'));
      return;
    }

    const report = this.monthlyData;
    const statusValues = { present: '✓', late: 'យ', excused: 'ច', absent: 'អ' };
    const genderLabels = {
      male: t('students.male'),
      female: t('students.female'),
    };
    const csvRows = [
      [
        'Sala Smart — បញ្ជីវត្តមានប្រចាំខែ',
      ],
      [
        `${report.class?.name || ''}`,
        `${t('common.month')}: ${report.month}`,
      ],
      [],
      [t('attendance.dailyTotalsLegend')],
      [
        'ល.រ',
        'អត្តលេខ',
        'គោត្តនាម និងនាម',
        'ឈ្មោះអង់គ្លេស',
        'ភេទ',
        ...report.days.map(day => `${day.day} ${day.weekday}`),
        t('attendance.present'),
        t('attendance.late'),
        t('attendance.excused'),
        t('attendance.absent'),
        t('attendance.totalAbsence'),
      ],
      ...report.students.map((student, index) => [
        index + 1,
        student.studentCode || '',
        student.khmerName || '',
        student.englishName || '',
        genderLabels[student.gender] || '',
        ...report.days.map(day => statusValues[student.dailyStatus?.[String(day.day)]] || ''),
        student.presentCount || 0,
        student.lateCount || 0,
        student.excusedCount || 0,
        student.absentCount || 0,
        student.totalAbsence || 0,
      ]),
      [
        '',
        '',
        t('common.total'),
        '',
        '',
        ...report.days.map(day => {
          const daily = report.summary?.daily?.[String(day.day)] || {};
          return `${daily.present || 0}/${daily.late || 0}/${daily.excused || 0}/${daily.absent || 0}`;
        }),
        report.summary?.presentCount || 0,
        report.summary?.lateCount || 0,
        report.summary?.excusedCount || 0,
        report.summary?.absentCount || 0,
        report.summary?.totalAbsence || 0,
      ],
    ];
    const csv = `\uFEFF${csvRows.map(row => row.map(csvEscape).join(',')).join('\r\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const className = (report.class?.name || 'class').replace(/[<>:"/\\|?*]/g, '-');
    link.href = url;
    link.download = `attendance-${className}-${report.month}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  printMonthlyAttendance() {
    if (!this.hasCurrentMonthlyData()) {
      toast.error(t('attendance.loadMonthlyAttendance'));
      return;
    }

    const printArea = document.createElement('main');
    printArea.id = 'monthlyAttendancePrint';
    printArea.className = 'monthly-attendance-print';
    printArea.innerHTML = this.renderMonthlyAttendanceSheet(this.monthlyData);
    document.body.appendChild(printArea);
    document.body.classList.add('printing-monthly-attendance');
    try {
      window.print();
    } catch (error) {
      console.error('Failed to print monthly attendance:', error);
      toast.error(t('messages.error'));
    } finally {
      document.body.classList.remove('printing-monthly-attendance');
      printArea.remove();
    }
  }

  renderOwnerAttendance() {
    const records = this.attendanceData || [];
    const canNotify = app.user?.role === 'owner';
    const selectedClass = this.classes.find(classDoc => String(classDoc._id) === String(this.selectedClassId));
    const recordedStudentIds = new Set(records.map(record => getId(record.studentId)));
    const unrecordedStudents = this.selectedClassId
      ? this.enrolledStudents.filter(student => !recordedStudentIds.has(String(student._id)))
      : [];
    const displayRecords = [
      ...records,
      ...unrecordedStudents.map(student => ({
        studentId: student,
        classId: selectedClass,
        date: this.selectedDate,
        status: 'not-recorded',
        notRecorded: true,
      })),
    ];
    const present = records.filter(record => record.status === 'present').length;
    const late = records.filter(record => record.status === 'late').length;
    const excused = records.filter(record => ['excused', 'permission'].includes(record.status)).length;
    const absent = records.filter(record => record.status === 'absent').length;
    const totalStudents = this.selectedClassId ? this.enrolledStudents.length : records.length;
    const rate = totalStudents ? Math.round(((present + late) / totalStudents) * 1000) / 10 : 0;
    const showEnrollmentSummary = this.selectedClassId && (!records.length || unrecordedStudents.length);

    return `
      <div class="report-summary kpi-grid">
        <div class="summary-item"><span class="summary-label">${t('attendance.present')}</span><span class="summary-value text-success">${present}</span></div>
        <div class="summary-item"><span class="summary-label">${t('attendance.late')}</span><span class="summary-value text-warning">${late}</span></div>
        <div class="summary-item"><span class="summary-label">${t('attendance.excused')}</span><span class="summary-value text-warning">${excused}</span></div>
        <div class="summary-item"><span class="summary-label">${t('attendance.absent')}</span><span class="summary-value text-danger">${absent}</span></div>
        <div class="summary-item"><span class="summary-label">${t('attendance.attendanceRate')}</span><span class="summary-value">${rate}%</span></div>
      </div>
      ${showEnrollmentSummary ? `
        <p class="attendance-enrollment-summary" role="status">
          ${this.enrolledStudents.length
            ? t('attendance.unrecordedSummary', {
              className: selectedClass?.name || '—',
              count: this.enrolledStudents.length,
              unrecorded: unrecordedStudents.length,
              date: this.selectedDate,
            })
            : t('attendance.noStudentsEnrolled', { className: selectedClass?.name || '—' })}
        </p>
      ` : ''}
      <div class="table-wrapper table-responsive">
        <table class="table">
          <thead>
            <tr>
              ${canNotify ? `<th><input type="checkbox" id="selectAllAttendance" aria-label="${t('common.selectAll')}"></th>` : ''}
              <th>${t('attendance.selectDate')}</th>
              <th>${t('classes.className')}</th>
              <th>${t('attendance.studentName')}</th>
              <th>${t('attendance.status')}</th>
              <th>${t('attendance.teacherNote')}</th>
              <th>${t('attendance.recordedBy')}</th>
              <th>${t('attendance.sentToParents')}</th>
            </tr>
          </thead>
          <tbody>
            ${displayRecords.length ? displayRecords.map(record => {
              const eligible = canNotify && Boolean(record._id) && isAlertStatus(record.status) && !record.sentToParent && !record.sentToParents && !record.sentToFamily;
              return `
                <tr>
                  ${canNotify ? `<td><input type="checkbox" class="attendance-notify-check" value="${record._id || ''}" ${eligible ? '' : 'disabled'}></td>` : ''}
                  <td>${escapeHtml(record.date)}</td>
                  <td>${escapeHtml(record.classId?.name || selectedClass?.name || '—')}</td>
                  <td>${escapeHtml(record.studentId?.nameKh || record.studentId?.code || '—')}</td>
                  <td>${record.notRecorded
                    ? `<span class="badge badge-neutral">${t('attendance.notRecorded')}</span>`
                    : Badge.renderAttendanceStatus(record.status === 'permission' ? 'excused' : record.status)}</td>
                  <td>${escapeHtml(record.teacherNote || record.note || '—')}</td>
                  <td>${escapeHtml(record.recordedBy?.name || record.markedBy?.name || '—')}</td>
                  <td>${record.notRecorded
                    ? '—'
                    : record.sentToParent || record.sentToParents || record.sentToFamily
                      ? `${t('attendance.sentToParents')} ${escapeHtml(app.formatShortDate(record.notifiedAt || record.sentToParentsAt || record.sentAt))}`
                      : t('attendance.notSentToParents')}</td>
                </tr>
              `;
            }).join('') : `
              <tr><td colspan="${canNotify ? 8 : 7}" class="text-center text-muted">${t('attendance.noAttendanceData')}</td></tr>
            `}
          </tbody>
        </table>
      </div>
    `;
  }

  renderAttendanceSummary() {
    const counts = { present: 0, late: 0, excused: 0, absent: 0 };
    for (const student of this.students) {
      const attendance = this.attendanceData.find(record => getId(record.studentId) === String(student._id));
      const status = normalizeStatus(attendance?.status || 'present');
      if (counts[status] !== undefined) counts[status]++;
    }
    const rate = this.students.length
      ? Math.round(((counts.present + counts.late) / this.students.length) * 1000) / 10
      : 0;

    return `
      <div class="report-summary kpi-grid">
        <div class="summary-item"><span class="summary-label">${t('attendance.present')}</span><span class="summary-value text-success">${counts.present}</span></div>
        <div class="summary-item"><span class="summary-label">${t('attendance.late')}</span><span class="summary-value text-warning">${counts.late}</span></div>
        <div class="summary-item"><span class="summary-label">${t('attendance.excused')}</span><span class="summary-value text-warning">${counts.excused}</span></div>
        <div class="summary-item"><span class="summary-label">${t('attendance.absent')}</span><span class="summary-value text-danger">${counts.absent}</span></div>
        <div class="summary-item"><span class="summary-label">${t('attendance.attendanceRate')}</span><span class="summary-value">${rate}%</span></div>
      </div>
    `;
  }

  async loadOwnerAttendance() {
    const requestId = ++this.loadRequestId;
    const classId = this.selectedClassId;
    const date = this.selectedDate;
    try {
      const params = { date };
      if (classId) params.classId = classId;
      const [attendanceResult, enrolledStudents] = await Promise.all([
        api.getAttendance(params),
        classId ? this.loadClassStudents(classId) : Promise.resolve([]),
      ]);
      if (requestId !== this.loadRequestId) return;
      this.attendanceData = Array.isArray(attendanceResult) ? attendanceResult : [];
      this.enrolledStudents = enrolledStudents;
      const results = document.getElementById('ownerAttendanceResults');
      if (results) results.innerHTML = this.renderOwnerAttendance();
      this.updateNotifyControls();
    } catch (error) {
      console.error('Failed to load school attendance:', error);
      toast.error(t('messages.error'));
    }
  }

  updateNotifyControls() {
    const button = document.getElementById('notifyParentsBtn');
    if (!button) return;
    const eligible = this.attendanceData.some(record => isAlertStatus(record.status) && !record.sentToParent && !record.sentToParents && !record.sentToFamily);
    button.disabled = !eligible;
    button.textContent = `${t('attendance.notifyParents')} (${document.querySelectorAll('.attendance-notify-check:checked').length || (eligible ? t('attendance.allPending') : 0)})`;
  }

  async notifyParents() {
    const attendanceIds = [...document.querySelectorAll('.attendance-notify-check:checked')]
      .map(input => input.value);
    const payload = attendanceIds.length
      ? { attendanceIds }
      : { date: this.selectedDate, classId: this.selectedClassId || undefined };

    try {
      const result = await api.notifyAttendance(payload);
      toast.success(`${t('attendance.notificationsSent')}: ${result.sent}`);
      await this.loadOwnerAttendance();
    } catch (error) {
      console.error('Failed to notify parents:', error);
      toast.error(t('messages.error'));
    }
  }

  renderAttendanceGrid() {
    if (!this.students.length) {
      return `<p class="text-center text-muted">${t('attendance.noClassSelected')}</p>`;
    }

    const statuses = [
      { value: 'present', label: t('attendance.present'), class: 'btn-success' },
      { value: 'late', label: t('attendance.late'), class: 'btn-primary' },
      { value: 'excused', label: t('attendance.excused'), class: 'btn-warning' },
      { value: 'absent', label: t('attendance.absent'), class: 'btn-danger' },
    ];
    const quickReasons = [
      t('attendance.quickReasons.sick'),
      t('attendance.quickReasons.family'),
      t('attendance.quickReasons.late'),
      t('attendance.quickReasons.noNotice'),
    ];

    return `
      <div class="attendance-header">
        <div class="attendance-col student-col">${t('students.nameKhmer')}</div>
        ${statuses.map(s => `<div class="attendance-col status-col">${s.label}</div>`).join('')}
      </div>
      <div class="attendance-rows">
        ${this.students.map(student => {
          const currentRecord = this.attendanceData.find(a => getId(a.studentId) === String(student._id));
          const currentStatus = normalizeStatus(currentRecord?.status || 'present');
          const showQuickReasons = ['late', 'excused', 'absent'].includes(currentStatus);
          return `
            <div class="attendance-row" data-student-id="${student._id}">
              <div class="attendance-col student-col">
                <div class="student-info">
                  <div class="student-identity">
                    <span class="student-code">${escapeHtml(student.code || student.studentCode || '')}</span>
                    <span class="student-name">${escapeHtml(formatDisplayName(student))}</span>
                  </div>
                  ${currentRecord?.sentToFamily || currentRecord?.sentToParents ? `<span class="badge badge-success">${t('attendance.sentToParents')}</span>` : ''}
                </div>
                <div class="student-note-area">
                  <div class="teacher-note-wrapper">
                    <svg class="teacher-note-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                      <path d="M12 20h9"></path>
                      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"></path>
                    </svg>
                    <input type="text" class="attendance-note teacher-note-input" data-student-id="${student._id}" value="${escapeHtml(currentRecord?.teacherNote || currentRecord?.note || '')}" maxlength="500" placeholder="${t('attendance.teacherNotePlaceholder')}" aria-label="${t('attendance.teacherNote')}">
                  </div>
                  <div class="teacher-note-quick-reasons${showQuickReasons ? ' is-visible' : ''}" aria-label="${t('attendance.quickReasonLabel')}" aria-hidden="${!showQuickReasons}">
                    <span class="teacher-note-quick-label">${t('attendance.quickReasonLabel')}</span>
                    <div class="teacher-note-quick-chips">
                      ${quickReasons.map(reason => `
                        <button type="button" class="teacher-note-quick-reason" data-note-reason="${escapeHtml(reason)}">${escapeHtml(reason)}</button>
                      `).join('')}
                    </div>
                  </div>
                </div>
              </div>
              ${statuses.map(s => `
                <div class="attendance-col status-col">
                  <button type="button"
                    class="btn ${s.class} btn-attendance ${currentStatus === s.value ? 'active' : ''}"
                    data-student-id="${student._id}"
                    data-status="${s.value}"
                    aria-pressed="${currentStatus === s.value}"
                  >
                    ${s.label}
                  </button>
                </div>
              `).join('')}
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  async loadAttendance() {
    const requestId = ++this.loadRequestId;
    if (!this.selectedClassId) return;

    const classId = this.selectedClassId;
    const date = this.selectedDate;
    try {
      const [studentsResult, attendanceResult] = await Promise.all([
        this.loadClassStudents(classId),
        api.getAttendance({ classId, date }),
      ]);
      if (requestId !== this.loadRequestId) return;
      this.students = studentsResult;
      this.attendanceData = attendanceResult || [];

      // Update grid
      const grid = document.getElementById('attendanceGrid');
      if (grid) {
        grid.innerHTML = this.renderAttendanceGrid();
        this.bindAttendanceButtons();
      }
    } catch (error) {
      console.error('Failed to load attendance:', error);
      toast.error(t('messages.error'));
    }
  }

  async loadClassStudents(classId) {
    const firstPage = await api.getStudents({ classId, status: 'active', limit: 100 });
    const remainingPages = await Promise.all(
      Array.from({ length: Math.max(0, (firstPage?.totalPages || 1) - 1) }, (_, index) =>
        api.getStudents({ classId, status: 'active', limit: 100, page: index + 2 })
      )
    );
    return [
      ...(firstPage?.students || []),
      ...remainingPages.flatMap(page => page.students || []),
    ];
  }

  bindAttendanceButtons() {
    document.querySelectorAll('.btn-attendance').forEach(btn => {
      btn.addEventListener('click', () => {
        const studentId = btn.dataset.studentId;
        const status = btn.dataset.status;

        // Update visual state
        document.querySelectorAll(`.btn-attendance[data-student-id="${studentId}"]`).forEach(b => {
          b.classList.remove('active');
          b.setAttribute('aria-pressed', 'false');
        });
        btn.classList.add('active');
        btn.setAttribute('aria-pressed', 'true');

        // Update internal data
        const existing = this.attendanceData.find(record => getId(record.studentId) === studentId);
        if (existing) {
          existing.status = status;
        } else {
          this.attendanceData.push({
            studentId,
            classId: this.selectedClassId,
            date: this.selectedDate,
            status,
            note: '',
            teacherNote: '',
          });
        }
        const row = btn.closest('.attendance-row');
        const quickReasons = row?.querySelector('.teacher-note-quick-reasons');
        const showQuickReasons = ['late', 'excused', 'absent'].includes(status);
        quickReasons?.classList.toggle('is-visible', showQuickReasons);
        quickReasons?.setAttribute('aria-hidden', String(!showQuickReasons));
        const summary = document.getElementById('attendanceSummary');
        if (summary) summary.innerHTML = this.renderAttendanceSummary();
      });
    });

    document.querySelectorAll('.attendance-note').forEach(input => {
      input.addEventListener('input', () => {
        const studentId = input.dataset.studentId;
        let record = this.attendanceData.find(item => getId(item.studentId) === studentId);
        if (!record) {
          record = {
            studentId,
            classId: this.selectedClassId,
            date: this.selectedDate,
            status: 'present',
            note: '',
            teacherNote: '',
          };
          this.attendanceData.push(record);
        }
        record.note = input.value;
        record.teacherNote = input.value;
      });
    });

    document.querySelectorAll('.teacher-note-quick-reason').forEach(button => {
      button.addEventListener('click', () => {
        const input = button.closest('.attendance-row')?.querySelector('.teacher-note-input');
        if (!input) return;

        const reason = button.dataset.noteReason || '';
        const currentNote = input.value.trim();
        if (currentNote.includes(reason)) {
          input.focus();
          return;
        }
        input.value = currentNote ? `${currentNote}; ${reason}` : reason;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.focus();
      });
    });
  }

  async switchAttendanceView(view) {
    if (!['daily', 'monthly'].includes(view) || this.activeView === view) return;
    this.activeView = view;
    this.container.innerHTML = this.getHTML();
    this.bindEvents();
    if (view === 'monthly') {
      await this.loadMonthlyAttendance();
    } else if (app.user?.role === 'teacher' && this.selectedClassId) {
      await this.loadAttendance();
    } else if (['owner', 'admin'].includes(app.user?.role)) {
      await this.loadOwnerAttendance();
    }
  }

  bindEvents() {
    document.querySelectorAll('[data-attendance-view]').forEach(button => {
      button.addEventListener('click', () => this.switchAttendanceView(button.dataset.attendanceView));
    });

    const monthlyForm = document.getElementById('monthlyAttendanceFilter');
    monthlyForm?.addEventListener('submit', event => {
      event.preventDefault();
      this.monthlyClassId = monthlyForm.elements.classId.value || null;
      this.selectedMonth = monthlyForm.elements.month.value || this.selectedMonth;
      this.loadMonthlyAttendance();
    });
    monthlyForm?.querySelectorAll('#monthlyAttendanceClass, #monthlyAttendanceMonth').forEach(input => {
      input.addEventListener('change', () => {
        this.monthlyLoadRequestId++;
        this.monthlyClassId = monthlyForm.elements.classId.value || null;
        this.selectedMonth = monthlyForm.elements.month.value || this.selectedMonth;
        this.monthlyData = null;
        this.updateMonthlyExportButtons();
        const results = document.getElementById('monthlyAttendanceResults');
        if (results && !this.hasCurrentMonthlyData()) {
          results.innerHTML = `<p class="text-muted">${t('attendance.loadMonthlyAttendance')}</p>`;
        }
      });
    });
    document.getElementById('exportMonthlyAttendanceCsv')?.addEventListener('click', () => this.exportMonthlyAttendanceCsv());
    document.getElementById('printMonthlyAttendance')?.addEventListener('click', () => this.printMonthlyAttendance());

    // Class/date selection form
    const attendanceSelectForm = document.getElementById('attendanceSelectForm');
    const loadSelectedAttendance = async () => {
      this.selectedClassId = attendanceSelectForm?.elements.classId.value || null;
      this.selectedDate = attendanceSelectForm?.elements.date.value || this.selectedDate;
      if (!this.selectedClassId || !this.selectedDate) return;
      await this.loadAttendance();
    };
    attendanceSelectForm?.addEventListener('submit', async event => {
      event.preventDefault();
      await loadSelectedAttendance();
    });
    attendanceSelectForm?.querySelectorAll('#attendanceClass, #attendanceDate').forEach(input => {
      input.addEventListener('change', loadSelectedAttendance);
    });

    const ownerAttendanceFilter = document.getElementById('ownerAttendanceFilter');
    const loadOwnerFilter = async () => {
      this.selectedClassId = ownerAttendanceFilter?.elements.classId.value || null;
      this.selectedDate = ownerAttendanceFilter?.elements.date.value || this.selectedDate;
      await this.loadOwnerAttendance();
    };
    ownerAttendanceFilter?.addEventListener('submit', async event => {
      event.preventDefault();
      await loadOwnerFilter();
    });
    ownerAttendanceFilter?.querySelectorAll('#ownerAttendanceClass, #ownerAttendanceDate').forEach(input => {
      input.addEventListener('change', loadOwnerFilter);
    });

    const ownerResults = document.getElementById('ownerAttendanceResults');
    ownerResults?.addEventListener('change', event => {
      if (event.target.id === 'selectAllAttendance') {
        ownerResults.querySelectorAll('.attendance-notify-check:not(:disabled)').forEach(input => {
          input.checked = event.target.checked;
        });
      }
      if (event.target.matches('.attendance-notify-check, #selectAllAttendance')) {
        this.updateNotifyControls();
      }
    });
    document.getElementById('notifyParentsBtn')?.addEventListener('click', () => this.notifyParents());

    // All present button
    document.getElementById('allPresentBtn')?.addEventListener('click', () => {
      document.querySelectorAll('.btn-attendance[data-status="present"]').forEach(btn => {
        btn.click();
      });
    });

    // Keep Enter from submitting the attendance form unexpectedly.
    document.getElementById('attendanceForm')?.addEventListener('submit', event => event.preventDefault());
    document.querySelectorAll('[data-save-attendance]').forEach(button => {
      button.addEventListener('click', () => {
        this.saveAttendance(button.dataset.saveAttendance);
      });
    });
    document.getElementById('attendancePdfBtn')?.addEventListener('click', () => this.printAttendanceReport());

  }

  async saveAttendance(action) {
    if (!this.selectedClassId || !this.students.length) return;

    // Ensure all students have a status
    const records = this.students.map(student => {
      const existing = this.attendanceData.find(record => getId(record.studentId) === String(student._id));
      return {
        studentId: student._id,
        status: normalizeStatus(existing?.status || 'present'),
        teacherNote: existing?.teacherNote || existing?.note || '',
      };
    });

    try {
      await api.saveAttendance(this.selectedClassId, this.selectedDate, records, {
        sentToOwner: action === 'owner',
        sentToParents: action === 'parents',
      });
      await this.loadAttendance();
      toast.success(action === 'owner'
        ? t('attendance.sentToOwnerSuccess')
        : t('attendance.sentToParentsSuccess'));
    } catch (error) {
      console.error('Failed to save attendance:', error);
      toast.error(t('messages.error'));
    }
  }

  printAttendanceReport() {
    if (!this.selectedClassId || !this.students.length) {
      toast.error(t('attendance.noClassSelected'));
      return;
    }

    const classDoc = this.classes.find(item => String(item._id) === String(this.selectedClassId));
    const records = this.students.map(student => {
      const current = this.attendanceData.find(record => getId(record.studentId) === String(student._id));
      return {
        student,
        status: normalizeStatus(current?.status || 'present'),
        note: current?.teacherNote || current?.note || '',
      };
    });
    const counts = records.reduce((summary, record) => {
      summary[record.status] = (summary[record.status] || 0) + 1;
      return summary;
    }, { present: 0, excused: 0, absent: 0 });
    const report = document.createElement('section');
    report.className = 'attendance-print-report';
    report.id = 'attendancePrintReport';
    report.innerHTML = `
      <article class="attendance-print-sheet">
        <header class="attendance-print-header">
          <strong>Sala Smart</strong>
          <h1>Sala Smart — របាយការណ៍វត្តមានប្រចាំថ្ងៃ</h1>
          <p>Daily Attendance Report · របាយការណ៍វត្តមានប្រចាំថ្ងៃ</p>
        </header>
        <section class="attendance-print-meta">
          <div><span>សាលា / School</span><strong>Sala Smart</strong></div>
          <div><span>ថ្នាក់ / Class</span><strong>${escapeHtml(classDoc?.name || '—')}</strong></div>
          <div><span>កាលបរិច្ឆេទ / Date</span><strong>${escapeHtml(this.selectedDate)}</strong></div>
          <div><span>គ្រូបង្រៀន / Teacher</span><strong>${escapeHtml(app.user?.name || '—')}</strong></div>
        </section>
        <section class="attendance-print-summary" aria-label="Attendance summary">
          <div><span>មានវត្តមាន / Present</span><strong>${counts.present}</strong></div>
          <div><span>សុំច្បាប់ / Excused</span><strong>${counts.excused}</strong></div>
          <div><span>អវត្តមាន / Absent</span><strong>${counts.absent}</strong></div>
          <div><span>សរុប / Total</span><strong>${records.length}</strong></div>
        </section>
        <table class="attendance-print-table">
          <thead>
            <tr>
              <th>ល.រ</th>
              <th>លេខកូដ</th>
              <th>ឈ្មោះសិស្ស</th>
              <th>ស្ថានភាព</th>
              <th>កំណត់សម្គាល់គ្រូ</th>
            </tr>
          </thead>
          <tbody>
            ${records.map(({ student, status, note }, index) => `
              <tr>
                <td>${index + 1}</td>
                <td>${escapeHtml(student.code || '—')}</td>
                <td>${escapeHtml(formatDisplayName(student))}</td>
                <td>${escapeHtml(t(`attendance.${status}`))}</td>
                <td>${escapeHtml(note || '—')}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
        <footer class="attendance-print-signatures">
          <div><span>គ្រូបង្រៀន / Teacher</span><i></i></div>
          <div><span>ម្ចាស់សាលា / School Owner</span><i></i></div>
        </footer>
      </article>
    `;

    const previousReport = document.getElementById('attendancePrintReport');
    previousReport?.remove();
    document.body.appendChild(report);
    document.body.classList.add('printing-attendance-report');
    try {
      window.print();
    } catch (error) {
      console.error('Failed to print attendance report:', error);
      toast.error(t('messages.error'));
    } finally {
      document.body.classList.remove('printing-attendance-report');
      report.remove();
    }
  }

  destroy() {
    this.modal?.close();
  }
}

function getId(value) {
  return String(value?._id || value || '');
}

function formatDisplayName(student) {
  const isEnglish = getLanguage() === 'en';
  const preferredName = isEnglish
    ? student.englishName || student.nameEn
    : student.khmerName || student.nameKh;
  const fallbackName = isEnglish
    ? student.khmerName || student.nameKh
    : student.englishName || student.nameEn;
  const rawName = String(preferredName || fallbackName || student.fullName || student.name || '').trim();
  if (!rawName) return '—';
  if (isEnglish) return rawName.match(/\(([^()]*)\)\s*$/)?.[1]?.trim() || rawName;
  return rawName.replace(/\s*\([^)]*\)\s*$/, '').trim() || rawName;
}

function normalizeStatus(status) {
  return status === 'permission' ? 'excused' : status;
}

function isAlertStatus(status) {
  return ['absent', 'excused', 'permission'].includes(status);
}

function escapeHtml(value) {
  const element = document.createElement('div');
  element.textContent = value == null ? '' : String(value);
  return element.innerHTML;
}

function csvEscape(value) {
  const text = String(value == null ? '' : value);
  const safeText = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safeText.replace(/"/g, '""')}"`;
}