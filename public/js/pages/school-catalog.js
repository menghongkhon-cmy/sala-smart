import { t } from '../app.js';
import { api } from '../api.js';
import { toast } from '../components/toast.js';
import { Modal, confirmDialog } from '../components/modal.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export default class SchoolCatalogPage {
  constructor() {
    this.container = null;
    this.modal = null;
    this.abortController = null;
    this.items = [];
  }

  async render(container) {
    this.container = container;
    this.modal = new Modal();
    this.abortController = new AbortController();
    this.container.innerHTML = `<section class="page"><p>${t('common.loading')}</p></section>`;
    this.bindEvents();
    await this.loadData();
  }

  bindEvents() {
    this.container.addEventListener('click', event => {
      if (event.target.closest('[data-catalog-refresh]')) {
        this.loadData();
        return;
      }
      if (event.target.closest('[data-catalog-add]')) {
        this.openItemForm();
        return;
      }
      const editButton = event.target.closest('[data-catalog-edit]');
      if (editButton) {
        const item = this.items.find(entry => String(entry._id) === editButton.dataset.catalogEdit);
        if (item) this.openItemForm(item);
        return;
      }
      const deactivateButton = event.target.closest('[data-catalog-deactivate]');
      if (deactivateButton) {
        const item = this.items.find(entry => String(entry._id) === deactivateButton.dataset.catalogDeactivate);
        if (item) this.setItemActive(item, false);
        return;
      }
      const reactivateButton = event.target.closest('[data-catalog-reactivate]');
      if (reactivateButton) {
        const item = this.items.find(entry => String(entry._id) === reactivateButton.dataset.catalogReactivate);
        if (item) this.setItemActive(item, true);
      }
    }, { signal: this.abortController.signal });
  }

  async loadData() {
    try {
      this.items = await api.getSchoolCatalog();
      this.renderPage();
    } catch (error) {
      console.error('Failed to load school catalog:', error);
      toast.error(error.data?.error || t('storeCharges.loadFailed'));
      this.container.innerHTML = `
        <section class="page">
          <p class="text-muted">${escapeHtml(t('storeCharges.loadFailed'))}</p>
          <button type="button" class="btn btn-secondary" data-catalog-refresh>${t('storeCharges.retry')}</button>
        </section>`;
    }
  }

  renderPage() {
    this.container.innerHTML = `
      <section class="page school-catalog-page">
        <header class="page-header">
          <div>
            <h1>${t('storeCharges.catalogTitle')}</h1>
            <p class="text-muted">${t('storeCharges.catalogDescription')}</p>
          </div>
          <div class="page-header-actions">
            <button type="button" class="btn btn-secondary" data-catalog-refresh>${t('storeCharges.refresh')}</button>
            <button type="button" class="btn btn-primary" data-catalog-add>${t('storeCharges.addItem')}</button>
          </div>
        </header>
        <section class="card">
          <div class="table-wrapper table-responsive">
            <table class="table">
              <thead><tr>
                <th>${t('storeCharges.item')}</th>
                <th>${t('storeCharges.category')}</th>
                <th>${t('storeCharges.unitPrice')}</th>
                <th>${t('storeCharges.description')}</th>
                <th>${t('storeCharges.status')}</th>
                <th>${t('common.actions')}</th>
              </tr></thead>
              <tbody>
                ${this.items.length ? this.items.map(item => this.renderItemRow(item)).join('') : `
                  <tr><td colspan="6" class="text-center text-muted">${t('storeCharges.noItems')}</td></tr>
                `}
              </tbody>
            </table>
          </div>
        </section>
      </section>
    `;
  }

  renderItemRow(item) {
    return `
      <tr>
        <td><strong>${escapeHtml(item.nameKm)}</strong><br><span class="text-muted">${escapeHtml(item.nameEn)}</span></td>
        <td>${t(`storeCharges.${item.category}`)}</td>
        <td>${Number(item.unitPriceUsd).toFixed(2)} USD</td>
        <td>${escapeHtml(item.description || '—')}</td>
        <td><span class="badge ${item.isActive ? 'badge-success' : 'badge-secondary'}">
          ${item.isActive ? t('storeCharges.active') : t('storeCharges.inactive')}
        </span></td>
        <td>
          <div class="school-catalog-actions">
            <button type="button" class="btn btn-secondary btn-sm" data-catalog-edit="${escapeHtml(item._id)}">${t('common.edit')}</button>
            ${item.isActive
              ? `<button type="button" class="btn btn-ghost btn-sm" data-catalog-deactivate="${escapeHtml(item._id)}">${t('storeCharges.deactivate')}</button>`
              : `<button type="button" class="btn btn-primary btn-sm" data-catalog-reactivate="${escapeHtml(item._id)}">${t('storeCharges.reactivate')}</button>`}
          </div>
        </td>
      </tr>
    `;
  }

  openItemForm(item = null) {
    const editing = Boolean(item);
    this.modal.open({
      title: editing ? t('storeCharges.editItem') : t('storeCharges.addItem'),
      content: `
        <form id="schoolCatalogForm" novalidate>
          <div class="form-group">
            <label for="catalogNameKm">${t('storeCharges.nameKm')}</label>
            <input id="catalogNameKm" name="nameKm" required maxlength="120" value="${escapeHtml(item?.nameKm || '')}">
          </div>
          <div class="form-group">
            <label for="catalogNameEn">${t('storeCharges.nameEn')}</label>
            <input id="catalogNameEn" name="nameEn" required maxlength="120" value="${escapeHtml(item?.nameEn || '')}">
          </div>
          <div class="form-group">
            <label for="catalogCategory">${t('storeCharges.category')}</label>
            <select id="catalogCategory" name="category" required>
              ${['uniform', 'material', 'exam'].map(category => `
                <option value="${category}" ${item?.category === category ? 'selected' : ''}>${t(`storeCharges.${category}`)}</option>
              `).join('')}
            </select>
          </div>
          <div class="form-group">
            <label for="catalogUnitPrice">${t('storeCharges.unitPrice')}</label>
            <input id="catalogUnitPrice" name="unitPriceUsd" type="number" min="0.01" step="0.01" required
              value="${item ? Number(item.unitPriceUsd).toFixed(2) : ''}">
          </div>
          <div class="form-group">
            <label for="catalogDescription">${t('storeCharges.description')}</label>
            <textarea id="catalogDescription" name="description" maxlength="500">${escapeHtml(item?.description || '')}</textarea>
          </div>
          ${editing ? `
            <label class="checkbox-label">
              <input type="checkbox" name="isActive" ${item.isActive ? 'checked' : ''}>
              <span>${t('storeCharges.active')}</span>
            </label>
          ` : ''}
          <div id="catalogFormError" class="error-message"></div>
        </form>
      `,
      footer: `
        <button type="button" class="btn btn-secondary" id="catalogCancel">${t('common.cancel')}</button>
        <button type="button" class="btn btn-primary" id="catalogSave">${t('common.save')}</button>
      `,
    });
    document.getElementById('catalogCancel').addEventListener('click', () => this.modal.close());
    document.getElementById('catalogSave').addEventListener('click', () => this.saveItem(item));
  }

  async saveItem(item) {
    const form = document.getElementById('schoolCatalogForm');
    const errorElement = document.getElementById('catalogFormError');
    const formData = new FormData(form);
    const unitPriceUsd = Number(formData.get('unitPriceUsd'));
    if (!Number.isFinite(unitPriceUsd) || unitPriceUsd <= 0
      || Math.abs(unitPriceUsd * 100 - Math.round(unitPriceUsd * 100)) > 1e-7) {
      errorElement.textContent = t('storeCharges.invalidPrice');
      return;
    }
    const data = {
      nameKm: String(formData.get('nameKm') || '').trim(),
      nameEn: String(formData.get('nameEn') || '').trim(),
      category: String(formData.get('category') || ''),
      unitPriceUsd,
      description: String(formData.get('description') || '').trim(),
    };
    if (item) data.isActive = formData.get('isActive') === 'on';
    try {
      if (item) await api.updateSchoolCatalogItem(item._id, data);
      else await api.createSchoolCatalogItem(data);
      this.modal.close();
      toast.success(t('storeCharges.saveSuccess'));
      await this.loadData();
    } catch (error) {
      console.error('Failed to save catalog item:', error);
      errorElement.textContent = error.data?.error || t('messages.error');
    }
  }

  async setItemActive(item, isActive) {
    if (!isActive) {
      const confirmed = await confirmDialog(
        t('storeCharges.deactivatePrompt'),
        { title: t('storeCharges.deactivate'), danger: true }
      );
      if (!confirmed) return;
    }
    try {
      if (isActive) await api.updateSchoolCatalogItem(item._id, { isActive: true });
      else await api.deactivateSchoolCatalogItem(item._id);
      toast.success(isActive ? t('storeCharges.saveSuccess') : t('storeCharges.deactivateSuccess'));
      await this.loadData();
    } catch (error) {
      console.error('Failed to update catalog item status:', error);
      toast.error(error.data?.error || t('messages.error'));
    }
  }

  destroy() {
    this.abortController?.abort();
    this.modal?.close();
  }
}
