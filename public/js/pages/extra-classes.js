import { app, t } from '../app.js';
import { api } from '../api.js';
import { toast } from '../components/toast.js';
import { Modal } from '../components/modal.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function idOf(value) {
  return String(value?._id || value || '');
}

function studentName(student) {
  return student?.nameKh || student?.nameEn || student?.code || '—';
}

export default class ExtraClassesPage {
  constructor() {
    this.container = null;
    this.modal = null;
    this.abortController = null;
    this.managerController = null;
    this.extraClasses = [];
    this.classes = [];
    this.teachers = [];
    this.managerStudents = [];
    this.managingClass = null;
    this.studentSearch = '';
    this.studentClassFilter = '';
    this.studentSelection = new Set();
  }

  async render(container) {
    this.container = container;
    this.modal = new Modal();
    this.abortController = new AbortController();
    this.container.innerHTML = `<section class="page"><p>${t('common.loading')}</p></section>`;
    this.bindEvents();
    await this.loadData();
  }

  destroy() {
    this.abortController?.abort();
    this.managerController?.abort();
  }

  bindEvents() {
    this.container.addEventListener('click', event => {
      if (event.target.closest('[data-extra-class-refresh]')) {
        this.loadData();
        return;
      }
      if (event.target.closest('[data-extra-class-create]')) {
        this.openClassForm();
        return;
      }
      const editButton = event.target.closest('[data-extra-class-edit]');
      if (editButton) {
        const extraClass = this.extraClasses.find(item => idOf(item) === editButton.dataset.extraClassEdit);
        if (extraClass) this.openClassForm(extraClass);
        return;
      }
      const studentsButton = event.target.closest('[data-extra-class-students]');
      if (studentsButton) {
        const extraClass = this.extraClasses.find(item => idOf(item) === studentsButton.dataset.extraClassStudents);
        if (extraClass) this.openStudentManager(extraClass);
        return;
      }
      const generateButton = event.target.closest('[data-extra-class-generate]');
      if (generateButton) {
        const extraClass = this.extraClasses.find(item => idOf(item) === generateButton.dataset.extraClassGenerate);
        if (extraClass) this.openGenerateModal(extraClass);
      }
    }, { signal: this.abortController.signal });
  }

  async loadData() {
    try {
      const [extraClasses, classes, teachers] = await Promise.all([
        api.getExtraClasses(),
        api.getClasses(),
        app.can('extraClasses', 'manage') ? api.getUsers({ role: 'teacher' }) : Promise.resolve([]),
      ]);
      this.extraClasses = extraClasses || [];
      this.classes = classes || [];
      this.teachers = teachers || [];
      this.renderPage();
    } catch (error) {
      console.error('Failed to load extra classes:', error);
      toast.error(error.data?.error || t('extraClasses.loadFailed'));
      this.container.innerHTML = `
        <section class="page">
          <p class="text-muted">${escapeHtml(t('extraClasses.loadFailed'))}</p>
          <button type="button" class="btn btn-secondary" data-extra-class-refresh>${t('extraClasses.refresh')}</button>
        </section>`;
    }
  }

  getActiveClasses() {
    return this.extraClasses.filter(extraClass => extraClass.status === 'active');
  }

  getActiveEnrollmentCount(extraClass) {
    return (extraClass.enrolledStudents || [])
      .filter(enrollment => enrollment.status === 'active').length;
  }

  formatMoney(amount) {
    return app.formatCurrency(Math.round(Number(amount || 0) * 100));
  }

