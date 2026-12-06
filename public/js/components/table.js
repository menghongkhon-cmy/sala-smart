/**
 * Table Component for Sala Smart
 * Renders accessible, responsive tables with sorting, pagination, and mobile card view
 */

import { t } from '../lang.js';

export class Table {
  constructor(options = {}) {
    this.container = options.container;
    this.columns = options.columns || [];
    this.data = options.data || [];
    this.keyField = options.keyField || 'id';
    this.sortable = options.sortable !== false;
    this.pagination = options.pagination !== false;
    this.pageSize = options.pageSize || 10;
    this.onRowClick = options.onRowClick;
    this.onAction = options.onAction;
    this.emptyMessage = options.emptyMessage || t('common.noResults');
    this.loading = false;
    this.sortColumn = null;
    this.sortDirection = 'asc';
    this.currentPage = 1;

    this.render();
  }

  setData(data) {
    this.data = data;
    this.currentPage = 1;
    this.render();
  }

  setLoading(loading) {
    this.loading = loading;
    this.render();
  }

  setColumns(columns) {
    this.columns = columns;
    this.render();
  }

  getPaginatedData() {
    if (!this.pagination) return this.data;
    const start = (this.currentPage - 1) * this.pageSize;
    return this.data.slice(start, start + this.pageSize);
  }

  getTotalPages() {
    if (!this.pagination) return 1;
    return Math.ceil(this.data.length / this.pageSize) || 1;
  }

  sortData(data) {
    if (!this.sortColumn) return data;

    return [...data].sort((a, b) => {
      const aVal = a[this.sortColumn];
      const bVal = b[this.sortColumn];

      if (aVal === null || aVal === undefined) return 1;
      if (bVal === null || bVal === undefined) return -1;

      let comparison = 0;
      if (typeof aVal === 'string') {
        comparison = aVal.localeCompare(bVal, 'km');
      } else if (typeof aVal === 'number') {
        comparison = aVal - bVal;
      } else if (aVal instanceof Date) {
        comparison = aVal - bVal;
      } else {
        comparison = String(aVal).localeCompare(String(bVal), 'km');
      }

      return this.sortDirection === 'asc' ? comparison : -comparison;
    });
  }

  handleSort(column) {
    if (!this.sortable || !column.sortable) return;

    if (this.sortColumn === column.key) {
      this.sortDirection = this.sortDirection === 'asc' ? 'desc' : 'asc';
    } else {
      this.sortColumn = column.key;
      this.sortDirection = 'asc';
    }
    this.render();
  }

  handlePageChange(page) {
    this.currentPage = Math.max(1, Math.min(page, this.getTotalPages()));
    this.render();
  }

  formatValue(value, column) {
    if (value === null || value === undefined || value === '') {
      return '<span class="text-muted">—</span>';
    }

    if (column.format) {
      return column.format(value);
    }

    if (typeof value === 'boolean') {
      return value ? t('common.yes') : t('common.no');
    }

    if (value instanceof Date) {
      return value.toLocaleDateString(document.documentElement.lang === 'en' ? 'en-US' : 'km-KH');
    }

    return this.escapeHtml(String(value));
  }

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  render() {
    if (!this.container) return;

    if (this.loading) {
      this.container.innerHTML = this.renderLoading();
      return;
    }

    const sortedData = this.sortData(this.data);
    const paginatedData = this.getPaginatedData();

    if (paginatedData.length === 0) {
      this.container.innerHTML = this.renderEmpty();
      return;
    }

    this.container.innerHTML = `
      <div class="table-wrapper table-responsive">
        <table class="table" role="grid">
          <thead>
            <tr>
              ${this.columns.map(col => this.renderHeaderCell(col)).join('')}
              ${this.onAction ? '<th scope="col">' + t('common.actions') + '</th>' : ''}
            </tr>
          </thead>
          <tbody>
            ${paginatedData.map(row => this.renderRow(row)).join('')}
          </tbody>
        </table>
      </div>
      ${this.pagination && this.getTotalPages() > 1 ? this.renderPagination() : ''}
    `;

    this.bindEvents();
  }

