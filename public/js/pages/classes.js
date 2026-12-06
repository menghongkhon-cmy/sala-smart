/**
 * Classes Page for Sala Smart
 */

import { app, t } from '../app.js';
import { api } from '../api.js';
import { toast } from '../components/toast.js';
import { Modal, confirmDialog } from '../components/modal.js';
import { Badge } from '../components/badge.js';

export default class ClassesPage {
  constructor(params = {}) {
    this.params = params;
    this.classes = [];
    this.teachers = [];
    this.modal = null;
  }

  async render(container) {
    this.modal = new Modal();
    container.innerHTML = this.getSkeleton();
    await this.loadData();
    container.innerHTML = this.getHTML();
    this.bindEvents();
  }

  getSkeleton() {
    return `
      <section class="page">
        <header class="page-header">
          <h1 class="skeleton-title"></h1>
          <button class="btn btn-primary skeleton-btn"></button>
        </header>
        <div class="table-wrapper table-responsive">
          <table class="table">
            <thead><tr><th>${t('classes.className')}</th><th>${t('classes.grade')}</th><th>${t('classes.teacher')}</th><th>${t('classes.monthlyFee')}</th><th>${t('classes.studentsCount')}</th><th>${t('common.actions')}</th></tr></thead>
            <tbody>${Array(5).fill('<tr><td colspan="6"><div class="skeleton-row"></div></td></tr>').join('')}</tbody>
          </table>
        </div>
      </section>
    `;
  }

  async loadData() {
    try {
      const teacherRequest = ['owner', 'admin'].includes(app.user?.role)
        ? api.getUsers({ role: 'teacher' }).then(users => users.filter(user => user.active))
        : Promise.resolve([]);
      const [classes, teachers] = await Promise.all([api.getClasses(), teacherRequest]);
      this.classes = classes;
      this.teachers = teachers;
    } catch (error) {
      console.error('Failed to load classes:', error);
      toast.error(t('messages.error'));
    }
  }

  getHTML() {
    const canCreate = app.can('classes', 'create');
    const canEdit = app.can('classes', 'edit');
    const canDelete = app.can('classes', 'delete');

    return `
      <section class="page">
        <header class="page-header">
          <h1>${t('nav.classes')}</h1>
          ${canCreate ? `
            <button type="button" class="btn btn-primary" id="addClassBtn">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <line x1="12" y1="5" x2="12" y2="19"></line>
                <line x1="5" y1="12" x2="19" y2="12"></line>
              </svg>
              ${t('classes.addClass')}
            </button>
          ` : ''}
        </header>

        <div class="card">
          <div class="card-body">
            <div class="table-wrapper table-responsive">
              <table class="table">
                <thead>
                  <tr>
                    <th scope="col">${t('classes.className')}</th>
                    <th scope="col">${t('classes.grade')}</th>
                    <th scope="col">${t('classes.section')}</th>
                    <th scope="col">${t('classes.teacher')}</th>
                    <th scope="col">${t('classes.monthlyFee')}</th>
                    <th scope="col">${t('classes.studentsCount')}</th>
                    <th scope="col">${t('common.status')}</th>
                    <th scope="col">${t('common.actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  ${this.classes.length > 0 ? this.classes.map(c => this.renderRow(c, canEdit, canDelete)).join('') : this.renderEmpty()}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>
    `;
  }

  renderRow(c, canEdit, canDelete) {
    const teacherName = c.teacherId?.name || t('classes.noTeacher');
    const actions = canEdit ? `
      <button type="button" class="btn btn-ghost btn-sm action-edit" data-id="${c._id}" aria-label="${t('common.edit')}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
          <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
        </svg>
      </button>
      ${canDelete ? `<button type="button" class="btn btn-ghost btn-sm action-delete" data-id="${c._id}" aria-label="${t('common.delete')}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <polyline points="3 6 5 6 21 6"></polyline>
          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
        </svg>
      </button>` : ''}
    ` : '';

    return `
      <tr>
        <td><strong>${c.name}</strong></td>
        <td>${c.gradeLevel}</td>
        <td>${c.section}</td>
        <td>${teacherName}</td>
        <td>${app.formatCurrency(c.monthlyFeeCents)}</td>
        <td>${c.studentsCount || 0}</td>
        <td>${Badge.renderUserStatus(c.active)}</td>
        <td class="text-center">${actions}</td>
      </tr>
    `;
  }

  renderEmpty() {
    return `
      <tr>
        <td colspan="8" class="text-center">
          <div class="table-empty">
            <p>${t('classes.noClasses')}</p>
          </div>
        </td>
      </tr>
    `;
  }

