/**
 * Toast Notification Component for Sala Smart
 * Non-blocking notifications with auto-dismiss
 */

import { t } from '../lang.js';

export class Toast {
  constructor() {
    this.container = document.getElementById('toastContainer');
    this.toasts = new Map();
    this.idCounter = 0;
  }

  show(message, type = 'info', options = {}) {
    const id = ++this.idCounter;
    const duration = options.duration ?? (type === 'error' ? 8000 : 5000);

    const toast = this.createToast(id, message, type, options);
    this.container.appendChild(toast);
    this.toasts.set(id, toast);

    // Animate in
    requestAnimationFrame(() => {
      toast.classList.add('show');
    });

    // Auto dismiss
    const timer = setTimeout(() => this.dismiss(id), duration);
    toast.dataset.timer = timer;

    // Pause on hover
    toast.addEventListener('mouseenter', () => clearTimeout(timer));
    toast.addEventListener('mouseleave', () => {
      const newTimer = setTimeout(() => this.dismiss(id), 2000);
      toast.dataset.timer = newTimer;
    });

    return id;
  }

  success(message, options) {
    return this.show(message, 'success', options);
  }

  error(message, options) {
    return this.show(message, 'error', options);
  }

  warning(message, options) {
    return this.show(message, 'warning', options);
  }

  info(message, options) {
    return this.show(message, 'info', options);
  }

  createToast(id, message, type, options = {}) {
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.dataset.id = id;
    toast.role = 'alert';
    toast.ariaLive = type === 'error' ? 'assertive' : 'polite';

    const icons = {
      success: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>',
      error: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>',
      warning: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>',
      info: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>',
    };

    toast.innerHTML = `
      <div class="toast-icon" aria-hidden="true">${icons[type] || icons.info}</div>
      <div class="toast-content">
        ${options.title ? `<div class="toast-title">${this.escapeHtml(options.title)}</div>` : ''}
        <div class="toast-message">${this.escapeHtml(message)}</div>
      </div>
      <button type="button" class="toast-close" aria-label="${t('common.close')}">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <line x1="18" y1="6" x2="6" y2="18"></line>
          <line x1="6" y1="6" x2="18" y2="18"></line>
        </svg>
      </button>
    `;

    toast.querySelector('.toast-close').addEventListener('click', () => this.dismiss(id));

    return toast;
  }

  dismiss(id) {
    const toast = this.toasts.get(id);
    if (!toast) return;

    clearTimeout(toast.dataset.timer);
    toast.remove();
    this.toasts.delete(id);
  }

  dismissAll() {
    for (const id of this.toasts.keys()) {
      this.dismiss(id);
    }
  }

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }
}

// Global toast instance
export const toast = new Toast();