  renderPage() {
    const canManage = app.can('extraClasses', 'manage');
    const activeClasses = this.getActiveClasses();
    const totalStudents = activeClasses.reduce(
      (sum, extraClass) => sum + this.getActiveEnrollmentCount(extraClass),
      0
    );
    const monthlyRevenue = activeClasses.reduce(
      (sum, extraClass) => sum + this.getActiveEnrollmentCount(extraClass) * Number(extraClass.monthlyFee || 0),
      0
    );
    const projectedRevenue = activeClasses.reduce(
      (sum, extraClass) => sum + Number(extraClass.totalExpectedRevenue || 0),
      0
    );

    this.container.innerHTML = `
      <section class="page extra-classes-page">
        <header class="page-header">
          <div>
            <h1>${t('extraClasses.title')}</h1>
            ${canManage ? '' : `<p class="text-muted">${t('extraClasses.assigned')}</p>`}
          </div>
          <div class="page-header-actions">
            <button type="button" class="btn btn-secondary" data-extra-class-refresh>${t('extraClasses.refresh')}</button>
            ${canManage ? `<button type="button" class="btn btn-primary" data-extra-class-create>${t('extraClasses.add')}</button>` : ''}
          </div>
        </header>

        <section class="kpi-grid extra-class-kpis">
          ${[
            [t('extraClasses.totalClasses'), this.extraClasses.length],
            [t('extraClasses.enrolledStudents'), totalStudents],
            [t('extraClasses.monthlyRevenue'), this.formatMoney(monthlyRevenue)],
            [t('extraClasses.projectedRevenue'), this.formatMoney(projectedRevenue)],
          ].map(([label, value]) => `
            <article class="card"><div class="card-body">
              <p class="stat-label">${label}</p>
              <strong class="stat-value">${value}</strong>
              ${label === t('extraClasses.projectedRevenue')
                ? `<p class="text-muted">${t('extraClasses.formula')}</p>`
                : ''}
            </div></article>
          `).join('')}
        </section>

        <section class="card">
          <div class="table-wrapper table-responsive">
            <table class="table">
              <thead><tr>
                <th>${t('extraClasses.name')}</th>
                <th>${t('extraClasses.teacher')}</th>
                <th>${t('extraClasses.schedule')}</th>
                <th>${t('extraClasses.enrolledStudents')}</th>
                <th>${t('extraClasses.monthlyFee')}</th>
                <th>${t('extraClasses.duration')}</th>
                <th>${t('extraClasses.projectedRevenue')}</th>
                <th>${t('extraClasses.status')}</th>
                <th>${t('extraClasses.actions')}</th>
              </tr></thead>
              <tbody>
                ${this.extraClasses.length ? this.extraClasses.map(extraClass => this.renderClassRow(extraClass, canManage)).join('') : `
                  <tr><td colspan="9" class="text-center text-muted">${t('extraClasses.noClasses')}</td></tr>
                `}
              </tbody>
            </table>
          </div>
        </section>
      </section>
    `;
  }

  renderClassRow(extraClass, canManage) {
    const students = this.getActiveEnrollmentCount(extraClass);
    const duration = Number(extraClass.durationMonths || 0);
    const monthlyFee = Number(extraClass.monthlyFee || 0);
    const projected = students * monthlyFee * duration;
    return `
      <tr>
        <td><strong>${escapeHtml(extraClass.name)}</strong><br>
          <span class="text-muted">${escapeHtml(extraClass.academicYear || '')}</span></td>
        <td>${escapeHtml(extraClass.teacherId?.name || '—')}</td>
        <td>${escapeHtml(extraClass.schedule || '—')}</td>
        <td>${students.toLocaleString()}</td>
        <td>${this.formatMoney(monthlyFee)}</td>
        <td>${duration}</td>
        <td>
          <strong>${this.formatMoney(projected)}</strong><br>
          <span class="text-muted">${t('extraClasses.monthlyFormula', {
            students,
            rate: this.formatMoney(monthlyFee),
            months: duration,
            total: this.formatMoney(projected),
          })}</span>
        </td>
        <td><span class="badge ${extraClass.status === 'active' ? 'badge-success' : 'badge-secondary'}">${t(`extraClasses.${extraClass.status}`)}</span></td>
        <td>
          ${canManage ? `
            <div class="extra-class-actions">
              <button type="button" class="btn btn-secondary btn-sm"
                data-extra-class-edit="${escapeHtml(extraClass._id)}">${t('extraClasses.edit')}</button>
              <button type="button" class="btn btn-secondary btn-sm"
                data-extra-class-students="${escapeHtml(extraClass._id)}">${t('extraClasses.manageStudents')}</button>
              ${extraClass.status === 'active' ? `<button type="button" class="btn btn-primary btn-sm"
                data-extra-class-generate="${escapeHtml(extraClass._id)}">${t('extraClasses.generateFees')}</button>` : ''}
            </div>
          ` : ''}
        </td>
      </tr>
    `;
  }

