import { app, getUserAvatarText, t } from '../app.js';
import { api } from '../api.js';
import { toast } from '../components/toast.js';

const BANKS = ['ABA Bank', 'ACLEDA Bank', 'Wing Bank', 'Sathapana'];
const BANK_PROFILE_ROLES = ['teacher', 'admin', 'owner'];

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[character]));
}

export default class ProfilePage {
  constructor() {
    this.container = null;
    this.avatarUrl = '';
  }

  render(container) {
    this.container = container;
    const user = app.user || {};
    this.avatarUrl = typeof user.avatarUrl === 'string' ? user.avatarUrl : '';
    const role = String(user.role || '');
    const canEditBank = BANK_PROFILE_ROLES.includes(role);
    const bankOptions = BANKS.map(bank => `<option value="${bank}"></option>`).join('');
    const currentBankOption = user.bankName && !BANKS.includes(user.bankName)
      ? `<option value="${escapeHtml(user.bankName)}"></option>`
      : '';

    container.innerHTML = `
      <section class="page profile-page">
        <header class="page-header">
          <div>
            <h1>${t('profile.title')}</h1>
            <p>${t('profile.subtitle')}</p>
          </div>
        </header>

        <section class="card profile-header-card" aria-label="${t('profile.title')}">
          <div class="card-body profile-header-content">
            <div class="profile-avatar-preview" id="profileAvatarPreview" aria-hidden="true">
              ${this.renderAvatar()}
            </div>
            <div class="profile-header-copy">
              <h2 id="profileDisplayName">${escapeHtml(user.name || '')}</h2>
              <p class="profile-email">${t('profile.email')}: ${escapeHtml(user.email || '')}</p>
              <span class="role-badge role-${escapeHtml(role)}">${escapeHtml(t(`users.roles.${role}`) || role)}</span>
              <div class="profile-photo-actions">
                <input class="sr-only" id="profileAvatarInput" type="file" accept="image/*">
                <label class="btn btn-ghost btn-sm" for="profileAvatarInput">${t('profile.uploadPhoto')}</label>
                <button class="btn btn-ghost btn-sm" id="profileRemovePhoto" type="button"
                  ${this.avatarUrl ? '' : 'hidden'}>${t('profile.removePhoto')}</button>
              </div>
            </div>
          </div>
        </section>

        <section class="card profile-info-card">
          <div class="card-header">
            <h2>${t('profile.personalInfo')}</h2>
          </div>
          <div class="card-body">
            <form id="profileForm">
              <div class="profile-form-grid">
                <div class="form-group">
                  <label for="profileName">${t('profile.fullName')}</label>
                  <input id="profileName" name="name" type="text" maxlength="100" required
                    autocomplete="name" value="${escapeHtml(user.name || '')}">
                </div>
                <div class="form-group">
                  <label for="profilePhone">${t('profile.phone')}</label>
                  <input id="profilePhone" name="phone" type="tel" maxlength="20"
                    autocomplete="tel" value="${escapeHtml(user.phone || '')}">
                </div>
                ${canEditBank ? `
                  <div class="form-group">
                    <label for="profileBankName">${t('profile.bankName')}</label>
                    <input id="profileBankName" name="bankName" type="text" maxlength="100"
                      list="profileBankOptions" placeholder="${t('profile.bankPlaceholder')}"
                      value="${escapeHtml(user.bankName || '')}">
                    <datalist id="profileBankOptions">${bankOptions}${currentBankOption}</datalist>
                  </div>
                  <div class="form-group">
                    <label for="profileBankAccountNumber">${t('profile.bankAccountNumber')}</label>
                    <input id="profileBankAccountNumber" name="bankAccountNumber" type="text" maxlength="40"
                      autocomplete="off" value="${escapeHtml(user.bankAccountNumber || '')}">
                  </div>
                ` : ''}
              </div>
              <div class="profile-form-actions">
                <button class="btn btn-primary" type="submit">${t('profile.saveProfile')}</button>
              </div>
            </form>
          </div>
        </section>

        <section class="card profile-password-card">
          <div class="card-header">
            <h2>${t('profile.passwordTitle')}</h2>
          </div>
          <div class="card-body">
            <form id="profilePasswordForm">
              <input type="text" name="username" value="${escapeHtml(user.email || '')}"
                autocomplete="username" hidden>
              <div class="form-group">
                <label for="profileCurrentPassword">${t('profile.currentPassword')}</label>
                <input id="profileCurrentPassword" name="currentPassword" type="password"
                  autocomplete="current-password" required>
              </div>
              <div class="profile-form-grid">
                <div class="form-group">
                  <label for="profileNewPassword">${t('profile.newPassword')}</label>
                  <input id="profileNewPassword" name="newPassword" type="password"
                    autocomplete="new-password" minlength="6" required>
                </div>
                <div class="form-group">
                  <label for="profileConfirmPassword">${t('profile.confirmPassword')}</label>
                  <input id="profileConfirmPassword" name="confirmPassword" type="password"
                    autocomplete="new-password" minlength="6" required>
                </div>
              </div>
              <div class="profile-form-actions">
                <button class="btn btn-primary" type="submit">${t('profile.updatePassword')}</button>
              </div>
            </form>
          </div>
        </section>
      </section>
    `;

    this.bindEvents();
  }

