/**
 * Modal Component for Sala Smart
 * Accessible modal dialog with focus trapping
 */

import { t } from '../lang.js';

export class Modal {
  constructor() {
    this.overlay = document.getElementById('modalOverlay');
    this.modal = document.getElementById('modal');
    this.title = document.getElementById('modalTitle');
    this.body = document.getElementById('modalBody');
    this.footer = document.getElementById('modalFooter');
    this.closeBtn = document.getElementById('modalClose');
    this.isOpen = false;
    this.previousFocus = null;
    this.onCloseCallback = null;

    this.bindEvents();
  }

  bindEvents() {
    this.closeBtn.addEventListener('click', () => this.close());
    this.overlay.addEventListener('click', (e) => {
      if (e.target === this.overlay) this.close();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.isOpen) this.close();
    });
  }

  open(options = {}) {
    this.previousFocus = document.activeElement;

    this.title.textContent = options.title || '';
    this.body.innerHTML = options.content || '';
    this.footer.innerHTML = options.footer || '';

    this.overlay.hidden = false;
    this.isOpen = true;
    document.body.style.overflow = 'hidden';

    // Focus trap
    this.trapFocus();

    // Focus first focusable element
    setTimeout(() => {
      const focusable = this.modal.querySelector('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
      if (focusable) focusable.focus();
    }, 50);
  }

  close() {
    if (!this.isOpen) return;

    this.overlay.hidden = true;
    this.isOpen = false;
    document.body.style.overflow = '';

    // Restore focus
    if (this.previousFocus) {
      this.previousFocus.focus();
    }

    if (this.onCloseCallback) {
      this.onCloseCallback();
      this.onCloseCallback = null;
    }
  }

  setContent(content) {
    this.body.innerHTML = content;
  }

  setTitle(title) {
    this.title.textContent = title;
  }

  setFooter(footer) {
    this.footer.innerHTML = footer;
  }

  setOnClose(callback) {
    this.onCloseCallback = callback;
  }

  trapFocus() {
    const focusableElements = this.modal.querySelectorAll(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
    );

    const firstElement = focusableElements[0];
    const lastElement = focusableElements[focusableElements.length - 1];

    this.modal.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;

      if (e.shiftKey) {
        if (document.activeElement === firstElement) {
          e.preventDefault();
          lastElement.focus();
        }
      } else {
        if (document.activeElement === lastElement) {
          e.preventDefault();
          firstElement.focus();
        }
      }
    });
  }
}

// Confirmation dialog helper
export function confirmDialog(message, options = {}) {
  return new Promise((resolve) => {
    const modal = window.modalInstance || new Modal();
    window.modalInstance = modal;

    modal.open({
      title: options.title || t('common.confirm'),
      content: `<p>${message}</p>`,
      footer: `
        <button type="button" class="btn btn-secondary" id="confirmCancel">${options.cancelText || t('common.cancel')}</button>
        <button type="button" class="btn ${options.danger ? 'btn-danger' : 'btn-primary'}" id="confirmOk">${options.okText || t('common.confirm')}</button>
      `,
    });

    const cleanup = () => {
      modal.close();
      document.getElementById('confirmCancel').removeEventListener('click', onCancel);
      document.getElementById('confirmOk').removeEventListener('click', onOk);
    };

    const onCancel = () => {
      cleanup();
      resolve(false);
    };

    const onOk = () => {
      cleanup();
      resolve(true);
    };

    document.getElementById('confirmCancel').addEventListener('click', onCancel);
    document.getElementById('confirmOk').addEventListener('click', onOk);

    modal.setOnClose(() => {
      cleanup();
      resolve(false);
    });
  });
}

// Alert dialog helper
export function alertDialog(message, options = {}) {
  return new Promise((resolve) => {
    const modal = window.modalInstance || new Modal();
    window.modalInstance = modal;

    modal.open({
      title: options.title || t('common.info'),
      content: `<p>${message}</p>`,
      footer: `
        <button type="button" class="btn btn-primary" id="alertOk">${options.okText || t('common.ok')}</button>
      `,
    });

    const onOk = () => {
      modal.close();
      document.getElementById('alertOk').removeEventListener('click', onOk);
      resolve(true);
    };

    document.getElementById('alertOk').addEventListener('click', onOk);

    modal.setOnClose(() => {
      document.getElementById('alertOk').removeEventListener('click', onOk);
      resolve(true);
    });
  });
}