  openClassForm(extraClass = null) {
    const editing = Boolean(extraClass);
    this.modal.open({
      title: editing ? t('extraClasses.edit') : t('extraClasses.add'),
      content: `
        <form id="extraClassForm" class="extra-class-form" novalidate>
          <div class="form-group">
            <label for="extraClassName">${t('extraClasses.name')} *</label>
            <input id="extraClassName" name="name" type="text" maxlength="100" required
              value="${escapeHtml(extraClass?.name || '')}">
          </div>
          <div class="form-group">
            <label for="extraClassTeacher">${t('extraClasses.teacher')} *</label>
            <select id="extraClassTeacher" name="teacherId" required>
              <option value="">${t('common.select')}</option>
              ${this.teachers.filter(teacher => teacher.active).map(teacher => `
                <option value="${escapeHtml(teacher._id)}"
                  ${idOf(extraClass?.teacherId) === idOf(teacher) ? 'selected' : ''}>
                  ${escapeHtml(teacher.name)} (${escapeHtml(teacher.email)})
                </option>
              `).join('')}
            </select>
          </div>
          <div class="form-group">
            <label for="extraClassSchedule">${t('extraClasses.schedule')}</label>
            <input id="extraClassSchedule" name="schedule" type="text" maxlength="200"
              value="${escapeHtml(extraClass?.schedule || '')}">
          </div>
          <div class="extra-class-form-grid">
            <div class="form-group">
              <label for="extraClassMonthlyFee">${t('extraClasses.monthlyFee')} *</label>
              <input id="extraClassMonthlyFee" name="monthlyFee" type="number" min="0.01"
                step="0.01" required value="${escapeHtml(extraClass?.monthlyFee ?? '')}">
            </div>
            <div class="form-group">
              <label for="extraClassDuration">${t('extraClasses.duration')} *</label>
              <input id="extraClassDuration" name="durationMonths" type="number" min="1"
                max="120" step="1" required value="${escapeHtml(extraClass?.durationMonths ?? 10)}">
            </div>
          </div>
          <div class="extra-class-form-grid">
            <div class="form-group">
              <label for="extraClassAcademicYear">${t('extraClasses.academicYear')}</label>
              <input id="extraClassAcademicYear" name="academicYear" type="text" maxlength="20"
                value="${escapeHtml(extraClass?.academicYear || new Date().getFullYear())}">
            </div>
            ${editing ? `
              <div class="form-group">
                <label for="extraClassStatus">${t('extraClasses.status')}</label>
                <select id="extraClassStatus" name="status">
                  <option value="active" ${extraClass.status === 'active' ? 'selected' : ''}>${t('extraClasses.active')}</option>
                  <option value="archived" ${extraClass.status === 'archived' ? 'selected' : ''}>${t('extraClasses.archived')}</option>
                </select>
              </div>
            ` : ''}
          </div>
          <p id="extraClassFormError" class="error-message" role="alert"></p>
        </form>
      `,
      footer: `
        <button type="button" class="btn btn-secondary" id="extraClassCancel">${t('common.cancel')}</button>
        <button type="submit" form="extraClassForm" class="btn btn-primary">${t('common.save')}</button>
      `,
    });

    document.getElementById('extraClassCancel').addEventListener('click', () => this.modal.close());
    document.getElementById('extraClassForm').addEventListener('submit', event => {
      event.preventDefault();
      this.saveClass(extraClass);
    });
  }

  async saveClass(extraClass) {
    const form = document.getElementById('extraClassForm');
    const errorElement = document.getElementById('extraClassFormError');
    const data = Object.fromEntries(new FormData(form).entries());
    data.durationMonths = Number(data.durationMonths);
    data.monthlyFee = Number(data.monthlyFee);
    try {
      if (extraClass) {
        await api.updateExtraClass(extraClass._id, data);
      } else {
        await api.createExtraClass(data);
      }
      this.modal.close();
      toast.success(t(extraClass ? 'extraClasses.saveSuccess' : 'extraClasses.createSuccess'));
      await this.loadData();
    } catch (error) {
      console.error('Failed to save extra class:', error);
      errorElement.textContent = error.data?.error || t('extraClasses.saveFailed');
    }
  }