  renderAvatar() {
    return this.avatarUrl
      ? `<img src="${escapeHtml(this.avatarUrl)}" alt="">`
      : escapeHtml(getUserAvatarText(app.user));
  }

  bindEvents() {
    this.container.querySelector('#profileAvatarInput')?.addEventListener('change', event => {
      this.handleAvatarSelection(event);
    });
    this.container.querySelector('#profileRemovePhoto')?.addEventListener('click', () => {
      this.avatarUrl = '';
      this.updateAvatarPreview();
    });
    this.container.querySelector('#profileForm')?.addEventListener('submit', event => {
      this.saveProfile(event);
    });
    this.container.querySelector('#profilePasswordForm')?.addEventListener('submit', event => {
      this.updatePassword(event);
    });
  }

  async handleAvatarSelection(event) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;

    const saveButton = this.container?.querySelector('#profileForm button[type="submit"]');
    input.disabled = true;
    if (saveButton) saveButton.disabled = true;
    try {
      this.avatarUrl = await this.resizeImage(file);
      this.updateAvatarPreview();
    } catch (error) {
      console.error('Unable to process profile image:', error);
      toast.error(t('profile.imageInvalid'));
    } finally {
      input.value = '';
      input.disabled = false;
      if (saveButton) saveButton.disabled = false;
    }
  }

  resizeImage(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      const image = new Image();
      image.onload = () => {
        try {
          const side = Math.min(image.naturalWidth, image.naturalHeight);
          if (!side) throw new Error('Image has no dimensions');

          const canvas = document.createElement('canvas');
          canvas.width = 200;
          canvas.height = 200;
          const context = canvas.getContext('2d');
          if (!context) throw new Error('Canvas is unavailable');

          const sourceX = (image.naturalWidth - side) / 2;
          const sourceY = (image.naturalHeight - side) / 2;
          context.drawImage(image, sourceX, sourceY, side, side, 0, 0, 200, 200);
          const resized = canvas.toDataURL('image/jpeg', 0.82);
          if (!resized.startsWith('data:image/jpeg;base64,')) {
            throw new Error('Unable to encode image');
          }
          resolve(resized);
        } catch (error) {
          reject(error);
        }
      };
      image.onerror = () => {
        reject(new Error('Selected file is not a supported image'));
      };
      reader.onload = () => {
        if (typeof reader.result !== 'string') {
          reject(new Error('Unable to read selected image'));
          return;
        }
        image.src = reader.result;
      };
      reader.onerror = () => reject(reader.error || new Error('Unable to read selected image'));
      reader.onabort = () => reject(new Error('Image reading was cancelled'));
      reader.readAsDataURL(file);
    });
  }

  updateAvatarPreview() {
    const preview = this.container?.querySelector('#profileAvatarPreview');
    const removeButton = this.container?.querySelector('#profileRemovePhoto');
    if (preview) preview.innerHTML = this.renderAvatar();
    if (removeButton) removeButton.hidden = !this.avatarUrl;
  }

  async saveProfile(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const submitButton = form.querySelector('button[type="submit"]');
    const profile = {
      name: this.container.querySelector('#profileName').value.trim(),
      phone: this.container.querySelector('#profilePhone').value.trim(),
      avatarUrl: this.avatarUrl,
    };
    if (this.container.querySelector('#profileBankName')) {
      profile.bankName = this.container.querySelector('#profileBankName').value.trim();
      profile.bankAccountNumber = this.container.querySelector('#profileBankAccountNumber').value.trim();
    }

    submitButton.disabled = true;
    try {
      const result = await api.updateProfile(profile);
      if (!result?.user) throw new Error('Profile response did not include the updated user');
      app.user = { ...app.user, ...result.user };
      app.updateUIForUser();
      const displayName = this.container.querySelector('#profileDisplayName');
      if (displayName) displayName.textContent = app.user.name;
      toast.success(t('profile.saveSuccess'));
    } catch (error) {
      console.error('Failed to save profile:', error);
      toast.error(error.data?.error || t('profile.saveFailed'));
    } finally {
      submitButton.disabled = false;
    }
  }

  async updatePassword(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const currentPassword = form.elements.currentPassword.value;
    const newPassword = form.elements.newPassword.value;
    const confirmPassword = form.elements.confirmPassword.value;
    if (newPassword.length < 6) {
      toast.error(t('profile.passwordTooShort'));
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error(t('profile.passwordMismatch'));
      return;
    }

    const submitButton = form.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    try {
      await api.updatePassword({ currentPassword, newPassword });
      form.reset();
      toast.success(t('profile.passwordSuccess'));
    } catch (error) {
      console.error('Failed to update password:', error);
      toast.error(error.data?.error || t('profile.passwordFailed'));
    } finally {
      submitButton.disabled = false;
    }
  }
}
