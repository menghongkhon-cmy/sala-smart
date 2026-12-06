/**
 * Login Page Logic for Sala Smart
 */

import { api } from './api.js';

document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('loginForm');
  const emailInput = document.getElementById('emailInput');
  const passwordInput = document.getElementById('passwordInput');
  const loginBtn = document.getElementById('submitSignInBtn');
  const errorBanner = document.getElementById('formErrorBanner');
  const errorText = document.getElementById('formErrorText');
  const passwordToggle = document.getElementById('togglePasswordBtn');
  const eyeOpenIcon = document.getElementById('eyeOpenIcon');
  const eyeOffIcon = document.getElementById('eyeOffIcon');
  const emailWrap = document.getElementById('emailWrap');
  const passwordWrap = document.getElementById('passwordWrap');
  const emailHelper = document.getElementById('emailHelper');
  const passwordHelper = document.getElementById('passwordHelper');
  const emailValidIcon = document.getElementById('emailValidIcon');
  const submitText = document.getElementById('submitBtnText');
  const submitSpinner = document.getElementById('submitSpinner');
  const submitArrow = document.getElementById('submitArrowIcon');
  const loginCard = document.getElementById('loginCard');
  let isSubmitting = false;

  passwordToggle?.addEventListener('click', () => {
    const showPassword = passwordInput.type === 'password';
    passwordInput.type = showPassword ? 'text' : 'password';
    passwordToggle.setAttribute('aria-label', showPassword ? 'Hide password' : 'Show password');
    passwordToggle.setAttribute('aria-pressed', String(showPassword));
    eyeOpenIcon.hidden = showPassword;
    eyeOffIcon.hidden = !showPassword;
  });

  const params = new URLSearchParams(window.location.search);
  if (params.get('email')) {
    emailInput.value = params.get('email');
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  function validateEmail() {
    const valid = emailRegex.test(emailInput.value.trim());
    emailValidIcon.hidden = !valid;
    emailWrap.classList.toggle('has-error', !valid && emailInput.value.length > 0);
    emailHelper.hidden = valid || emailInput.value.length === 0;
    return valid;
  }

  function validatePassword() {
    const valid = passwordInput.value.length >= 6;
    passwordWrap.classList.toggle('has-error', !valid && passwordInput.value.length > 0);
    passwordHelper.hidden = valid || passwordInput.value.length === 0;
    return valid;
  }

  emailInput.addEventListener('input', () => {
    validateEmail();
    errorBanner.hidden = true;
  });

  passwordInput.addEventListener('input', () => {
    validatePassword();
    errorBanner.hidden = true;
  });

  document.getElementById('forgotPasswordBtn')?.addEventListener('click', () => {
    showError('Password reset is managed by your school administrator.');
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (isSubmitting) return;

    const email = emailInput.value.trim();
    const password = passwordInput.value;
    const emailValid = validateEmail();
    const passwordValid = validatePassword();

    if (!emailValid || !passwordValid) {
      showError('Please enter a valid email address and a password of at least 6 characters.');
      shakeCard();
      (emailValid ? passwordInput : emailInput).focus();
      return;
    }

    isSubmitting = true;
    setLoading(true);

    try {
      await api.login(email, password);
      window.location.href = '/app.html';
    } catch (error) {
      if (error.status === 429) {
        showError(error.data?.message || 'Too many login attempts. Please wait a moment and try again.');
      } else {
        showError(error.data?.error === 'Account is deactivated'
          ? 'This account is deactivated.'
          : 'Invalid email or password.');
      }
      shakeCard();
    } finally {
      isSubmitting = false;
      setLoading(false);
    }
  });

  function setLoading(loading) {
    loginBtn.disabled = loading;
    emailInput.disabled = loading;
    passwordInput.disabled = loading;
    submitText.hidden = loading;
    submitSpinner.hidden = !loading;
    submitArrow.hidden = loading;
  }

  function showError(message) {
    errorText.textContent = message;
    errorBanner.hidden = false;
  }

  function shakeCard() {
    loginCard.classList.remove('shake');
    void loginCard.offsetWidth;
    loginCard.classList.add('shake');
  }

  emailInput.focus();
});
