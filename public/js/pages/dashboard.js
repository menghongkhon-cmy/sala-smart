/**
 * Dashboard Page for Sala Smart
 */

import { app, t } from '../app.js';
import { api } from '../api.js';
import { toast } from '../components/toast.js';
import { Badge } from '../components/badge.js';
import { getLanguage } from '../lang.js';

export default class DashboardPage {
  constructor(params = {}) {
    this.params = params;
    this.data = null;
    this.chartInstance = null;
    this.container = null;
    this.analyticsRequestId = 0;
    this.selectedMonth = app.getCurrentMonth();
    this.selectedClassId = null;
    this.selectedStudentId = null;
    this.teacherAnalytics = null;
    this.parentAnalytics = null;
  }

  async render(container) {
    this.container = container;
    if (app.user?.role === 'teacher') {
      container.innerHTML = this.getAnalyticsLoading();
      await this.loadTeacherAnalytics();
      return;
    }
    if (app.user?.role === 'parent') {
      container.innerHTML = this.getAnalyticsLoading();
      await this.loadParentAnalytics();
      return;
    }

    container.innerHTML = this.getSkeleton();
    await this.loadData();
    container.innerHTML = this.getHTML();
    this.bindEvents();
    this.renderChart();
  }

  getAnalyticsLoading() {
    return `<section class="page"><div class="card"><div class="card-body">${t('common.loading')}</div></div></section>`;
  }

  async loadTeacherAnalytics() {
    const requestId = ++this.analyticsRequestId;
    const params = { month: this.selectedMonth };
    if (this.selectedClassId) params.classId = this.selectedClassId;

    try {
      const analytics = await api.getTeacherAnalytics(params);
      if (requestId !== this.analyticsRequestId) return;
      this.teacherAnalytics = analytics;
      this.selectedClassId = analytics.classId || null;
      this.renderTeacherDashboard();
    } catch (error) {
      console.error('Failed to load teacher analytics:', error);
      if (requestId !== this.analyticsRequestId) return;
      toast.error(t('messages.error'));
      this.container.innerHTML = `<section class="page"><div class="card"><div class="card-body text-danger">${t('messages.error')}</div></div></section>`;
    }
  }

  renderTeacherDashboard() {
    if (!this.container) return;
    this.container.innerHTML = this.getTeacherHTML();
    this.bindTeacherEvents();
  }