  bindEvents() {
    // Add class button
    document.getElementById('addClassBtn')?.addEventListener('click', () => this.openModal());

    // Edit buttons
    document.querySelectorAll('.action-edit').forEach(btn => {
      btn.addEventListener('click', () => this.openModal(btn.dataset.id));
    });

    // Delete buttons
    document.querySelectorAll('.action-delete').forEach(btn => {
      btn.addEventListener('click', () => this.deleteClass(btn.dataset.id));
    });
  }

  async openModal(classId = null) {
    const isEdit = !!classId;
    const classData = classId ? this.classes.find(c => c._id === classId) : null;

    const teacherOptions = this.teachers
      .filter(t => !classData || t._id === classData.teacherId?._id || !this.classes.some(c => c.teacherId?._id === t._id && c._id !== classId))
      .map(t => `<option value="${t._id}" ${classData?.teacherId?._id === t._id ? 'selected' : ''}>${t.name}</option>`)
      .join('');

    this.modal.open({
      title: isEdit ? t('classes.editClass') : t('classes.addClass'),
      content: `
        <form id="classForm" novalidate>
          <div class="form-group">
            <label for="className">${t('classes.className')} <span class="required">*</span></label>
            <input type="text" id="className" name="name" required maxlength="20" value="${classData?.name || ''}" placeholder="${t('classes.exampleClass')}">
          </div>
          <div class="form-group">
            <label for="gradeLevel">${t('classes.grade')} <span class="required">*</span></label>
            <select id="gradeLevel" name="gradeLevel" required>
              ${[1,2,3,4,5,6,7,8].map(g => `<option value="${g}" ${classData?.gradeLevel === g ? 'selected' : ''}>${t('classes.grade')} ${g}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label for="section">${t('classes.section')} <span class="required">*</span></label>
            <select id="section" name="section" required>
              ${['A','B','C','D'].map(s => `<option value="${s}" ${classData?.section === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label for="teacherId">${t('classes.teacher')}</label>
            <select id="teacherId" name="teacherId">
              <option value="">${t('classes.selectTeacher')}</option>
              ${teacherOptions}
            </select>
          </div>
          <div class="form-group">
            <label for="monthlyFeeCents">${t('classes.monthlyFee')} <span class="required">*</span></label>
            <div class="input-group">
              <input type="number" id="monthlyFeeCents" name="monthlyFeeCents" required min="0" step="100" value="${classData?.monthlyFeeCents || 4000}">
              <span class="input-suffix">${t('common.currencyName')}</span>
            </div>
          </div>
          <div id="formError" class="error-message"></div>
        </form>
      `,
      footer: `
        <button type="button" class="btn btn-secondary" id="modalCancel">${t('common.cancel')}</button>
        <button type="button" class="btn btn-primary" id="modalSave">${t('common.save')}</button>
      `,
    });

    // Focus first input
    setTimeout(() => document.getElementById('className')?.focus(), 100);

    document.getElementById('modalCancel').addEventListener('click', () => this.modal.close());
    document.getElementById('modalSave').addEventListener('click', () => this.saveClass(classId));
    document.getElementById('classForm').addEventListener('submit', (e) => {
      e.preventDefault();
      this.saveClass(classId);
    });
  }

  async saveClass(classId) {
    const form = document.getElementById('classForm');
    const errorDiv = document.getElementById('formError');
    const saveBtn = document.getElementById('modalSave');

    const formData = new FormData(form);
    const data = {
      name: formData.get('name'),
      gradeLevel: parseInt(formData.get('gradeLevel')),
      section: formData.get('section'),
      teacherId: formData.get('teacherId') || null,
      monthlyFeeCents: parseInt(formData.get('monthlyFeeCents')),
    };

    if (!data.name || !data.gradeLevel || !data.section || isNaN(data.monthlyFeeCents)) {
      errorDiv.textContent = t('validation.required');
      return;
    }

    saveBtn.classList.add('loading');
    errorDiv.textContent = '';

    try {
      if (classId) {
        await api.updateClass(classId, data);
        toast.success(t('messages.updated'));
      } else {
        await api.createClass(data);
        toast.success(t('messages.created'));
      }
      this.modal.close();
      this.loadData().then(() => this.render(document.getElementById('pageContent')));
    } catch (error) {
      errorDiv.textContent = error.data?.error || t('messages.error');
    } finally {
      saveBtn.classList.remove('loading');
    }
  }

  async deleteClass(classId) {
    const confirmed = await confirmDialog(
      t('classes.confirmDelete'),
      { title: t('classes.editClass'), danger: true }
    );

    if (!confirmed) return;

    try {
      // Note: Delete not implemented in API yet, would need to add
      toast.error(t('messages.error'));
    } catch (error) {
      toast.error(t('messages.error'));
    }
  }

  destroy() {
    this.modal?.close();
  }
}