  renderHeaderCell(column) {
    const sortable = this.sortable && column.sortable;
    const sortIcon = this.sortColumn === column.key
      ? (this.sortDirection === 'asc' ? '▲' : '▼')
      : '';

    return `
      <th scope="col" ${sortable ? 'tabindex="0"' : ''} data-sort="${column.key}" class="${sortable ? 'sortable' : ''}">
        ${column.label}
        ${sortable ? `<span class="sort-icon" aria-hidden="true">${sortIcon}</span>` : ''}
      </th>
    `;
  }

  renderRow(row) {
    const key = row[this.keyField];
    const clickable = this.onRowClick ? 'clickable' : '';

    return `
      <tr data-key="${this.escapeHtml(key)}" class="${clickable}">
        ${this.columns.map(col => `
          <td${col.align ? ` class="text-${col.align}"` : ''}>
            ${this.formatValue(row[col.key], col)}
          </td>
        `).join('')}
        ${this.onAction ? `
          <td class="text-center">
            <div class="action-buttons">
              ${this.onAction.render ? this.onAction.render(row) : this.renderDefaultActions(row)}
            </div>
          </td>
        ` : ''}
      </tr>
    `;
  }

  renderDefaultActions(row) {
    return `
      <button type="button" class="btn btn-ghost btn-sm action-view" data-key="${this.escapeHtml(row[this.keyField])}" aria-label="${t('common.view')}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
          <circle cx="12" cy="12" r="3"></circle>
        </svg>
      </button>
      <button type="button" class="btn btn-ghost btn-sm action-edit" data-key="${this.escapeHtml(row[this.keyField])}" aria-label="${t('common.edit')}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
          <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
        </svg>
      </button>
    `;
  }

  renderPagination() {
    const totalPages = this.getTotalPages();
    const currentPage = this.currentPage;

    if (totalPages <= 1) return '';

    let pages = [];
    const maxVisible = 5;
    let start = Math.max(1, currentPage - Math.floor(maxVisible / 2));
    let end = Math.min(totalPages, start + maxVisible - 1);

    if (end - start + 1 < maxVisible) {
      start = Math.max(1, end - maxVisible + 1);
    }

    for (let i = start; i <= end; i++) {
      pages.push(i);
    }

    return `
      <nav class="pagination" aria-label="${t('common.pagination')}">
        <button type="button" class="btn btn-ghost btn-sm" data-page="${currentPage - 1}" ${currentPage === 1 ? 'disabled' : ''} aria-label="${t('common.previous')}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="15 18 9 12 15 6"></polyline>
          </svg>
        </button>
        ${start > 1 ? `
          <button type="button" class="btn btn-ghost btn-sm" data-page="1" aria-label="${t('common.pageNumber', { number: 1 })}">1</button>
          ${start > 2 ? '<span class="pagination-ellipsis">…</span>' : ''}
        ` : ''}
        ${pages.map(page => `
          <button type="button" class="btn btn-sm ${page === currentPage ? 'btn-primary' : 'btn-ghost'}" data-page="${page}" ${page === currentPage ? 'aria-current="page"' : ''}>${page}</button>
        `).join('')}
        ${end < totalPages ? `
          ${end < totalPages - 1 ? '<span class="pagination-ellipsis">…</span>' : ''}
          <button type="button" class="btn btn-ghost btn-sm" data-page="${totalPages}" aria-label="Page ${totalPages}">${totalPages}</button>
        ` : ''}
        <button type="button" class="btn btn-ghost btn-sm" data-page="${currentPage + 1}" ${currentPage === totalPages ? 'disabled' : ''} aria-label="${t('common.next')}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="9 18 15 12 9 6"></polyline>
          </svg>
        </button>
        <span class="pagination-info">${t('common.showing', { start: ((currentPage - 1) * this.pageSize) + 1, end: Math.min(currentPage * this.pageSize, this.data.length), total: this.data.length })}</span>
      </nav>
    `;
  }

