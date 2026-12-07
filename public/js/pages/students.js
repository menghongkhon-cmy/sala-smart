/**
 * Students Page for Sala Smart
 */

import { app, t } from '../app.js';
import { api } from '../api.js';
import { toast } from '../components/toast.js';
import { Modal, confirmDialog } from '../components/modal.js';
import { Badge } from '../components/badge.js';
import { Table } from '../components/table.js';

export default class StudentsPage {
  constructor(params = {}) {
    this.params = params;
    this.students = [];
    this.classes = [];
    this.currentPage = 1;
    this.pageSize = 20;
    this.totalPages = 1;
    this.filters = { search: '', classId: '', status: 'active' };
    this.table = null;
    this.modal = null;
    this.searchDebounceTimer = null;
    this.latestLoadId = 0;
  }

  async render(container) {
    this.modal = new Modal();
    container.innerHTML = this.getSkeleton();
    await this.loadInitialData();
    container.innerHTML = this.getHTML();
    this.bindEvents();
    await this.loadStudents();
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
            <thead><tr><th>${t('students.studentCode')}</th><th>${t('students.nameKhmer')}</th><th>${t('students.class')}</th><th>${t('students.gender')}</th><th>${t('common.status')}</th><th>${t('common.actions')}</th></tr></thead>
            <tbody>${Array(5).fill('<tr><td colspan="6"><div class="skeleton-row"></div></td></tr>').join('')}</tbody>
          </table>
        </div>
      </section>
    `;
  }

  async loadInitialData() {
    try {
      const [classes] = await Promise.all([
        api.getClasses(),
      ]);
      this.classes = classes.filter(c => c.active);
    } catch (error) {
      console.error('Failed to load initial data:', error);
      toast.error(t('messages.error'));
    }
  }

  getHTML() {
    const canCreate = app.can('students', 'create');
    const classOptions = this.classes.map(c => `<option value="${c._id}">${c.name}</option>`).join('');

    return `
      <section class="page">
        <header class="page-header">
          <h1>${t('nav.students')}</h1>
          ${canCreate ? `
            <button type="button" class="btn btn-primary" id="addStudentBtn">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <line x1="12" y1="5" x2="12" y2="19"></line>
                <line x1="5" y1="12" x2="19" y2="12"></line>
              </svg>
              ${t('students.addStudent')}
            </button>
          ` : ''}
        </header>

        <!-- Filters -->
        <div class="card filters-card">
          <div class="card-body">
            <form id="filterForm" class="filters-form">
              <div class="form-group">
                <label for="search">${t('common.search')}</label>
                <input type="search" id="search" name="search" placeholder="${t('students.searchPlaceholder')}" value="${this.filters.search}">
              </div>
              <div class="form-group">
                <label for="filterClass">${t('students.filterByClass')}</label>
                <select id="filterClass" name="classId">
                  <option value="">${t('common.all')}</option>
                  ${classOptions}
                </select>
              </div>
              <div class="form-group">
                <label for="filterStatus">${t('students.filterByStatus')}</label>
                <select id="filterStatus" name="status">
                  <option value="active" ${this.filters.status === 'active' ? 'selected' : ''}>${t('students.active')}</option>
                  <option value="left" ${this.filters.status === 'left' ? 'selected' : ''}>${t('students.left')}</option>
                </select>
              </div>
              <button type="submit" class="btn btn-primary">${t('common.search')}</button>
              <button type="button" class="btn btn-secondary" id="clearFilters">${t('common.clear')}</button>
            </form>
          </div>
        </div>

        <!-- Students Table -->
        <div class="card">
          <div class="card-body">
            <div id="studentsTable"></div>
          </div>
        </div>
      </section>
    `;
  }

  async loadStudents(page = 1) {
    this.currentPage = page;
    this.filters.search = String(this.filters.search || '').trim();
    const loadId = ++this.latestLoadId;
    try {
      const params = {
        page: this.currentPage,
        limit: this.pageSize,
        ...this.filters,
      };

      // Remove empty filters
      Object.keys(params).forEach(key => {
        if (params[key] === '' || params[key] === null) delete params[key];
      });

      const result = await api.getStudents(params);
      if (loadId !== this.latestLoadId) return;
      this.students = result.students || [];
      this.totalPages = result.totalPages || 1;

      this.renderTable();
    } catch (error) {
      if (loadId !== this.latestLoadId) return;
      console.error('Failed to load students:', error);
      toast.error(t('messages.error'));
    }
  }

  renderTable() {
    const container = document.getElementById('studentsTable');
    if (!container) return;

    const columns = [
      { key: 'code', label: t('students.studentCode'), sortable: true },
      { key: 'nameKh', label: t('students.nameKhmer'), sortable: true },
      { key: 'nameEn', label: t('students.nameEnglish'), sortable: true },
      { key: 'classId', label: t('students.class'), sortable: true, format: (v) => v?.name || '—' },
      { key: 'parentAccounts', label: t('students.parentEmail'), format: (parents) => renderParentAccounts(parents) },
      { key: 'gender', label: t('students.gender'), sortable: true, format: (v) => v === 'male' ? t('students.male') : t('students.female') },
      { key: 'status', label: t('common.status'), format: (v) => Badge.render(v) },
    ];

    const actions = {
      view: (row) => this.viewStudent(row),
      edit: (row) => this.openModal(row),
    };

    if (!this.table) {
      this.table = new Table({
        container,
        columns,
        data: this.students,
        keyField: '_id',
        pagination: true,
        pageSize: this.pageSize,
        onAction: actions,
        onRowClick: (row) => this.viewStudent(row),
      });
    } else {
      this.table.setData(this.students);
    }

    const emptyStateIcon = container.querySelector('.table-empty svg');
    if (emptyStateIcon) {
      emptyStateIcon.setAttribute('width', '40');
      emptyStateIcon.setAttribute('height', '40');
    }

    // Render pagination manually since we handle it via API
    this.renderPagination(container);
  }

  renderPagination(container) {
    if (this.totalPages <= 1) return;

    const pagination = document.createElement('nav');
    pagination.className = 'pagination';
    pagination.innerHTML = `
      <button type="button" class="btn btn-ghost btn-sm" ${this.currentPage === 1 ? 'disabled' : ''} data-page="${this.currentPage - 1}">‹</button>
      ${Array.from({ length: this.totalPages }, (_, i) => i + 1).map(p => `
        <button type="button" class="btn btn-sm ${p === this.currentPage ? 'btn-primary' : 'btn-ghost'}" data-page="${p}">${p}</button>
      `).join('')}
      <button type="button" class="btn btn-ghost btn-sm" ${this.currentPage === this.totalPages ? 'disabled' : ''} data-page="${this.currentPage + 1}">›</button>
    `;

    container.appendChild(pagination);

    pagination.querySelectorAll('button[data-page]').forEach(btn => {
      btn.addEventListener('click', () => {
        const page = parseInt(btn.dataset.page);
        if (page !== this.currentPage && page >= 1 && page <= this.totalPages) {
          this.loadStudents(page);
        }
      });
    });
  }

  bindEvents() {
    // Add student button
    document.getElementById('addStudentBtn')?.addEventListener('click', () => this.openModal());

    // Filter form
    const filterForm = document.getElementById('filterForm');
    const searchInput = document.getElementById('search');
    const readFilters = () => ({
      search: searchInput?.value.trim() || '',
      classId: document.getElementById('filterClass')?.value || '',
      status: document.getElementById('filterStatus')?.value || 'active',
    });

    filterForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      clearTimeout(this.searchDebounceTimer);
      this.filters = readFilters();
      this.loadStudents(1);
    });

    searchInput?.addEventListener('input', () => {
      clearTimeout(this.searchDebounceTimer);
      this.searchDebounceTimer = setTimeout(() => {
        this.filters = readFilters();
        this.loadStudents(1);
      }, 300);
    });

    // Clear filters
    document.getElementById('clearFilters')?.addEventListener('click', () => {
      clearTimeout(this.searchDebounceTimer);
      this.filters = { search: '', classId: '', status: 'active' };
      if (searchInput) searchInput.value = '';
      document.getElementById('filterClass').value = '';
      document.getElementById('filterStatus').value = 'active';
      this.loadStudents(1);
    });
  }

  viewStudent(student) {
    this.modal.open({
      title: `${student.code} - ${student.nameKh}`,
      content: `
        <div class="student-detail-list">
          <p><strong>${t('students.nameKhmer')}:</strong> ${escapeHtml(student.nameKh || '—')}</p>
          <p><strong>${t('students.nameEnglish')}:</strong> ${escapeHtml(student.nameEn || '—')}</p>
          <p><strong>${t('students.class')}:</strong> ${escapeHtml(student.classId?.name || '—')}</p>
          <div>
            <strong>${t('students.parentEmail')}:</strong>
            ${renderParentAccounts(student.parentAccounts)}
          </div>
        </div>
      `,
      footer: `<button type="button" class="btn btn-secondary" id="studentDetailsClose">${t('common.close')}</button>`,
    });
    document.getElementById('studentDetailsClose')?.addEventListener('click', () => this.modal.close());
  }

  async openModal(student = null) {
    const isEdit = !!student;
    const classes = this.classes;

    this.modal.open({
      title: isEdit ? t('students.editStudent') : t('students.addStudent'),
      content: `
        <form id="studentForm" novalidate>
          <div class="form-row">
            <div class="form-group">
              <label for="nameKh">${t('students.nameKhmer')} <span class="required">*</span></label>
              <input type="text" id="nameKh" name="nameKh" required maxlength="100" value="${student?.nameKh || ''}">
            </div>
            <div class="form-group">
              <label for="nameEn">${t('students.nameEnglish')}</label>
              <input type="text" id="nameEn" name="nameEn" maxlength="100" value="${student?.nameEn || ''}">
            </div>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label for="gender">${t('students.gender')} <span class="required">*</span></label>
              <select id="gender" name="gender" required>
                <option value="male" ${student?.gender === 'male' ? 'selected' : ''}>${t('students.male')}</option>
                <option value="female" ${student?.gender === 'female' ? 'selected' : ''}>${t('students.female')}</option>
              </select>
            </div>
            <div class="form-group">
              <label for="dateOfBirth">${t('students.dateOfBirth')}</label>
              <input type="date" id="dateOfBirth" name="dateOfBirth" value="${student?.dateOfBirth ? student.dateOfBirth.split('T')[0] : ''}">
            </div>
          </div>
          <div class="form-group">
            <label for="classId">${t('students.class')} <span class="required">*</span></label>
            <select id="classId" name="classId" required>
              ${classes.map(c => `<option value="${c._id}" ${student?.classId?._id === c._id || student?.classId === c._id ? 'selected' : ''}>${c.name}</option>`).join('')}
            </select>
          </div>
          ${isEdit ? `
            <div class="form-group">
              <label>${t('students.parentEmail')}</label>
              <div class="form-control-static">${renderParentAccounts(student.parentAccounts)}</div>
            </div>
          ` : ''}
          <div class="form-row">
            <div class="form-group">
              <label for="guardianName">${t('students.guardianName')}</label>
              <input type="text" id="guardianName" name="guardianName" maxlength="100" value="${student?.guardianName || ''}">
            </div>
            <div class="form-group">
              <label for="guardianPhone">${t('students.guardianPhone')}</label>
              <input type="tel" id="guardianPhone" name="guardianPhone" maxlength="20" value="${student?.guardianPhone || ''}">
            </div>
          </div>
          ${isEdit ? `
            <div class="form-group">
              <label for="status">${t('common.status')}</label>
              <select id="status" name="status">
                <option value="active" ${student?.status === 'active' ? 'selected' : ''}>${t('students.active')}</option>
                <option value="left" ${student?.status === 'left' ? 'selected' : ''}>${t('students.left')}</option>
              </select>
            </div>
          ` : ''}
          <div id="formError" class="error-message"></div>
        </form>
      `,
      footer: `
        <button type="button" class="btn btn-secondary" id="modalCancel">${t('common.cancel')}</button>
        <button type="button" class="btn btn-primary" id="modalSave">${t('common.save')}</button>
      `,
    });

    setTimeout(() => document.getElementById('nameKh')?.focus(), 100);

    document.getElementById('modalCancel').addEventListener('click', () => this.modal.close());
    document.getElementById('modalSave').addEventListener('click', () => this.saveStudent(student));
    document.getElementById('studentForm').addEventListener('submit', (e) => {
      e.preventDefault();
      this.saveStudent(student);
    });
  }

  async saveStudent(student) {
    const form = document.getElementById('studentForm');
    const errorDiv = document.getElementById('formError');
    const saveBtn = document.getElementById('modalSave');

    const formData = new FormData(form);
    const data = {
      nameKh: formData.get('nameKh'),
      nameEn: formData.get('nameEn') || '',
      gender: formData.get('gender'),
      dateOfBirth: formData.get('dateOfBirth') || null,
      classId: formData.get('classId'),
      guardianName: formData.get('guardianName') || '',
      guardianPhone: formData.get('guardianPhone') || '',
      status: formData.get('status') || 'active',
    };

    if (!data.nameKh || !data.gender || !data.classId) {
      errorDiv.textContent = t('validation.required');
      return;
    }

    saveBtn.classList.add('loading');
    errorDiv.textContent = '';

    try {
      if (student) {
        await api.updateStudent(student._id, data);
        toast.success(t('messages.updated'));
      } else {
        await api.createStudent(data);
        toast.success(t('messages.created'));
      }
      this.modal.close();
      this.loadStudents(this.currentPage);
    } catch (error) {
      errorDiv.textContent = error.data?.error || t('messages.error');
    } finally {
      saveBtn.classList.remove('loading');
    }
  }

  destroy() {
    clearTimeout(this.searchDebounceTimer);
    this.latestLoadId++;
    this.modal?.close();
    this.table = null;
  }
}

function renderParentAccounts(parents = []) {
  if (!parents.length) return `<span class="text-muted">${t('students.noParentAccount')}</span>`;
  return `<ul class="linked-student-list">${parents.map(parent => `
    <li>${escapeHtml(parent.name || '')} <a href="mailto:${escapeHtml(parent.email || '')}">${escapeHtml(parent.email || '')}</a></li>
  `).join('')}</ul>`;
}

function escapeHtml(value) {
  const element = document.createElement('span');
  element.textContent = String(value ?? '');
  return element.innerHTML;
}