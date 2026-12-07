/**
 * Users page for owner-managed users and admin-managed parent accounts
 */

import { app, t } from '../app.js';
import { api } from '../api.js';
import { toast } from '../components/toast.js';
import { Modal, confirmDialog } from '../components/modal.js';
import { Badge } from '../components/badge.js';
import { Table } from '../components/table.js';
import { getLanguage } from '../lang.js';

export default class UsersPage {
  constructor(params = {}) {
    this.params = params;
    this.users = [];
    this.staffUsers = [];
    this.parentUsers = [];
    this.students = [];
    this.studentsLoaded = false;
    this.classes = [];
    this.classesLoaded = false;
    this.table = null;
    this.modal = null;
    this.userFilter = 'staff';
    this.searchTerm = '';
  }

  async render(container) {
    this.modal = new Modal();
    container.innerHTML = this.getSkeleton();
    await this.loadUsers();
    container.innerHTML = this.getHTML();
    this.bindEvents();
    this.renderTable();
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
            <thead><tr><th>${t('users.name')}</th><th>${t('users.email')}</th><th>${t('users.role')}</th><th>${t('common.status')}</th><th>${t('common.actions')}</th></tr></thead>
            <tbody>${Array(5).fill('<tr><td colspan="5"><div class="skeleton-row"></div></td></tr>').join('')}</tbody>
          </table>
        </div>
      </section>
    `;
  }

  async loadUsers() {
    try {
      const [staff, parents, students, classes] = await Promise.all([
        api.getUsers({ role: 'staff' }),
        api.getUsers({ role: 'parent' }),
        this.loadAllStudents(),
        api.getClasses(),
      ]);
      if (!Array.isArray(classes)) {
        throw new Error('Invalid classes response');
      }
      this.staffUsers = (Array.isArray(staff) ? staff : [])
        .filter(user => ['owner', 'admin', 'teacher'].includes(user.role));
      this.parentUsers = (Array.isArray(parents) ? parents : [])
        .filter(user => user.role === 'parent');
      this.users = [...this.staffUsers, ...this.parentUsers];
      this.students = Array.isArray(students) ? students : [];
      this.studentsLoaded = true;
      this.classes = classes;
      this.classesLoaded = true;
      this.renderTable();
    } catch (error) {
      console.error('Failed to load users:', error);
      toast.error(t('messages.error'));
    }
  }

  async loadAllStudents() {
    const firstPage = await api.getStudents({ limit: 100 });
    const firstPageStudents = this.extractStudents(firstPage);
    const totalPages = this.extractTotalPages(firstPage);
    const remainingPages = await Promise.all(
      Array.from({ length: Math.max(0, totalPages - 1) }, (_, index) =>
        api.getStudents({ limit: 100, page: index + 2 })
      )
    );
    return [
      ...firstPageStudents,
      ...remainingPages.flatMap(page => this.extractStudents(page)),
    ];
  }

  extractStudents(response) {
    if (Array.isArray(response)) return response;
    if (Array.isArray(response?.students)) return response.students;
    if (Array.isArray(response?.data)) return response.data;
    if (Array.isArray(response?.data?.students)) return response.data.students;
    return [];
  }

  extractTotalPages(response) {
    const totalPages = response?.totalPages ?? response?.data?.totalPages;
    return Number.isInteger(totalPages) && totalPages > 0 ? totalPages : 1;
  }

  getHTML() {
    return `
      <section class="page">
        <header class="page-header">
          <h1>${t('nav.users')}</h1>
          <div class="users-page-actions">
            <button type="button" class="btn btn-secondary" id="exportParentsBtn">${t('users.exportCsv')}</button>
            <button type="button" class="btn btn-primary" id="addUserBtn">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <line x1="12" y1="5" x2="12" y2="19"></line>
                <line x1="5" y1="12" x2="19" y2="12"></line>
              </svg>
              ${t('users.addUser')}
            </button>
          </div>
        </header>

        <div class="card">
          <div class="card-body">
            <div class="users-filter-tabs" role="tablist" aria-label="${t('users.filterAccounts')}">
              <button type="button" class="users-filter-tab${this.userFilter === 'staff' ? ' active' : ''}" data-user-filter="staff" role="tab" aria-selected="${this.userFilter === 'staff'}">${t('users.staffAndTeachers')}</button>
              <button type="button" class="users-filter-tab${this.userFilter === 'parent' ? ' active' : ''}" data-user-filter="parent" role="tab" aria-selected="${this.userFilter === 'parent'}">${t('users.parents')}</button>
            </div>
            <div class="form-group users-search">
              <label class="sr-only" for="usersSearch">${t('users.searchPlaceholder')}</label>
              <input type="search" id="usersSearch" value="${this.escapeHtml(this.searchTerm)}" placeholder="${t('users.searchPlaceholder')}" aria-label="${t('users.searchPlaceholder')}">
            </div>
            <div id="usersTable"></div>
          </div>
        </div>
      </section>
    `;
  }

  renderTable() {
    const container = document.getElementById('usersTable');
    if (!container) return;
    const isAdmin = app.user?.role === 'admin';
    const parentView = this.userFilter === 'parent';
    const sourceUsers = parentView
      ? (Array.isArray(this.parentUsers) ? this.parentUsers : [])
      : (Array.isArray(this.staffUsers) ? this.staffUsers : []);
    const searchTerm = this.searchTerm.trim().toLocaleLowerCase();
    const users = sourceUsers.filter(user => {
      if (!searchTerm) return true;
      const linkedStudentText = this.getParentStudents(user)
        .filter(Boolean)
        .flatMap(student => [
          student.code,
          student.studentCode,
          student.name,
          student.nameKh,
          student.nameEn,
          student.classId?.name,
        ])
        .filter(Boolean)
        .join(' ');
      return `${user.name || ''} ${user.email || ''} ${linkedStudentText}`
        .toLocaleLowerCase()
        .includes(searchTerm);
    });

    if (parentView) {
      this.renderParentGroups(container, users, sourceUsers);
      return;
    }

    const columns = [
      {
        key: 'name',
        label: t('users.name'),
        sortable: true,
        format: value => this.escapeHtml(this.formatDisplayName(value)),
      },
      { key: 'email', label: t('users.email'), sortable: true },
      { key: 'role', label: t('users.role'), sortable: true, format: (v) => t(`users.roles.${v}`) },
      { key: 'active', label: t('common.status'), format: (v) => Badge.renderUserStatus(v) },
    ];

    const actions = {
      view: isAdmin ? null : (row) => this.openModal(row),
      edit: isAdmin ? null : (row) => this.openModal(row),
      render: (row) => {
        if (isAdmin) return '';
        const isSelf = row._id === (app.user?._id || app.user?.id);
        return `
          ${!isSelf ? `
            <button type="button" class="btn btn-ghost btn-sm action-edit" data-key="${row._id}" aria-label="${t('common.edit')}">${t('common.edit')}</button>
            <button type="button" class="btn btn-ghost btn-sm action-reset" data-key="${row._id}" aria-label="${t('users.resetPassword')}">${t('users.resetPassword')}</button>
            <button type="button" class="btn btn-ghost btn-sm action-toggle" data-key="${row._id}" data-active="${row.active}" aria-label="${row.active ? t('users.deactivate') : t('users.activate')}">${row.active ? t('users.deactivate') : t('users.activate')}</button>
          ` : ''}
        `;
      },
      reset: (row) => this.resetPassword(row._id),
      toggle: (row) => this.toggleUser(row._id, row.active),
    };

    if (this.table) {
      this.table.emptyMessage = sourceUsers.length ? t('common.noResults') : t('users.noStaff');
    }

    if (!this.table) {
      this.table = new Table({
        container,
        columns,
        data: users,
        keyField: '_id',
        pagination: false,
        emptyMessage: sourceUsers.length ? t('common.noResults') : t('users.noStaff'),
        onAction: actions,
      });
    } else {
      this.table.setColumns(columns);
      this.table.setData(users);
    }
  }

  getParentStudents(parent) {
    if (Array.isArray(parent?.students)) return parent.students;
    return Array.isArray(parent?.studentIds) ? parent.studentIds : [];
  }

  getStudentClass(student) {
    const classValue = student?.classId;
    if (classValue && typeof classValue === 'object') return classValue;
    const classId = String(classValue || '');
    return this.classes.find(classItem => String(classItem._id) === classId) || null;
  }

  getParentClassIds(parent) {
    return [...new Set(this.getParentStudents(parent)
      .map(student => {
        const classInfo = this.getStudentClass(student);
        return classInfo?._id ? String(classInfo._id) : '';
      })
      .filter(Boolean))];
  }

  renderParentGroups(visibleParents, sourceParents) {
    const userParents = Array.isArray(this.users)
      ? this.users.filter(user => user?.role === 'parent')
      : [];
    const fallbackParents = userParents.length
      ? userParents
      : (Array.isArray(this.parentUsers)
        ? this.parentUsers.filter(user => user?.role === 'parent')
        : []);
    const parentsList = Array.isArray(visibleParents) ? visibleParents : fallbackParents;
    const sourceParentsList = Array.isArray(sourceParents) ? sourceParents : fallbackParents;
    const container = document.getElementById('usersTable');
    if (!container) return;

    const selectedClassId = this.selectedParentClassId || 'all';
    const classCounts = new Map(this.classes.map(classItem => [
      String(classItem._id),
      sourceParentsList.filter(parent => this.getParentClassIds(parent).includes(String(classItem._id))).length,
    ]));
    const className = classItem => classItem.name
      || `${classItem.gradeLevel || ''}${classItem.section || ''}`;
    const isKh = getLanguage() !== 'en';

    const filterPills = [
      `<button type="button" class="users-parent-filter-pill${selectedClassId === 'all' ? ' active' : ''}" data-parent-class-filter="all" aria-pressed="${selectedClassId === 'all'}"><span>${isKh ? 'ទាំងអស់' : 'All'}</span><span class="users-parent-filter-count">${sourceParentsList.length}</span></button>`,
      ...this.classes.map(classItem => {
        const id = String(classItem._id);
        const name = className(classItem);
        const selected = id === selectedClassId;
        return `<button type="button" class="users-parent-filter-pill${selected ? ' active' : ''}" data-parent-class-filter="${this.escapeHtml(id)}" aria-pressed="${selected}"><span>${isKh ? 'ថ្នាក់' : 'Class'} ${this.escapeHtml(name)}</span><span class="users-parent-filter-count">${classCounts.get(id) || 0}</span></button>`;
      }),
    ].join('');

    const classFilteredParents = selectedClassId === 'all'
      ? parentsList
      : parentsList.filter(parent => this.getParentClassIds(parent).includes(selectedClassId));
    const groups = selectedClassId === 'all'
      ? this.classes.map(classItem => ({
        id: String(classItem._id),
        name: className(classItem),
        parents: classFilteredParents.filter(parent =>
          this.getParentClassIds(parent).includes(String(classItem._id))
        ),
      })).filter(group => group.parents.length)
      : [{
        id: selectedClassId,
        name: className(this.classes.find(classItem => String(classItem._id) === selectedClassId) || {}),
        parents: classFilteredParents,
      }];

    if (selectedClassId === 'all') {
      const unassignedParents = classFilteredParents.filter(parent => !this.getParentClassIds(parent).length);
      if (unassignedParents.length) {
        groups.push({
          id: 'unassigned',
          name: isKh ? 'មិនទាន់ភ្ជាប់ថ្នាក់' : 'No class assigned',
          parents: unassignedParents,
        });
      }
    }

    const emptyTitle = sourceParentsList.length
      ? t('common.noResults')
      : t('users.noParents');
    const emptySubtitle = isKh
      ? 'សូមបន្ថែមមាតាបិតា និងភ្ជាប់សិស្សទៅថ្នាក់រៀន'
      : 'Add parent accounts and link them to students in a class.';
    const emptyState = `
      <div class="users-parent-empty" role="status">
        <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
          <circle cx="9" cy="8" r="3"></circle>
          <path d="M3 20v-1a6 6 0 0 1 12 0v1"></path>
          <path d="M17 11a3 3 0 1 0-1-5.8M18 14a5 5 0 0 1 3 4.6V20"></path>
        </svg>
        <strong>${this.escapeHtml(emptyTitle)}</strong>
        <span>${this.escapeHtml(emptySubtitle)}</span>
      </div>
    `;

    container.innerHTML = `
      <div class="users-parent-groups">
        <div class="users-parent-filter-pills" role="group" aria-label="${isKh ? 'តម្រងតាមថ្នាក់' : 'Filter by class'}">${filterPills}</div>
        ${groups.length
          ? groups.map(group => this.renderParentGroup(group, isKh)).join('')
          : emptyState}
      </div>
    `;
  }

  renderParentGroup(group, isKh) {
    const studentsLabel = isKh ? 'សិស្ស' : 'Students';
    const contactLabel = isKh ? 'អ៊ីមែល និងទូរស័ព្ទ' : 'Email & phone';
    const actionsLabel = t('common.actions');
    const groupTitle = group.id === 'unassigned'
      ? group.name
      : (isKh ? `មាតាបិតាសិស្សថ្នាក់ ${group.name}` : `Parents of students in ${group.name}`);
    const canManage = app.user?.role === 'owner';
    const rows = group.parents.map(parent => {
      const children = this.getParentStudents(parent);
      const firstChild = children.find(Boolean);
      const phone = parent.phone || firstChild?.parentPhone || firstChild?.guardianPhone || '';
      const linkedStudents = children.filter(Boolean).length
        ? children.filter(Boolean).map(student => {
          const classInfo = this.getStudentClass(student);
          const classBadge = classInfo?.name
            || (classInfo ? `${classInfo.gradeLevel || ''}${classInfo.section || ''}` : '');
          const code = student.studentCode || student.code || '';
          return `
            <li class="users-parent-student">
              <span class="users-parent-student-name">${this.escapeHtml(this.formatDisplayName(student.name || student.nameKh, student.nameEn))}</span>
              ${classBadge ? `<span class="users-parent-class-badge">${this.escapeHtml(classBadge)}</span>` : ''}
              ${code ? `<span class="users-parent-student-code">${this.escapeHtml(code)}</span>` : ''}
            </li>
          `;
        }).join('')
        : `<li class="text-muted">—</li>`;

      return `
        <tr>
          <td><strong class="users-parent-name">${this.escapeHtml(this.formatDisplayName(parent.name))}</strong></td>
          <td class="users-parent-contact">
            <a href="mailto:${this.escapeHtml(parent.email || '')}">${this.escapeHtml(parent.email || '—')}</a>
            ${phone ? `<a href="tel:${this.escapeHtml(phone)}">${this.escapeHtml(phone)}</a>` : ''}
          </td>
          <td><ul class="users-parent-student-list">${linkedStudents}</ul></td>
          <td>${Badge.renderUserStatus(parent.active)}</td>
          <td class="users-parent-actions">
            ${canManage ? `
              <button type="button" class="btn btn-ghost btn-sm action-edit" data-key="${this.escapeHtml(parent._id)}" aria-label="${t('common.edit')}">${t('common.edit')}</button>
              <button type="button" class="btn btn-ghost btn-sm action-delete" data-key="${this.escapeHtml(parent._id)}" aria-label="${isKh ? 'លុប' : 'Delete'}">${isKh ? 'លុប' : 'Delete'}</button>
            ` : '<span class="text-muted">—</span>'}
          </td>
        </tr>
      `;
    }).join('');

    return `
      <section class="users-parent-class-group" aria-labelledby="parent-group-${this.escapeHtml(group.id)}">
        <header class="users-parent-class-heading">
          <h3 id="parent-group-${this.escapeHtml(group.id)}">${this.escapeHtml(groupTitle)}</h3>
          <span>${group.parents.length}</span>
        </header>
        <div class="table-wrapper table-responsive users-parent-table-wrapper">
          <table class="table users-parent-table">
            <thead>
              <tr>
                <th>${t('users.name')}</th>
                <th>${contactLabel}</th>
                <th>${studentsLabel}</th>
                <th>${t('common.status')}</th>
                <th>${actionsLabel}</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </section>
    `;
  }

  formatDisplayName(rawName, englishName = '') {
    const name = String(rawName || '').trim();
    const englishMatch = name.match(/\(([^()]*)\)\s*$/);
    if (getLanguage() === 'en') {
      return String(englishName || englishMatch?.[1] || name).trim();
    }
    return name.replace(/\s*\([^()]*\)\s*$/, '').trim();
  }

  bindEvents() {
    document.getElementById('addUserBtn')?.addEventListener('click', () => this.openModal());
    document.getElementById('exportParentsBtn')?.addEventListener('click', () => this.exportParentsCsv());
    document.querySelectorAll('[data-user-filter]').forEach(button => {
      button.addEventListener('click', () => {
        this.userFilter = button.dataset.userFilter;
        document.querySelectorAll('[data-user-filter]').forEach(tab => {
          const selected = tab === button;
          tab.classList.toggle('active', selected);
          tab.setAttribute('aria-selected', String(selected));
        });
        this.renderTable();
      });
    });
    document.getElementById('usersSearch')?.addEventListener('input', event => {
      this.searchTerm = event.target.value;
      this.renderTable();
    });
    document.getElementById('usersTable')?.addEventListener('click', event => {
      const classFilterButton = event.target.closest('[data-parent-class-filter]');
      if (classFilterButton) {
        this.selectedParentClassId = classFilterButton.dataset.parentClassFilter;
        this.renderTable();
        return;
      }

      const button = event.target.closest('button[data-key]');
      if (!button) return;
      if (button.classList.contains('action-edit')) {
        const parent = this.parentUsers.find(user => String(user._id) === button.dataset.key);
        if (parent && app.user?.role === 'owner') this.openModal(parent);
      } else if (button.classList.contains('action-delete')) {
        this.deleteParent(button.dataset.key);
      } else if (button.classList.contains('action-reset')) {
        this.resetPassword(button.dataset.key);
      } else if (button.classList.contains('action-toggle')) {
        this.toggleUser(button.dataset.key, button.dataset.active === 'true');
      }
    });
  }

  exportParentsCsv() {
    const parents = this.parentUsers;
    const headers = [
      t('users.name'),
      t('users.email'),
      t('users.linkedStudents'),
      t('students.class'),
    ];
    const rows = parents.map(parent => [
      parent.name || '',
      parent.email || '',
      (parent.studentIds || []).map(student =>
        `${student.code || ''} ${student.nameKh || ''}${student.nameEn ? ` (${student.nameEn})` : ''}`.trim()
      ).join('; '),
      [...new Set((parent.studentIds || []).map(student => student.classId?.name).filter(Boolean))].join(', '),
    ]);
    const csvEscape = value => {
      const text = String(value);
      const safeText = /^[\t\r ]*[=+\-@]/.test(text) ? `'${text}` : text;
      return `"${safeText.replace(/"/g, '""')}"`;
    };
    const csv = `\uFEFF${[headers, ...rows].map(row => row.map(csvEscape).join(',')).join('\r\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'parents-directory.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
    toast.success(t('users.parentDirectoryDownloaded'));
  }

  async openModal(user = null) {
    if (!this.studentsLoaded) {
      try {
        this.students = await this.loadAllStudents();
        this.studentsLoaded = true;
      } catch (error) {
        console.error('Failed to load students for user form:', error);
        toast.error(t('messages.error'));
        return;
      }
    }

    const isEdit = !!user;
    if (!this.classesLoaded) {
      try {
        const classes = await api.getClasses();
        if (!Array.isArray(classes)) {
          throw new Error('Invalid classes response');
        }
        this.classes = classes;
        this.classesLoaded = true;
      } catch (error) {
        console.error('Failed to load classes for user form:', error);
        toast.error(t('messages.error'));
        return;
      }
    }

    const isAdmin = app.user?.role === 'admin';
    const currentUserId = app.user?._id || app.user?.id;
    const selectedRole = isAdmin ? 'parent' : user?.role || 'admin';
    const selectedStudentIds = new Set(
      (Array.isArray(user?.studentIds) ? user.studentIds : [])
        .map(student => String(student?._id || student))
    );

    this.modal.open({
      title: isEdit ? t('users.editUser') : t('users.addUser'),
      content: `
        <form id="userForm" novalidate>
          <div id="formError" class="error-message user-form-error" role="alert" aria-live="assertive"></div>
          <div class="form-group">
            <label for="userName">${t('users.name')} <span class="required">*</span></label>
            <input type="text" id="userName" name="name" required maxlength="100" value="${user?.name || ''}">
          </div>
          <div class="form-group">
            <label for="userEmail">${t('users.email')} <span class="required">*</span></label>
            <input type="email" id="userEmail" name="email" required maxlength="255" value="${user?.email || ''}" ${isEdit ? '' : 'autocomplete="email"'} />
          </div>
          ${!isEdit ? `
            <div class="form-group">
              <label for="userPassword">${t('users.password')} <span class="required">*</span></label>
              <input type="password" id="userPassword" name="password" required minlength="6" autocomplete="new-password">
              <span class="help-text">${t('users.passwordMinLength')}</span>
            </div>
            <div class="form-group">
              <label for="userConfirmPassword">${t('users.confirmPassword')} <span class="required">*</span></label>
              <input type="password" id="userConfirmPassword" name="confirmPassword" required minlength="6" autocomplete="new-password">
            </div>
          ` : ''}
          <div class="form-group">
            <label for="userRole">${t('users.role')} <span class="required">*</span></label>
            ${isAdmin ? `
              <input type="hidden" name="role" value="parent">
              <div class="form-control-static">${t('users.roles.parent')}</div>
            ` : `
              <select id="userRole" name="role" required ${isEdit && user._id === currentUserId ? 'disabled' : ''}>
                <option value="owner" ${selectedRole === 'owner' ? 'selected' : ''}>${t('users.roles.owner')}</option>
                <option value="admin" ${selectedRole === 'admin' ? 'selected' : ''}>${t('users.roles.admin')}</option>
                ${selectedRole === 'accountant' ? `<option value="accountant" selected>${t('users.roles.accountant')}</option>` : ''}
                <option value="teacher" ${selectedRole === 'teacher' ? 'selected' : ''}>${t('users.roles.teacher')}</option>
                <option value="parent" ${selectedRole === 'parent' ? 'selected' : ''}>${t('users.roles.parent')}</option>
              </select>
            `}
          </div>
          <div class="form-group" id="teacherBankFields" ${selectedRole === 'teacher' ? '' : 'hidden'}>
            <label for="teacherBankName">ឈ្មោះធនាគារ (Bank Name)</label>
            <input type="text" id="teacherBankName" name="bankName" maxlength="100" value="${this.escapeHtml(user?.bankName || '')}">
            <label for="teacherBankAccountNumber">លេខគណនី / កាតធនាគារ (Bank Account / Card Number)</label>
            <input type="text" id="teacherBankAccountNumber" name="bankAccountNumber" maxlength="40" autocomplete="off" value="${this.escapeHtml(user?.bankAccountNumber || '')}">
          </div>
          <div class="form-group" id="parentStudentSelector" ${selectedRole === 'parent' ? '' : 'hidden'}>
            <div class="form-group">
              <label for="parentPhone">លេខទូរស័ព្ទមាតាបិតា (Parent Phone)</label>
              <input type="tel" id="parentPhone" name="parentPhone" maxlength="20" autocomplete="tel" value="${this.escapeHtml(user?.phone || '')}">
            </div>
            <div class="parent-student-tabs" id="parentStudentModeTabs" role="tablist" aria-label="Student registration mode">
              <button type="button" class="parent-student-tab active" role="tab" aria-selected="true" aria-controls="newStudentPanel" data-student-mode="new">
                ចុះឈ្មោះសិស្សថ្មី (New Student)
              </button>
              <button type="button" class="parent-student-tab" role="tab" aria-selected="false" aria-controls="existingStudentPanel" data-student-mode="existing">
                ភ្ជាប់សិស្សមានស្រាប់ (Existing Student)
              </button>
            </div>
            <div id="newStudentPanel" class="parent-student-panel" role="tabpanel">
              <div id="newStudentRows">${this.renderNewStudentRow(0)}</div>
              <button type="button" class="btn btn-secondary btn-sm" id="addAnotherStudent">
                + បន្ថែមកូនម្នាក់ទៀត (+ Add Another Child)
              </button>
            </div>
            <div id="existingStudentPanel" class="parent-student-panel" role="tabpanel" hidden>
              ${this.renderExistingStudentSelector(selectedStudentIds)}
            </div>
          </div>
          ${isEdit ? `
            <div class="form-group">
              <label for="userActive">${t('common.status')}</label>
              <select id="userActive" name="active" ${user._id === currentUserId ? 'disabled' : ''}>
                <option value="true" ${user?.active ? 'selected' : ''}>${t('common.active')}</option>
                <option value="false" ${!user?.active ? 'selected' : ''}>${t('common.inactive')}</option>
              </select>
            </div>
          ` : ''}
        </form>
      `,
      footer: `
        <button type="button" class="btn btn-secondary" id="modalCancel">${t('common.cancel')}</button>
        <button type="button" class="btn btn-primary" id="modalSave">${t('common.save')}</button>
      `,
    });

    setTimeout(() => document.getElementById('userName')?.focus(), 100);

    const roleEl = document.querySelector('#userForm select#userRole');
    const parentStudentSelector = document.querySelector('#parentStudentSelector');
    const teacherBankFields = document.querySelector('#teacherBankFields');
    const syncParentStudentSelector = () => {
      const selectedOption = roleEl?.options?.[roleEl.selectedIndex];
      const roleValue = roleEl?.value || document.querySelector('#userForm [name="role"]')?.value;
      const isParent = roleValue === 'parent' || selectedOption?.text?.includes('មាតាបិតា');
      if (parentStudentSelector) {
        parentStudentSelector.hidden = !isParent;
        parentStudentSelector.style.display = isParent ? 'block' : 'none';
      }
      if (teacherBankFields) {
        const isTeacher = roleValue === 'teacher';
        teacherBankFields.hidden = !isTeacher;
        teacherBankFields.style.display = isTeacher ? 'block' : 'none';
      }
    };
    roleEl?.addEventListener('change', syncParentStudentSelector);
    syncParentStudentSelector();

    document.querySelectorAll('#parentStudentModeTabs [data-student-mode]').forEach(tab => {
      tab.addEventListener('click', () => {
        const mode = tab.dataset.studentMode;
        document.querySelectorAll('#parentStudentModeTabs [data-student-mode]').forEach(modeTab => {
          const isActive = modeTab === tab;
          modeTab.classList.toggle('active', isActive);
          modeTab.setAttribute('aria-selected', String(isActive));
        });
        document.getElementById('newStudentPanel').hidden = mode !== 'new';
        document.getElementById('existingStudentPanel').hidden = mode !== 'existing';
      });
    });

    let newStudentIndex = 1;
    document.getElementById('addAnotherStudent')?.addEventListener('click', () => {
      document.getElementById('newStudentRows')
        ?.insertAdjacentHTML('beforeend', this.renderNewStudentRow(newStudentIndex++));
    });
    document.getElementById('newStudentRows')?.addEventListener('click', event => {
      const removeButton = event.target.closest('[data-remove-student]');
      removeButton?.closest('[data-new-student-row]')?.remove();
    });

    document.getElementById('parentStudentSearch')?.addEventListener('input', event => {
      const searchTerm = event.target.value.trim().toLocaleLowerCase();
      document.querySelectorAll('#parentStudentList [data-student-search]').forEach(option => {
        option.hidden = !option.dataset.studentSearch.includes(searchTerm);
      });
    });

    document.getElementById('modalCancel').addEventListener('click', () => this.modal.close());
    document.getElementById('modalSave').addEventListener('click', () => this.saveUser(user));
    document.getElementById('userForm').addEventListener('submit', (e) => {
      e.preventDefault();
      this.saveUser(user);
    });
    document.getElementById('userForm').addEventListener('input', event => {
      event.target.removeAttribute('aria-invalid');
      if (!document.querySelector('#userForm [aria-invalid="true"]')) {
        document.getElementById('formError').textContent = '';
      }
    });
    document.getElementById('userForm').addEventListener('change', event => {
      event.target.removeAttribute('aria-invalid');
      if (!document.querySelector('#userForm [aria-invalid="true"]')) {
        document.getElementById('formError').textContent = '';
      }
    });
  }

  renderNewStudentRow(index) {
    const classOptions = this.classes.map(classItem => {
      const className = classItem.name || `${classItem.gradeLevel}${classItem.section || ''}`;
      return `<option value="${this.escapeHtml(String(classItem._id))}">${this.escapeHtml(className)}</option>`;
    }).join('');

    return `
      <div class="parent-new-student-row" data-new-student-row>
        <div class="form-row">
          <div class="form-group">
            <label for="newStudentKhmer${index}">ឈ្មោះសិស្សជាភាសាខ្មែរ (Khmer Name) <span class="required">*</span></label>
            <input type="text" id="newStudentKhmer${index}" data-child-name maxlength="100">
          </div>
          <div class="form-group">
            <label for="newStudentEnglish${index}">ឈ្មោះអង់គ្លេស (English Name)</label>
            <input type="text" id="newStudentEnglish${index}" data-child-english maxlength="100">
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label for="newStudentGender${index}">ភេទ (Gender) <span class="required">*</span></label>
            <select id="newStudentGender${index}" data-child-gender>
              <option value="">ជ្រើសរើសភេទ (Select gender)</option>
              <option value="male">ប្រុស (Male)</option>
              <option value="female">ស្រី (Female)</option>
            </select>
          </div>
          <div class="form-group">
            <label for="newStudentClass${index}">ថ្នាក់សិក្សា (Class) <span class="required">*</span></label>
            <select id="newStudentClass${index}" data-child-class>
              <option value="">ជ្រើសរើសថ្នាក់ (Select class)</option>
              ${classOptions}
            </select>
          </div>
        </div>
        ${index > 0 ? `
          <button type="button" class="btn btn-secondary btn-sm parent-remove-student" data-remove-student>
            លុបកូន (Remove)
          </button>
        ` : ''}
      </div>
    `;
  }

  renderExistingStudentSelector(selectedStudentIds) {
    return `
      <label for="parentStudentSearch">${t('users.linkedStudents')}</label>
      <input
        type="search"
        id="parentStudentSearch"
        placeholder="${this.escapeHtml(t('users.studentSearchPlaceholder'))}"
        autocomplete="off"
      >
      <div class="student-check-list" id="parentStudentList" aria-label="${this.escapeHtml(t('users.linkedStudents'))}">
        ${this.renderStudentOptions(selectedStudentIds)}
      </div>
      <span class="help-text">${t('users.selectLinkedStudents')}</span>
    `;
  }

  renderStudentOptions(selectedStudentIds) {
    const students = Array.isArray(this.students) ? this.students : [];
    if (!students.length) {
      return `<p class="text-muted">${this.escapeHtml(t('users.noStudentsAvailable'))}</p>`;
    }

    return students.map(student => {
      const studentId = String(student._id);
      const className = student.classId?.name
        || (student.classId?.gradeLevel && student.classId?.section
          ? `${student.classId.gradeLevel}${student.classId.section}`
          : '');
      const studentName = student.nameKh || student.nameEn || '';
      const label = `${student.code || ''} - ${studentName}`;
      const searchText = [
        student.code,
        student.nameKh,
        student.nameEn,
        className,
      ].filter(Boolean).join(' ').toLocaleLowerCase();

      return `
        <label class="student-check-option" data-student-search="${this.escapeHtml(searchText)}">
          <input type="checkbox" name="studentIds" value="${this.escapeHtml(studentId)}" ${selectedStudentIds.has(studentId) ? 'checked' : ''}>
          <span>${this.escapeHtml(label)}</span>
        </label>
      `;
    }).join('');
  }

  async saveUser(user) {
    const form = document.getElementById('userForm');
    const errorDiv = document.getElementById('formError');
    const saveBtn = document.getElementById('modalSave');
    if (!form || !errorDiv || !saveBtn || saveBtn.disabled) return;

    errorDiv.textContent = '';
    form.querySelectorAll('[aria-invalid="true"]').forEach(field => field.removeAttribute('aria-invalid'));
    const showValidationError = (message, selectorOrField) => {
      errorDiv.textContent = message;
      const field = typeof selectorOrField === 'string'
        ? form.querySelector(selectorOrField)
        : selectorOrField;
      if (field) {
        field.setAttribute('aria-invalid', 'true');
        field.focus({ preventScroll: true });
        field.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    };

    const formData = new FormData(form);
    const data = {
      name: String(formData.get('name') || '').trim(),
      email: String(formData.get('email') || '').trim(),
      role: String(formData.get('role') || user?.role || '').trim(),
      active: user ? formData.get('active') === 'true' : true,
      studentIds: formData.getAll('studentIds'),
    };
    if (data.role === 'teacher') {
      data.bankName = String(formData.get('bankName') || '').trim();
      data.bankAccountNumber = String(formData.get('bankAccountNumber') || '').trim();
    }
    const studentRows = Array.from(form.querySelectorAll('[data-new-student-row]')).map(row => ({
      khmerName: row.querySelector('[data-child-name]').value.trim(),
      englishName: row.querySelector('[data-child-english]').value.trim(),
      gender: row.querySelector('[data-child-gender]').value,
      classId: row.querySelector('[data-child-class]').value,
    }));
    const newStudents = studentRows.filter(student => student.khmerName);

    if (!data.name) {
      showValidationError(t('users.accountNameRequired'), '#userName');
      return;
    }
    if (!data.email) {
      showValidationError(t('users.accountEmailRequired'), '#userEmail');
      return;
    }
    if (form.querySelector('#userEmail')?.validity.typeMismatch) {
      showValidationError(t('users.accountEmailInvalid'), '#userEmail');
      return;
    }
    if (!data.role) {
      showValidationError(t('users.accountRoleRequired'), '#userRole');
      return;
    }

    if (data.role === 'parent') {
      const incompleteStudentIndex = studentRows.findIndex(student =>
        (student.khmerName || student.englishName || student.gender || student.classId)
        && (!student.khmerName || !student.gender || !student.classId)
      );
      if (incompleteStudentIndex !== -1) {
        const incompleteStudent = studentRows[incompleteStudentIndex];
        const missingField = !incompleteStudent.khmerName
          ? '[data-child-name]'
          : !incompleteStudent.gender
            ? '[data-child-gender]'
            : '[data-child-class]';
        document.querySelector('#parentStudentModeTabs [data-student-mode="new"]')?.click();
        const rows = form.querySelectorAll('[data-new-student-row]');
        showValidationError(
          t('users.completeNewStudent'),
          rows[incompleteStudentIndex]?.querySelector(missingField)
        );
        return;
      }
      if (data.studentIds.length === 0 && newStudents.length === 0) {
        const existingMode = document.querySelector('#parentStudentModeTabs [data-student-mode="existing"][aria-selected="true"]');
        showValidationError(
          t('users.addStudentOrSelect'),
          existingMode ? '#parentStudentSearch' : '[data-child-name]'
        );
        return;
      }
      data.newStudents = newStudents;
      data.parentPhone = formData.get('parentPhone') || '';
    }

    if (!user) {
      const password = formData.get('password');
      const confirmPassword = formData.get('confirmPassword');

      if (!password || password.length < 6) {
        showValidationError(t('users.passwordMinLength'), '#userPassword');
        return;
      }

      if (password !== confirmPassword) {
        showValidationError(t('users.passwordsDontMatch'), '#userConfirmPassword');
        return;
      }

      data.password = password;
    }

    saveBtn.classList.add('loading');
    saveBtn.disabled = true;
    errorDiv.textContent = '';

    try {
      if (user) {
        await api.updateUser(user._id, data);
        toast.success(t('users.userUpdated'));
      } else {
        const payload = {
          ...data,
          ...(data.password ? { password: '[REDACTED]' } : {}),
        };
        console.log('CREATE USER PAYLOAD:', payload);
        await api.createUser(data);
        toast.success(t('users.userCreated'));
      }
      this.modal.close();
      this.loadUsers();
    } catch (error) {
      errorDiv.textContent = error.data?.error || t('messages.error');
    } finally {
      saveBtn.classList.remove('loading');
      saveBtn.disabled = false;
    }
  }

  async resetPassword(userId) {
    const password = prompt(t('users.confirmResetPassword'));
    if (!password || password.length < 6) {
      if (password !== null) {
        alert(t('users.passwordMinLength'));
      }
      return;
    }

    try {
      await api.resetPassword(userId, password);
      toast.success(t('users.passwordReset'));
    } catch (error) {
      toast.error(t('messages.error'));
    }
  }

  async deleteParent(userId) {
    const isKh = getLanguage() !== 'en';
    const confirmed = await confirmDialog(
      isKh ? 'តើអ្នកពិតជាចង់លុបគណនីមាតាបិតានេះមែនទេ?' : 'Are you sure you want to delete this parent account?',
      { title: isKh ? 'លុបគណនីមាតាបិតា' : 'Delete parent account', danger: true }
    );
    if (!confirmed) return;

    try {
      await api.deleteParentUser(userId);
      toast.success(isKh ? 'បានលុបគណនីមាតាបិតាដោយជោគជ័យ' : 'Parent account deleted successfully');
      await this.loadUsers();
    } catch (error) {
      console.error('Failed to delete parent account:', error);
      toast.error(error.data?.error || t('messages.error'));
    }
  }

  escapeHtml(value) {
    const element = document.createElement('span');
    element.textContent = String(value ?? '');
    return element.innerHTML;
  }

  async toggleUser(userId, currentActive) {
    const action = currentActive ? t('users.deactivate') : t('users.activate');
    const confirmed = await confirmDialog(
      t('users.confirmDeactivate'),
      { title: action, danger: currentActive }
    );

    if (!confirmed) return;

    try {
      await api.deactivateUser(userId);
      toast.success(t(currentActive ? 'users.userDeactivated' : 'users.userActivated'));
      this.loadUsers();
    } catch (error) {
      toast.error(t('messages.error'));
    }
  }

  destroy() {
    this.modal?.close();
    this.table = null;
  }
}