  renderLoading() {
    return `
      <div class="table-loading" role="status" aria-live="polite">
        <div class="spinner"></div>
        <p>${t('common.loading')}</p>
      </div>
    `;
  }

  renderEmpty() {
    return `
      <div class="table-empty" role="status">
        <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
          <line x1="9" y1="9" x2="15" y2="15"></line>
          <line x1="15" y1="9" x2="9" y2="15"></line>
        </svg>
        <p>${this.emptyMessage}</p>
      </div>
    `;
  }

  bindEvents() {
    // Sort
    this.container.querySelectorAll('th[data-sort]').forEach(th => {
      th.addEventListener('click', () => {
        const column = this.columns.find(c => c.key === th.dataset.sort);
        if (column && column.sortable) {
          this.handleSort(column);
        }
      });

      th.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          th.click();
        }
      });
    });

    // Row click
    if (this.onRowClick) {
      this.container.querySelectorAll('tbody tr.clickable').forEach(tr => {
        tr.addEventListener('click', (e) => {
          if (e.target.closest('button')) return;
          const key = tr.dataset.key;
          const row = this.data.find(r => String(r[this.keyField]) === key);
          if (row) this.onRowClick(row);
        });

        tr.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            tr.click();
          }
        });
      });
    }

    // Action buttons
    this.container.querySelectorAll('.action-view').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const key = btn.dataset.key;
        const row = this.data.find(r => String(r[this.keyField]) === key);
        if (row && this.onAction && this.onAction.view) this.onAction.view(row);
      });
    });

    this.container.querySelectorAll('.action-edit').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const key = btn.dataset.key;
        const row = this.data.find(r => String(r[this.keyField]) === key);
        if (row && this.onAction && this.onAction.edit) this.onAction.edit(row);
      });
    });

    // Pagination
    this.container.querySelectorAll('.pagination button[data-page]').forEach(btn => {
      btn.addEventListener('click', () => {
        const page = parseInt(btn.dataset.page, 10);
        if (!isNaN(page)) this.handlePageChange(page);
      });
    });
  }

  destroy() {
    window.removeEventListener('hashchange', this.handleHashChange);
    window.removeEventListener('load', this.handleHashChange);
  }
}

// Card view for mobile
export function renderCardView(data, columns, keyField, onAction) {
  if (!data.length) return '<div class="table-empty"><p>' + t('common.noResults') + '</p></div>';

  return `
    <div class="card-view" role="list">
      ${data.map(row => `
        <article class="card-item" role="listitem" data-key="${escapeHtml(String(row[keyField]))}">
          ${columns.map(col => `
            <div class="card-field">
              <span class="card-label">${escapeHtml(col.label)}</span>
              <span class="card-value">${formatCardValue(row[col.key], col)}</span>
            </div>
          `).join('')}
          ${onAction ? `
            <div class="card-actions">
              ${onAction.render ? onAction.render(row) : renderDefaultCardActions(row, keyField, onAction)}
            </div>
          ` : ''}
        </article>
      `).join('')}
    </div>
  `;
}

function formatCardValue(value, column) {
  if (value === null || value === undefined || value === '') return '—';
  if (column.format) return column.format(value);
  if (typeof value === 'boolean') return value ? t('common.yes') : t('common.no');
  if (value instanceof Date) return value.toLocaleDateString(document.documentElement.lang === 'en' ? 'en-US' : 'km-KH');
  return escapeHtml(String(value));
}

function renderDefaultCardActions(row, keyField, onAction) {
  const key = escapeHtml(String(row[keyField]));
  return `
    <button type="button" class="btn btn-ghost btn-sm" data-action="view" data-key="${key}" aria-label="${t('common.view')}">
      ${t('common.view')}
    </button>
    <button type="button" class="btn btn-ghost btn-sm" data-action="edit" data-key="${key}" aria-label="${t('common.edit')}">
      ${t('common.edit')}
    </button>
  `;
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}