  async openStudentManager(extraClass) {
    this.managingClass = extraClass;
    this.studentSearch = '';
    this.studentClassFilter = '';
    this.studentSelection = new Set();
    try {
      this.managerStudents = await api.getExtraClassStudents();
    } catch (error) {
      console.error('Failed to load students for extra class:', error);
      toast.error(error.data?.error || t('extraClasses.loadFailed'));
      return;
    }

    this.modal.open({
      title: `${t('extraClasses.manageStudents')}: ${extraClass.name}`,
      content: this.getStudentManagerContent(),
      footer: `<button type="button" class="btn btn-secondary" id="extraClassStudentsClose">${t('common.close')}</button>`,
    });
    this.managerController?.abort();
    this.managerController = new AbortController();
    const signal = this.managerController.signal;
    this.modal.body.addEventListener('input', event => {
      if (event.target.id === 'extraClassStudentSearch') {
        this.studentSearch = event.target.value;
        const start = event.target.selectionStart;
        this.modal.setContent(this.getStudentManagerContent());
        const input = this.modal.body.querySelector('#extraClassStudentSearch');
        input?.focus();
        input?.setSelectionRange(start, start);
      }
    }, { signal });
    this.modal.body.addEventListener('change', event => {
      if (event.target.id === 'extraClassStudentClass') {
        this.studentClassFilter = event.target.value;
        this.modal.setContent(this.getStudentManagerContent());
      }
      if (event.target.matches('[name="extraClassStudentIds"]')) {
        const id = event.target.value;
        if (event.target.checked) this.studentSelection.add(id);
        else this.studentSelection.delete(id);
        const submitButton = this.modal.body.querySelector('button[type="submit"]');
        if (submitButton) submitButton.disabled = this.studentSelection.size === 0;
      }
    }, { signal });
    this.modal.body.addEventListener('click', event => {
      if (event.target.closest('[data-extra-class-select-visible]')) {
        this.toggleVisibleStudents();
        return;
      }
      const removeButton = event.target.closest('[data-extra-class-remove-student]');
      if (removeButton) this.removeStudent(removeButton.dataset.extraClassRemoveStudent);
    }, { signal });
    this.modal.body.addEventListener('submit', event => {
      if (event.target.id !== 'extraClassEnrollForm') return;
      event.preventDefault();
      this.enrollSelectedStudents();
    }, { signal });
    this.modal.footer.querySelector('#extraClassStudentsClose')
      .addEventListener('click', () => this.modal.close());
    this.modal.setOnClose(() => this.managerController?.abort());
  }

  getFilteredStudents() {
    const query = this.studentSearch.trim().toLocaleLowerCase();
    const activeIds = new Set(
      (this.managingClass?.enrolledStudents || [])
        .filter(enrollment => enrollment.status === 'active')
        .map(enrollment => idOf(enrollment.studentId))
    );
    const students = this.managerStudents.filter(student => {
      if (this.studentClassFilter && idOf(student.classId) !== this.studentClassFilter) return false;
      if (!query) return true;
      return [student.code, student.nameKh, student.nameEn]
        .some(value => String(value || '').toLocaleLowerCase().includes(query));
    });
    return { students, activeIds };
  }

  getStudentManagerContent() {
    const { students, activeIds } = this.getFilteredStudents();
    return `
      <form id="extraClassEnrollForm">
        <div class="extra-class-student-filters">
          <input id="extraClassStudentSearch" type="search" class="form-control"
            placeholder="${escapeHtml(t('extraClasses.studentSearch'))}" value="${escapeHtml(this.studentSearch)}">
          <select id="extraClassStudentClass" class="form-control" aria-label="${escapeHtml(t('extraClasses.classFilter'))}">
            <option value="">${t('extraClasses.allClasses')}</option>
            ${this.classes.map(schoolClass => `
              <option value="${escapeHtml(schoolClass._id)}"
                ${this.studentClassFilter === idOf(schoolClass) ? 'selected' : ''}>
                ${escapeHtml(schoolClass.name)}
              </option>
            `).join('')}
          </select>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" data-extra-class-select-visible>
          ${t('common.selectAll')}
        </button>
        <div class="extra-class-student-list">
          ${students.length ? students.map(student => {
            const studentId = idOf(student);
            const enrolled = activeIds.has(studentId);
            return `
              <div class="extra-class-student-row">
                <label>
                  ${enrolled ? '' : `<input type="checkbox" name="extraClassStudentIds" value="${escapeHtml(studentId)}"
                    ${this.studentSelection.has(studentId) ? 'checked' : ''}>`}
                  <span>${escapeHtml(studentName(student))}</span>
                  <small>${escapeHtml(student.code)} · ${escapeHtml(student.classId?.name || '—')}</small>
                </label>
                ${enrolled ? `<button type="button" class="btn btn-ghost btn-sm"
                  data-extra-class-remove-student="${escapeHtml(studentId)}">${t('extraClasses.remove')}</button>` : ''}
              </div>
            `;
          }).join('') : `<p class="text-muted">${t('extraClasses.noStudents')}</p>`}
        </div>
        <button type="submit" class="btn btn-primary" ${[...this.studentSelection].length ? '' : 'disabled'}>
          ${t('extraClasses.enrollSelected')}
        </button>
      </form>
    `;
  }