  getTeacherHTML() {
    const analytics = this.teacherAnalytics || {};
    const classes = analytics.classes || [];
    const students = analytics.students || [];
    const scoreStudents = [...students].sort((left, right) =>
      Number(right.totalScore) - Number(left.totalScore)
      || left.fullName.localeCompare(right.fullName)
    );
    const attendanceStudents = [...students].sort((left, right) =>
      Number(right.attendanceRate) - Number(left.attendanceRate)
      || left.fullName.localeCompare(right.fullName)
    );
    const totalSchoolDays = students[0]?.totalSchoolDays || 0;
    const teacherClassName = classes.find(item => String(item._id) === String(this.selectedClassId))?.name
      || classes.find(item => String(item._id) === String(this.selectedClassId))?.fullName
      || t('dashboard.analytics.teacherTitle');

    return `
      <section class="page dashboard-analytics-page">
        <header class="page-header">
          <div>
            <h1>${t('dashboard.analytics.teacherTitle')}</h1>
            <p class="text-muted">${t('dashboard.analytics.teacherDescription')}</p>
          </div>
        </header>

        <div class="analytics-controls teacher-dashboard-controls">
          <label class="analytics-field">
            <span>${t('dashboard.analytics.gradebookMonth')}</span>
            <input id="teacherAnalyticsMonth" type="month" value="${escapeHtml(this.selectedMonth)}">
          </label>
          ${classes.length > 1 ? `
            <label class="analytics-field">
              <span>${t('dashboard.analytics.class')}</span>
              <select id="teacherAnalyticsClass">
                ${classes.map(classDoc => `
                  <option value="${escapeHtml(classDoc._id)}" ${String(classDoc._id) === String(this.selectedClassId) ? 'selected' : ''}>
                    ${escapeHtml(classDoc.name || classDoc.fullName)}
                  </option>
                `).join('')}
              </select>
            </label>
          ` : ''}
        </div>

        <div class="teacher-analytics-charts">
          <section class="card analytics-chart-card">
            <div class="card-header">
              <h2 class="card-title">${t('dashboard.analytics.scoreChartTitle')}</h2>
              <span class="text-muted">${escapeHtml(teacherClassName)} · ${escapeHtml(this.selectedMonth)}</span>
            </div>
            <div class="card-body">
              ${scoreStudents.length
                ? renderSingleSeriesBarChart(scoreStudents.map(student => {
                  const name = formatDisplayName(student.fullName);
                  return {
                    label: name,
                    value: student.averageScore,
                    colorClass: 'bar-score-only',
                    tooltip: t('dashboard.analytics.scoreBarTooltip', {
                      name,
                      total: formatGradeValue(student.totalScore),
                      average: formatGradeValue(student.averageScore),
                      rank: Number.isInteger(student.rank) ? `#${student.rank}` : '—',
                    }),
                  };
                }), t('dashboard.analytics.scoreChartTitle'))
                : `<p class="text-muted">${t(classes.length ? 'dashboard.analytics.noStudents' : 'dashboard.analytics.noClass')}</p>`}
              <div class="analytics-chart-legend">
                <span><i class="legend-swatch legend-score"></i>${t('dashboard.analytics.averageScore')} (0–100)</span>
              </div>
            </div>
          </section>

          <section class="card analytics-chart-card">
            <div class="card-header">
              <h2 class="card-title">${t('dashboard.analytics.attendanceChartTitle')}</h2>
              <span class="text-muted">${totalSchoolDays === 0
                ? t('dashboard.analytics.noSchoolDaysThisMonth')
                : t('dashboard.analytics.schoolDaysCount', { count: totalSchoolDays })}</span>
            </div>
            <div class="card-body">
              ${attendanceStudents.length
                ? renderSingleSeriesBarChart(attendanceStudents.map(student => {
                  const name = formatDisplayName(student.fullName);
                  const consistency = student.attendanceRate >= 80
                    ? t('dashboard.analytics.consistencyGood')
                    : t('dashboard.analytics.consistencyWatch');
                  return {
                    label: name,
                    value: student.attendanceRate,
                    colorClass: totalSchoolDays === 0
                      ? 'bar-attendance-no-data'
                      : student.attendanceRate >= 80
                        ? 'bar-attendance-good'
                        : student.attendanceRate >= 60
                          ? 'bar-attendance-warn'
                          : 'bar-attendance-low',
                    tooltip: t('dashboard.analytics.attendanceBarTooltip', {
                      name,
                      present: student.presentDays,
                      late: student.lateDays || 0,
                      absent: student.absentDays || 0,
                      rate: student.attendanceRate,
                      consistency,
                    }),
                  };
                }), t('dashboard.analytics.attendanceChartTitle'))
                : `<p class="text-muted">${t(classes.length ? 'dashboard.analytics.noStudents' : 'dashboard.analytics.noClass')}</p>`}
              <div class="analytics-chart-legend">
                <span><i class="legend-swatch legend-attendance"></i>${t('dashboard.analytics.consistencyGood')}</span>
                <span><i class="legend-swatch legend-attendance-warn"></i>${t('dashboard.analytics.consistencyWarning')}</span>
                <span><i class="legend-swatch legend-attendance-low"></i>${t('dashboard.analytics.consistencyLow')}</span>
              </div>
            </div>
          </section>
        </div>

      </section>
    `;
  }

  bindTeacherEvents() {
    this.container.querySelector('#teacherAnalyticsMonth')?.addEventListener('change', event => {
      if (!event.target.value) return;
      this.selectedMonth = event.target.value;
      this.loadTeacherAnalytics();
    });
    this.container.querySelector('#teacherAnalyticsClass')?.addEventListener('change', event => {
      this.selectedClassId = event.target.value || null;
      this.loadTeacherAnalytics();
    });
  }

  async loadParentAnalytics() {
    const requestId = ++this.analyticsRequestId;
    const params = { month: this.selectedMonth };
    if (this.selectedStudentId) params.studentId = this.selectedStudentId;

    try {
      const analytics = await api.getParentAnalytics(params);
      if (requestId !== this.analyticsRequestId) return;
      this.parentAnalytics = analytics;
      this.selectedStudentId = analytics.studentId || null;
      this.renderParentDashboard();
    } catch (error) {
      console.error('Failed to load parent analytics:', error);
      if (requestId !== this.analyticsRequestId) return;
      toast.error(t('messages.error'));
      this.container.innerHTML = `<section class="page"><div class="card"><div class="card-body text-danger">${t('messages.error')}</div></div></section>`;
    }
  }

  renderParentDashboard() {
    if (!this.container) return;
    this.container.innerHTML = this.getParentHTML();
    this.container.querySelector('#parentAnalyticsMonth')?.addEventListener('change', event => {
      if (!event.target.value) return;
      this.selectedMonth = event.target.value;
      this.loadParentAnalytics();
    });
    this.container.querySelector('#parentAnalyticsChild')?.addEventListener('change', event => {
      this.selectedStudentId = event.target.value || null;
      this.loadParentAnalytics();
    });
  }

  getParentHTML() {
    const analytics = this.parentAnalytics || {};
    const children = analytics.children || [];
    const summary = analytics.monthlySummary;
    const trend = analytics.monthlyTrend || [];
    const statusClass = !summary?.hasScore
      ? 'is-ungraded'
      : summary.averageScore >= 80
        ? 'is-high'
        : summary.averageScore >= 60
          ? 'is-average'
          : 'is-low';

    return `
      <section class="page dashboard-analytics-page">
        <header class="page-header">
          <div>
            <h1>${t('dashboard.analytics.parentTitle')}</h1>
            ${analytics.studentName ? `<p class="text-muted">${escapeHtml(formatDisplayName(analytics.studentName))}</p>` : ''}
          </div>
        </header>
        <section class="card analytics-controls-card">
          <div class="card-body">
            <div class="analytics-controls">
              ${children.length > 1 ? `
                <label class="analytics-field">
                  <span>${t('dashboard.analytics.child')}</span>
                  <select id="parentAnalyticsChild">
                    ${children.map(child => `
                      <option value="${escapeHtml(child.studentId)}" ${child.studentId === this.selectedStudentId ? 'selected' : ''}>
                        ${escapeHtml(formatDisplayName(child.fullName))}
                      </option>
                    `).join('')}
                  </select>
                </label>
              ` : ''}
              <label class="analytics-field">
                <span>${t('dashboard.analytics.month')}</span>
                <input id="parentAnalyticsMonth" type="month" value="${escapeHtml(this.selectedMonth)}">
              </label>
            </div>
          </div>
        </section>
        ${!children.length ? `<section class="card"><div class="card-body text-muted">${t('dashboard.analytics.noChildren')}</div></section>` : `
          <div class="parent-analytics-kpis">
            <article class="parent-analytics-kpi">
              <span>${t('dashboard.analytics.monthlyAttendance')}</span>
              <strong>${(summary.presentDays + summary.lateDays)} / ${summary.totalSchoolDays} ${t('dashboard.analytics.days')} (${summary.attendanceRate}%)</strong>
            </article>
            <article class="parent-analytics-kpi">
              <span>${t('dashboard.analytics.monthlyScore')}</span>
              <strong>${formatScore(summary.averageScore)} / 100</strong>
              <span class="score-status-pill ${statusClass}">${getScoreLabel(summary.averageScore, summary.hasScore)}</span>
            </article>
            <article class="parent-analytics-kpi">
              <span>${t('dashboard.analytics.absentLate')}</span>
              <strong>${t('attendance.absent')} ${summary.absentDays} · ${t('attendance.late')} ${summary.lateDays}</strong>
            </article>
          </div>
          <section class="card analytics-chart-card">
            <div class="card-header"><h2 class="card-title">${t('dashboard.analytics.parentTitle')}</h2></div>
            <div class="card-body">
              ${renderGroupedBarChart(trend.map(item => ({
                label: formatAnalyticsMonth(item.month),
                attendance: item.attendanceRate,
                score: item.averageScore,
                attendanceTooltip: t('dashboard.analytics.attendanceTooltip', {
                  days: item.presentDays + (item.lateDays || 0),
                  total: item.totalSchoolDays || 0,
                  rate: item.attendanceRate,
                }),
                scoreTooltip: t('dashboard.analytics.scoreTooltip', {
                  score: formatScore(item.averageScore),
                  status: getScoreLabel(item.averageScore, item.hasScore),
                }),
              })), t('dashboard.analytics.noAnalytics'))}
              <div class="analytics-chart-legend">
                <span><i class="legend-swatch legend-attendance"></i>${t('dashboard.analytics.attendance')}</span>
                <span><i class="legend-swatch legend-score"></i>${t('dashboard.analytics.score')}</span>
              </div>
            </div>
          </section>
        `}
      </section>
    `;
  }

  getSkeleton() {
    return `
      <div class="dashboard">
        <div class="kpi-grid">
          ${Array(7).fill('<div class="stat-card skeleton"><div class="skeleton-title"></div><div class="skeleton-value"></div></div>').join('')}
        </div>
        <div class="dashboard-grid">
          <div class="card skeleton-card"><div class="skeleton-block"></div></div>
          <div class="card skeleton-card"><div class="skeleton-block"></div></div>
        </div>
        <div class="card skeleton-card"><div class="skeleton-block"></div></div>
      </div>
    `;
  }

  async loadData() {
    try {
      const [summary, ownerAttendanceReports] = await Promise.all([
        api.getDashboardSummary(),
        api.getAttendanceOwnerReports().catch(error => {
          console.error('Failed to load teacher attendance reports:', error);
          toast.error(t('messages.error'));
          return null;
        }),
      ]);
      this.data = { ...summary, ownerAttendanceReports };
    } catch (error) {
      console.error('Failed to load dashboard:', error);
      toast.error(t('messages.error'));
      this.data = app.getEmptySummary ? app.getEmptySummary() : {
        activeStudents: 0, billedThisMonth: 0, collectedThisMonth: 0,
        totalUnpaid: 0, expensesThisMonth: 0, netIncome: 0,
        absentToday: 0, onTimeRate: 0, collectionRate: 0,
        chartData: [], topOverdue: [], ownerAttendanceReports: null,
      };
    }
  }

  getHTML() {
    if (!this.data) return `<p>${t('common.loading')}</p>`;

    const d = this.data;

    return `
      <div class="dashboard">
        <!-- Stats Cards -->
        <div class="kpi-grid">
          <article class="stat-card">
            <div class="stat-icon kpi-icon stat-students">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                <circle cx="10" cy="7" r="4"></circle>
                <path d="M20 21v-2a4 4 0 0 0-3-3.87"></path>
                <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
              </svg>
            </div>
            <div class="stat-content">
              <p class="stat-label">${t('dashboard.stats.activeStudents')}</p>
              <p class="stat-value">${d.activeStudents}</p>
            </div>
          </article>

          <article class="stat-card">
            <div class="stat-icon kpi-icon stat-billed">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M5 3v18l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V3l-2 1-2-1-2 1-2-1-2 1-2-1-2 1z"></path>
                <path d="M9 8h2"></path>
                <path d="M9 12h2"></path>
                <path d="M9 16h2"></path>
                <path d="M16 7.5c0-1.1-.9-2-2-2h-1c-1.1 0-2 .9-2 2s.9 2 2 2h1c1.1 0 2 .9 2 2s-.9 2-2 2h-1c-1.1 0-2-.9-2-2"></path>
                <path d="M13.5 4v11"></path>
              </svg>
            </div>
            <div class="stat-content">
              <p class="stat-label">${t('dashboard.stats.billedThisMonth')}</p>
              <p class="stat-value">${app.formatCurrency(d.billedThisMonth)}</p>
            </div>
          </article>

          <article class="stat-card">
            <div class="stat-icon kpi-icon stat-collected">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M20 8V5a2 2 0 0 0-2-2H5a3 3 0 0 0 0 6h14a2 2 0 0 1 2 2v2"></path>
                <path d="M20 12v7a2 2 0 0 1-2 2H5a3 3 0 0 1-3-3V6"></path>
                <path d="M16 16h.01"></path>
              </svg>
            </div>
            <div class="stat-content">
              <p class="stat-label">${t('dashboard.stats.collectedThisMonth')}</p>
              <p class="stat-value">${app.formatCurrency(d.collectedThisMonth)}</p>
            </div>
          </article>

          <article class="stat-card">
            <div class="stat-icon kpi-icon stat-unpaid">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <circle cx="10" cy="14" r="8"></circle>
                <path d="M10 10v4l2.5 1.5"></path>
                <path d="M19 3v4"></path>
                <path d="M19 9h.01"></path>
              </svg>
            </div>
            <div class="stat-content">
              <p class="stat-label">${t('dashboard.stats.totalUnpaid')}</p>
              <p class="stat-value text-danger">${app.formatCurrency(d.totalUnpaid)}</p>
            </div>
          </article>

          <article class="stat-card">
            <div class="stat-icon kpi-icon stat-expenses">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="m22 17-8.5-8.5-5 5L2 7"></path>
                <path d="M16 17h6v-6"></path>
              </svg>
            </div>
            <div class="stat-content">
              <p class="stat-label">${t('dashboard.stats.expensesThisMonth')}</p>
              <p class="stat-value text-danger">${app.formatCurrency(d.expensesThisMonth)}</p>
            </div>
          </article>

          <article class="stat-card">
            <div class="stat-icon kpi-icon stat-net">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="m22 7-8.5 8.5-5-5L2 17"></path>
                <path d="M16 7h6v6"></path>
              </svg>
            </div>
            <div class="stat-content">
              <p class="stat-label">${t('dashboard.stats.netIncome')}</p>
              <p class="stat-value ${d.netIncome >= 0 ? 'text-success' : 'text-danger'}">
                ${app.formatCurrency(d.netIncome)}
              </p>
            </div>
          </article>

          <article class="stat-card">
            <div class="stat-icon kpi-icon stat-absent">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                <circle cx="10" cy="7" r="4"></circle>
                <path d="m17 8 5 5"></path>
                <path d="m22 8-5 5"></path>
              </svg>
            </div>
            <div class="stat-content">
              <p class="stat-label">${t('dashboard.stats.absentToday')}</p>
              <p class="stat-value text-danger">${d.absentToday}</p>
            </div>
          </article>
        </div>

        <!-- Progress & Chart Row -->
        <div class="dashboard-grid">
          <!-- Collection Progress -->
          <section class="card">
            <header class="card-header">
              <h2 class="card-title">${t('dashboard.collectionProgress')}</h2>
            </header>
            <div class="card-body">
              <div class="progress-section">
                <div class="progress-header">
                  <span>${t('dashboard.collectionProgress')}</span>
                  <span class="progress-percent">${d.collectionRate}%</span>
                </div>
                <div class="progress-bar">
                  <div class="progress-fill" style="width: ${d.collectionRate}%"></div>
                </div>
                <p class="progress-detail">
                  ${app.formatCurrency(d.collectedThisMonth)} / ${app.formatCurrency(d.billedThisMonth)}
                </p>
              </div>

              <div class="progress-section">
                <div class="progress-header">
                  <span>${t('dashboard.onTimeRate')}</span>
                  <span class="progress-percent">${d.onTimeRate}%</span>
                </div>
                <div class="progress-bar">
                  <div class="progress-fill" style="width: ${d.onTimeRate}%"></div>
                </div>
                <p class="progress-detail">
                  ${t('dashboard.onTimeRate')} (${t('common.paid')} / ${t('fees.billed')})
                </p>
              </div>
            </div>
          </section>

          <!-- Income/Expense Chart -->
          <section class="card">
            <header class="card-header">
              <h2 class="card-title">${t('dashboard.incomeExpenseChart')}</h2>
            </header>
            <div class="card-body">
              <div class="chart-container">
                <canvas id="incomeExpenseChart" height="300"></canvas>
              </div>
              <div class="chart-legend">
                <span class="legend-item">
                  <span class="legend-color legend-income"></span>
                  ${t('dashboard.income')}
                </span>
                <span class="legend-item">
                  <span class="legend-color legend-expense"></span>
                  ${t('nav.expenses')}
                </span>
              </div>
            </div>
          </section>
        </div>

        <!-- Top Overdue Students -->
        <section class="card">
          <header class="card-header">
            <h2 class="card-title">${t('dashboard.topOverdue')}</h2>
          </header>
          <div class="card-body">
            ${d.topOverdue.length > 0 ? this.renderOverdueTable(d.topOverdue) : this.renderEmptyState()}
          </div>
        </section>

        ${this.renderAttendanceDashboard(d)}
      </div>
    `;
  }

  renderAttendanceDashboard(data) {
    const summary = data.attendanceSummary || { present: 0, late: 0, excused: 0, absent: 0, recorded: 0, rate: 0 };
    const classes = data.attendanceByClass || [];
    const alerts = data.absentStudents || [];
    const hasPendingAlerts = alerts.some(record => !record.sentToParent && !record.sentToParents && !record.sentToFamily);

    return `
      ${this.renderOwnerAttendanceReports(data.ownerAttendanceReports)}
      <section class="card">
        <header class="card-header">
          <h2 class="card-title">${t('dashboard.todayAttendance')}</h2>
        </header>
        <div class="card-body">
          <div class="report-summary kpi-grid">
            <div class="summary-item"><span class="summary-label">${t('attendance.present')}</span><span class="summary-value text-success">${summary.present}</span></div>
            <div class="summary-item"><span class="summary-label">${t('attendance.late')}</span><span class="summary-value text-warning">${summary.late || 0}</span></div>
            <div class="summary-item"><span class="summary-label">${t('attendance.excused')}</span><span class="summary-value text-warning">${summary.excused}</span></div>
            <div class="summary-item"><span class="summary-label">${t('attendance.absent')}</span><span class="summary-value text-danger">${summary.absent}</span></div>
            <div class="summary-item"><span class="summary-label">${t('attendance.attendanceRate')}</span><span class="summary-value">${summary.rate}%</span></div>
          </div>
          <h3>${t('dashboard.attendanceByClass')}</h3>
          ${classes.length ? `
            <div class="table-wrapper table-responsive">
              <table class="table">
                <thead><tr>
                  <th>${t('classes.className')}</th>
                  <th>${t('classes.teacher')}</th>
                  <th>${t('attendance.present')}</th>
                  <th>${t('attendance.late')}</th>
                  <th>${t('attendance.excused')}</th>
                  <th>${t('attendance.absent')}</th>
                  <th>${t('attendance.attendanceRate')}</th>
                </tr></thead>
                <tbody>${classes.map(item => `
                  <tr>
                    <td>${escapeHtml(item.class?.name || '—')}</td>
                    <td>${escapeHtml(item.teacher?.name || '—')}</td>
                    <td>${item.present}</td>
                    <td>${item.late || 0}</td>
                    <td>${item.excused}</td>
                    <td>${item.absent}</td>
                    <td>${item.rate}% (${item.recorded}/${item.studentCount})</td>
                  </tr>
                `).join('')}</tbody>
              </table>
            </div>
          ` : `<p class="text-muted">${t('dashboard.noAttendanceRecords')}</p>`}

          <div class="card-header">
            <h3 class="card-title">${t('dashboard.attendanceAlerts')}</h3>
            <button type="button" class="btn btn-primary" id="notifyTodayParentsBtn" ${hasPendingAlerts ? '' : 'disabled'}>
              ${t('dashboard.sendTodayAlerts')}
            </button>
          </div>
          ${alerts.length ? `
            <div class="table-wrapper table-responsive">
              <table class="table">
                <thead><tr>
                  <th>${t('classes.className')}</th>
                  <th>${t('attendance.studentName')}</th>
                  <th>${t('attendance.status')}</th>
                  <th>${t('attendance.recordedBy')}</th>
                  <th>${t('attendance.sentToParents')}</th>
                </tr></thead>
                <tbody>${alerts.map(record => `
                  <tr>
                    <td>${escapeHtml(record.classId?.name || '—')}</td>
                    <td>${escapeHtml(record.studentId?.nameKh || record.studentId?.code || '—')}</td>
                    <td>${Badge.renderAttendanceStatus(record.status === 'permission' ? 'excused' : record.status)}</td>
                    <td>${escapeHtml(record.recordedBy?.name || record.markedBy?.name || '—')}</td>
                    <td>${record.sentToParent || record.sentToParents || record.sentToFamily ? t('attendance.sentToParents') : t('attendance.notSentToParents')}</td>
                  </tr>
                `).join('')}</tbody>
              </table>
            </div>
          ` : `<p class="text-muted">${t('dashboard.noAttendanceRecords')}</p>`}
        </div>
      </section>
    `;
  }

  renderOwnerAttendanceReports(reports) {
    return `
      <section class="card attendance-owner-reports-card">
        <header class="card-header">
          <h2 class="card-title">${t('attendance.teacherAttendanceReports')}</h2>
        </header>
        <div class="card-body">
          ${reports === null
            ? `<p class="text-muted">${t('attendance.ownerReportsLoadFailed')}</p>`
            : reports?.length
              ? `<div class="attendance-owner-report-list">
                  ${reports.map(report => `
                    <article class="attendance-owner-report">
                      <header>
                        <div>
                          <strong>${escapeHtml(report.classId?.name || '—')}</strong>
                          <span>${escapeHtml(app.formatShortDate(report.reportDate))}</span>
                        </div>
                        <time datetime="${escapeHtml(report.reportedAt || report.updatedAt || '')}">
                          ${escapeHtml(formatAttendanceTimestamp(report.reportedAt || report.updatedAt))}
                        </time>
                      </header>
                      <p>${t('classes.teacher')}: ${escapeHtml(report.teacherId?.name || '—')}</p>
                      <div class="attendance-owner-report-counts">
                        <span class="is-present">${t('attendance.present')}: ${report.presentCount || 0}</span>
                        <span class="is-late">${t('attendance.late')}: ${report.lateCount || 0}</span>
                        <span class="is-excused">${t('attendance.excused')}: ${report.excusedCount || 0}</span>
                        <span class="is-absent">${t('attendance.absent')}: ${report.absentCount || 0}</span>
                      </div>
                    </article>
                  `).join('')}
                </div>`
              : `<p class="text-muted">${t('attendance.noTeacherAttendanceReports')}</p>`}
        </div>
      </section>
    `;
  }

  renderOverdueTable(students) {
    return `
      <div class="table-wrapper table-responsive">
        <table class="table">
          <thead>
            <tr>
              <th scope="col">${t('students.studentCode')}</th>
              <th scope="col">${t('students.nameKhmer')}</th>
              <th scope="col">${t('classes.className')}</th>
              <th scope="col">${t('fees.overdueAmount')}</th>
              <th scope="col">${t('fees.dueDate')}</th>
              <th scope="col">${t('students.guardianPhone')}</th>
            </tr>
          </thead>
          <tbody>
            ${students.map(s => `
              <tr>
                <td>${s.student?.code || '—'}</td>
                <td>${s.student?.nameKh || '—'}</td>
                <td>${s.class?.name || '—'}</td>
                <td class="text-danger font-semibold">${app.formatCurrency(s.balanceCents)}</td>
                <td>${app.formatShortDate(s.dueDate)}</td>
                <td>${s.student?.guardianPhone || '—'}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  renderEmptyState() {
    return `
      <div class="table-empty">
        <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <circle cx="12" cy="12" r="10"></circle>
          <line x1="12" y1="8" x2="12" y2="12"></line>
          <line x1="12" y1="16" x2="12.01" y2="16"></line>
        </svg>
        <p>${t('dashboard.noOverdueStudents')}</p>
      </div>
    `;
  }

  renderChart() {
    if (!this.data?.chartData?.length) return;

    const ctx = document.getElementById('incomeExpenseChart');
    if (!ctx) return;

    // Destroy existing chart
    if (this.chartInstance) {
      this.chartInstance.destroy();
    }

    const months = this.data.chartData.map(d => {
      const [year, month] = d.month.split('-');
      const monthIndex = Number(month) - 1;
      const monthName = new Intl.DateTimeFormat(
        document.documentElement.lang === 'en' ? 'en-US' : 'km-KH',
        { month: 'short', timeZone: 'UTC' }
      ).format(new Date(Date.UTC(Number(year), monthIndex, 1)));
      return `${monthName} ${year.slice(2)}`;
    });

    const incomeData = this.data.chartData.map(d => d.income / 100);
    const expenseData = this.data.chartData.map(d => d.expenses / 100);

    // Simple chart using Canvas API (no Chart.js dependency)
    this.drawSimpleChart(ctx, months, incomeData, expenseData);
  }

  drawSimpleChart(canvas, labels, incomeData, expenseData) {
    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    canvas.style.width = rect.width + 'px';
    canvas.style.height = rect.height + 'px';
    ctx.scale(dpr, dpr);

    const width = rect.width;
    const height = rect.height;
    const compact = width < 520;
    const padding = {
      top: 18,
      right: compact ? 12 : 20,
      bottom: compact ? 48 : 42,
      left: compact ? 48 : 56,
    };
    const chartWidth = width - padding.left - padding.right;
    const chartHeight = height - padding.top - padding.bottom;

    // Clear
    ctx.clearRect(0, 0, width, height);

    // Find max value
    const allValues = [...incomeData, ...expenseData];
    const maxValue = Math.max(...allValues, 1);
    const rawStep = maxValue <= 0 ? 100 : maxValue / 4;
    const magnitude = 10 ** Math.floor(Math.log10(rawStep));
    const normalizedStep = rawStep / magnitude;
    const niceNormalizedStep = normalizedStep <= 1
      ? 1
      : normalizedStep <= 2
        ? 2
        : normalizedStep <= 2.5
          ? 2.5
          : normalizedStep <= 5
            ? 5
            : 10;
    const step = niceNormalizedStep * magnitude;
    const maxY = Math.max(step * 4, Math.ceil(maxValue / step) * step);

    // Draw grid lines
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    ctx.font = `11px "${document.documentElement.lang === 'en' ? 'Plus Jakarta Sans' : 'Kantumruy Pro'}"`;
    ctx.fillStyle = '#566076';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    const gridLines = Math.round(maxY / step);
    for (let i = 0; i <= gridLines; i++) {
      const y = padding.top + (chartHeight / gridLines) * i;
      const value = maxY - step * i;
      const label = value >= 1000
        ? `$${(value / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })}k`
        : `$${value.toLocaleString(undefined, { maximumFractionDigits: 0 })}`;

      // Grid line
      ctx.beginPath();
      ctx.moveTo(padding.left, y);
      ctx.lineTo(width - padding.right, y);
      ctx.stroke();

      // Y-axis label
      ctx.fillText(label, padding.left - 8, y);
    }

    // X-axis labels
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const barWidth = chartWidth / labels.length;
    const barSpacing = barWidth * 0.3;
    const singleBarWidth = (barWidth - barSpacing) / 2;

    labels.forEach((label, i) => {
      if (compact && labels.length > 5 && i % 2 === 1) return;

      const x = padding.left + i * barWidth + barWidth / 2;
      ctx.save();
      ctx.translate(x, height - padding.bottom + 10);
      if (compact) ctx.rotate(-Math.PI / 6);
      ctx.fillText(label, 0, 0);
      ctx.restore();
    });

    // Draw bars
    labels.forEach((_, i) => {
      const x = padding.left + i * barWidth + barSpacing / 2;
      const yBase = height - padding.bottom;

      // Income bar (green)
      const incomeHeight = (incomeData[i] / maxY) * chartHeight;
      ctx.fillStyle = '#1E7F4F';
      ctx.fillRect(x, yBase - incomeHeight, singleBarWidth, incomeHeight);

      // Expense bar (red)
      const expenseHeight = (expenseData[i] / maxY) * chartHeight;
      ctx.fillStyle = '#B23A2E';
      ctx.fillRect(x + singleBarWidth, yBase - expenseHeight, singleBarWidth, expenseHeight);
    });

    // X-axis line
    ctx.strokeStyle = '#E2E8F0';
    ctx.beginPath();
    ctx.moveTo(padding.left, height - padding.bottom);
    ctx.lineTo(width - padding.right, height - padding.bottom);
    ctx.stroke();

    // Y-axis line
    ctx.beginPath();
    ctx.moveTo(padding.left, padding.top);
    ctx.lineTo(padding.left, height - padding.bottom);
    ctx.stroke();

    this.chartInstance = { destroy: () => {} };
  }

  bindEvents() {
    this.resizeHandler = this.resizeHandler || (() => {
      if (this.chartInstance) {
        this.renderChart();
      }
    });
    window.removeEventListener('resize', this.resizeHandler);
    window.addEventListener('resize', this.resizeHandler);

    this.notifyParentsHandler = this.notifyParentsHandler || (() => this.notifyParentsToday());
    document.getElementById('notifyTodayParentsBtn')?.addEventListener('click', this.notifyParentsHandler);
  }

  async notifyParentsToday() {
    try {
      const result = await api.notifyAttendance({ date: app.getCurrentDate() });
      toast.success(`${t('attendance.notificationsSent')}: ${result.sent}`);
      await this.loadData();
      const pageContent = document.getElementById('pageContent');
      if (pageContent) {
        pageContent.innerHTML = this.getHTML();
        this.bindEvents();
        this.renderChart();
      }
    } catch (error) {
      console.error('Failed to notify parents from dashboard:', error);
      toast.error(t('messages.error'));
    }
  }

  destroy() {
    this.analyticsRequestId++;
    if (this.chartInstance) {
      this.chartInstance.destroy();
      this.chartInstance = null;
    }
    window.removeEventListener('resize', this.resizeHandler);
    document.getElementById('notifyTodayParentsBtn')?.removeEventListener('click', this.notifyParentsHandler);
  }
}

function formatScore(value) {
  const score = Number(value) || 0;
  return Number.isInteger(score) ? String(score) : score.toFixed(2);
}

function formatDisplayName(rawName) {
  const name = String(rawName || '').trim();
  const currentLang = getLanguage();
  const englishName = name.match(/\(([^()]*)\)\s*$/);
  if (currentLang === 'en') {
    return englishName?.[1].trim() || name;
  }
  return englishName ? name.slice(0, englishName.index).trim() : name;
}

function formatGradeValue(value) {
  const score = Number(value);
  return Number.isFinite(score) ? score.toFixed(2) : '0.00';
}

function getScoreLabel(score, hasScore) {
  if (!hasScore) return t('dashboard.analytics.noScore');
  if (score >= 80) return t('dashboard.analytics.scoreHigh');
  if (score >= 60) return t('dashboard.analytics.scoreAverage');
  return t('dashboard.analytics.scoreLow');
}

function formatAnalyticsMonth(month) {
  const monthNumber = Number(String(month || '').split('-')[1]);
  if (!Number.isInteger(monthNumber) || monthNumber < 1 || monthNumber > 12) return String(month || '');
  const monthNames = getLanguage() === 'en'
    ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    : ['មករា', 'កុម្ភៈ', 'មីនា', 'មេសា', 'ឧសភា', 'មិថុនា', 'កក្កដា', 'សីហា', 'កញ្ញា', 'តុលា', 'វិច្ឆិកា', 'ធ្នូ'];
  return monthNames[monthNumber - 1];
}

function renderGroupedBarChart(items, emptyMessage) {
  if (!items.length) return `<p class="text-muted">${escapeHtml(emptyMessage)}</p>`;

  const groupWidth = 72;
  const chartWidth = Math.max(360, items.length * groupWidth + 40);
  const chartHeight = 232;
  const plotTop = 16;
  const plotBottom = 218;
  const plotHeight = plotBottom - plotTop;
  const gridLines = [0, 25, 50, 75, 100].map(value => {
    const y = plotBottom - value / 100 * plotHeight;
    return `
      <line class="analytics-chart-gridline" x1="34" y1="${y}" x2="${chartWidth - 8}" y2="${y}"></line>
      <text class="analytics-chart-tick" x="27" y="${y + 4}" text-anchor="end">${value}</text>
    `;
  }).join('');
  const groups = items.map((item, index) => {
    const attendance = Math.max(0, Math.min(100, Number(item.attendance) || 0));
    const score = Math.max(0, Math.min(100, Number(item.score) || 0));
    const center = 34 + index * groupWidth + groupWidth / 2;
    const attendanceHeight = attendance / 100 * plotHeight;
    const scoreHeight = score / 100 * plotHeight;
    const attendanceTitle = escapeHtml(item.attendanceTooltip);
    const scoreTitle = escapeHtml(item.scoreTooltip);
    return `
      <g class="analytics-chart-group">
        <title>${escapeHtml(item.label)}: ${attendanceTitle}; ${scoreTitle}</title>
        <rect class="analytics-chart-bar bar-attendance"
          x="${center - 21}" y="${plotBottom - attendanceHeight}"
          width="18" height="${attendanceHeight}" rx="5"
          aria-label="${attendanceTitle}">
          <title>${attendanceTitle}</title>
        </rect>
        <rect class="analytics-chart-bar bar-score"
          x="${center + 3}" y="${plotBottom - scoreHeight}"
          width="18" height="${scoreHeight}" rx="5"
          aria-label="${scoreTitle}">
          <title>${scoreTitle}</title>
        </rect>
      </g>
    `;
  }).join('');

  return `
    <div class="analytics-chart-frame">
      <div class="analytics-chart-plot">
        <svg class="analytics-chart-svg" viewBox="0 0 ${chartWidth} ${chartHeight}"
          width="${chartWidth}" height="${chartHeight}" role="img"
          aria-label="${t('dashboard.analytics.attendance')} / ${t('dashboard.analytics.score')}" focusable="false">
          ${gridLines}
          ${groups}
        </svg>
        <div class="analytics-chart-axis"
          style="grid-template-columns: repeat(${items.length}, ${groupWidth}px); margin-left: 34px;">
          ${items.map(item => `<span>${escapeHtml(item.label)}</span>`).join('')}
        </div>
      </div>
    </div>
  `;
}

function renderSingleSeriesBarChart(items, chartLabel) {
  if (!items.length) return '';
  const segmenter = typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(getLanguage(), { granularity: 'grapheme' })
    : null;
  const groupWidths = items.map(item => {
    let labelLength = String(item.label || '').length;
    if (segmenter) {
      labelLength = 0;
      for (const _segment of segmenter.segment(String(item.label || ''))) labelLength++;
    }
    return Math.max(116, labelLength * 11 + 24);
  });
  const chartWidth = Math.max(360, 42 + groupWidths.reduce((sum, width) => sum + width, 0));
  const chartHeight = 300;
  const plotTop = 18;
  const plotBottom = 218;
  const plotHeight = plotBottom - plotTop;
  let groupStart = 34;
  const gridLines = [0, 25, 50, 75, 100].map(value => {
    const y = plotBottom - value / 100 * plotHeight;
    return `
      <line class="analytics-chart-gridline" x1="34" y1="${y}" x2="${chartWidth - 8}" y2="${y}"></line>
      <text class="analytics-chart-tick" x="27" y="${y + 4}" text-anchor="end">${value}</text>
    `;
  }).join('');
  const bars = items.map((item, index) => {
    const value = Math.max(0, Math.min(100, Number(item.value) || 0));
    const barHeight = value / 100 * plotHeight;
    const groupWidth = groupWidths[index];
    const center = groupStart + groupWidth / 2;
    groupStart += groupWidth;
    const tooltip = escapeHtml(item.tooltip);
    return `
      <g class="analytics-chart-group">
        <title>${tooltip}</title>
        <rect class="analytics-chart-bar ${item.colorClass}"
          x="${center - 17}" y="${plotBottom - barHeight}"
          width="34" height="${barHeight}" rx="6"
          aria-label="${tooltip}">
          <title>${tooltip}</title>
        </rect>
        <text class="analytics-chart-label" x="${center}" y="252" text-anchor="middle">
          <title>${escapeHtml(item.label)}</title>
          ${escapeHtml(item.label)}
        </text>
      </g>
    `;
  }).join('');

  return `
    <div class="analytics-chart-frame">
      <div class="analytics-chart-plot" role="img" aria-label="${escapeHtml(chartLabel)}">
        <svg class="analytics-chart-svg" viewBox="0 0 ${chartWidth} ${chartHeight}"
          width="${chartWidth}" height="${chartHeight}" aria-hidden="false" focusable="false">
          ${gridLines}
          ${bars}
        </svg>
      </div>
    </div>
  `;
}

function escapeHtml(value) {
  const element = document.createElement('div');
  element.textContent = value == null ? '' : String(value);
  return element.innerHTML;
}

function formatAttendanceTimestamp(value) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(
    document.documentElement.lang === 'en' ? 'en-US' : 'km-KH',
    { dateStyle: 'medium', timeStyle: 'short' }
  ).format(date);
}