  toggleVisibleStudents() {
    const { students, activeIds } = this.getFilteredStudents();
    const selectableIds = students
      .map(student => idOf(student))
      .filter(id => !activeIds.has(id));
    const selectAll = selectableIds.some(id => !this.studentSelection.has(id));
    selectableIds.forEach(id => {
      if (selectAll) this.studentSelection.add(id);
      else this.studentSelection.delete(id);
    });
    this.modal.setContent(this.getStudentManagerContent());
  }

  async enrollSelectedStudents() {
    const studentIds = [...this.studentSelection];
    if (!studentIds.length) return;
    try {
      const result = await api.enrollExtraClassStudents(this.managingClass._id, { studentIds });
      toast.success(`${t('extraClasses.enrollmentSuccess')} (${result.enrolledCount})`);
      this.modal.close();
      await this.loadData();
    } catch (error) {
      console.error('Failed to enroll extra class students:', error);
      toast.error(error.data?.error || t('extraClasses.saveFailed'));
    }
  }

  async removeStudent(studentId) {
    try {
      await api.unenrollExtraClassStudent(this.managingClass._id, studentId);
      toast.success(t('extraClasses.enrollmentSuccess'));
      this.modal.close();
      await this.loadData();
    } catch (error) {
      console.error('Failed to remove extra class student:', error);
      toast.error(error.data?.error || t('extraClasses.saveFailed'));
    }
  }

  openGenerateModal(extraClass) {
    const now = new Date();
    const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    this.modal.open({
      title: t('extraClasses.generateFees'),
      content: `
        <form id="extraClassGenerateForm">
          <p>${escapeHtml(extraClass.name)}</p>
          <div class="form-group">
            <label for="extraClassBillMonth">${t('extraClasses.generateForMonth')}</label>
            <input id="extraClassBillMonth" name="month" type="month" value="${currentMonth}" required>
          </div>
          <p id="extraClassGenerateError" class="error-message" role="alert"></p>
        </form>
      `,
      footer: `
        <button type="button" class="btn btn-secondary" id="extraClassGenerateCancel">${t('common.cancel')}</button>
        <button type="submit" form="extraClassGenerateForm" class="btn btn-primary">${t('extraClasses.generateFees')}</button>
      `,
    });
    document.getElementById('extraClassGenerateCancel').addEventListener('click', () => this.modal.close());
    document.getElementById('extraClassGenerateForm').addEventListener('submit', event => {
      event.preventDefault();
      this.generateFees(extraClass);
    });
  }

  async generateFees(extraClass) {
    const form = document.getElementById('extraClassGenerateForm');
    const errorElement = document.getElementById('extraClassGenerateError');
    const month = String(new FormData(form).get('month') || '');
    try {
      const result = await api.generateExtraClassFees(extraClass._id, month);
      this.modal.close();
      const message = t('extraClasses.generated', {
        created: result.created,
        skipped: result.skipped,
      });
      if (result.errors?.length) {
        toast.error(`${message}; ${result.errors.length} ${t('common.error').toLocaleLowerCase()}`);
      } else {
        toast.success(message);
      }
      await this.loadData();
    } catch (error) {
      console.error('Failed to generate extra class fees:', error);
      errorElement.textContent = error.data?.error || t('extraClasses.generationFailed');
    }
  }
}
