/**
 * Login Page Logic for Sala Smart
 */

import { api } from './api.js';
import { getLanguage, setLanguage, t } from './lang.js';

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

  const loginCopy = {
    km: {
      heroAria: 'ព័ត៌មានអំពី Sala Smart',
      heroEyebrow: 'សាលារបស់អ្នក នៅក្នុងប្រព័ន្ធតែមួយ',
      heroWelcome: 'សូមស្វាគមន៍មកកាន់',
      heroAccent: 'ការសិក្សាឆ្លាតវៃ',
      heroDescription: 'ភ្ជាប់សិស្ស គ្រូបង្រៀន និងប្រតិបត្តិការសាលា នៅក្នុងប្រព័ន្ធសុវត្ថិភាពតែមួយ។',
      featureProgress: 'វឌ្ឍនភាពសិស្ស',
      featureOperations: 'ប្រតិបត្តិការសាលា',
      featureFamily: 'ទំនាក់ទំនងគ្រួសារ',
      heroFooter: 'ទំនុកចិត្តពីសាលារៀនដែលកំពុងរីកចម្រើន',
      welcomeBadge: 'សូមស្វាគមន៍មកវិញ',
      subtitle: 'ចូលប្រើប្រព័ន្ធគ្រប់គ្រងសាលាឆ្លាតវៃរបស់អ្នក',
      emailPlaceholder: 'បញ្ចូលអ៊ីមែលរបស់អ្នក',
      passwordPlaceholder: 'បញ្ចូលពាក្យសម្ងាត់',
      emailHelper: 'សូមបញ្ចូលអាសយដ្ឋានអ៊ីមែលត្រឹមត្រូវ។',
      passwordHelper: 'ពាក្យសម្ងាត់ត្រូវមានយ៉ាងតិច ៦ តួអក្សរ។',
      submit: 'ចូលប្រើប្រព័ន្ធ',
      adminHelp: 'មិនទាន់មានគណនីមែនទេ? ទាក់ទងអ្នកគ្រប់គ្រងរបស់អ្នក',
      emailPasswordRequired: 'សូមបញ្ចូលអ៊ីមែលត្រឹមត្រូវ និងពាក្យសម្ងាត់យ៉ាងតិច ៦ តួអក្សរ។',
      tooManyAttempts: 'ការព្យាយាមចូលច្រើនពេក។ សូមរង់ចាំបន្តិច រួចព្យាយាមម្ដងទៀត។',
      forgotPasswordHelp: 'សូមទាក់ទងអ្នកគ្រប់គ្រងសាលា ដើម្បីកំណត់ពាក្យសម្ងាត់ឡើងវិញ។',
    },
    en: {
      heroAria: 'About Sala Smart',
      heroEyebrow: 'YOUR SCHOOL, CONNECTED',
      heroWelcome: 'Welcome back to',
      heroAccent: 'smarter learning.',
      heroDescription: 'Bring students, teachers and school operations together in one secure workspace.',
      featureProgress: 'Student progress',
      featureOperations: 'School operations',
      featureFamily: 'Family connection',
      heroFooter: 'Trusted by growing schools',
      welcomeBadge: 'WELCOME BACK',
      subtitle: 'Access your smart school management workspace',
      emailPlaceholder: 'name@school.edu',
      passwordPlaceholder: 'Enter your password',
      emailHelper: 'Please enter a valid email address.',
      passwordHelper: 'Password must be at least 6 characters.',
      submit: 'Sign in to workspace',
      adminHelp: "Don't have an account? Contact your administrator",
      emailPasswordRequired: 'Please enter a valid email address and a password of at least 6 characters.',
      tooManyAttempts: 'Too many login attempts. Please wait a moment and try again.',
      forgotPasswordHelp: 'Password reset is managed by your school administrator.',
    },
  };

  function updateLanguage() {
    const language = getLanguage();
    const copy = loginCopy[language];
    document.documentElement.lang = language;
    document.title = t('auth.loginTitle');

    document.querySelector('.login-hero')?.setAttribute('aria-label', copy.heroAria);
    document.getElementById('heroEyebrow').textContent = copy.heroEyebrow;
    document.getElementById('heroWelcome').textContent = copy.heroWelcome;
    document.getElementById('heroAccent').textContent = copy.heroAccent;
    document.getElementById('heroDescription').textContent = copy.heroDescription;
    document.getElementById('featureProgress').textContent = copy.featureProgress;
    document.getElementById('featureOperations').textContent = copy.featureOperations;
    document.getElementById('featureFamily').textContent = copy.featureFamily;
    document.getElementById('heroFeatures').setAttribute('aria-label', copy.heroAria);
    document.getElementById('heroFooter').textContent = copy.heroFooter;
    document.getElementById('welcomeBadge').textContent = copy.welcomeBadge;
    document.getElementById('loginHeading').textContent = t('auth.login');
    document.getElementById('loginSubtitle').textContent = copy.subtitle;
    document.getElementById('emailLabel').textContent = t('auth.email');
    document.getElementById('passwordLabel').textContent = t('auth.password');
    document.getElementById('emailInput').placeholder = copy.emailPlaceholder;
    document.getElementById('passwordInput').placeholder = copy.passwordPlaceholder;
    document.getElementById('emailHelper').textContent = copy.emailHelper;
    document.getElementById('passwordHelper').textContent = copy.passwordHelper;
    document.getElementById('rememberLabel').textContent = t('auth.rememberMe');
    document.getElementById('forgotPasswordBtn').textContent = t('auth.forgotPassword');
    document.getElementById('submitBtnText').textContent = copy.submit;
    document.getElementById('adminHelp').textContent = copy.adminHelp;
    passwordToggle.setAttribute('aria-label', t(passwordInput.type === 'password' ? 'auth.showPassword' : 'auth.hidePassword'));
    passwordToggle.title = t(passwordInput.type === 'password' ? 'auth.showPassword' : 'auth.hidePassword');

    document.querySelectorAll('[data-login-language]').forEach(button => {
      const active = button.dataset.loginLanguage === language;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
  }

  document.querySelectorAll('[data-login-language]').forEach(button => {
    button.addEventListener('click', () => setLanguage(button.dataset.loginLanguage));
  });
  window.addEventListener('sala-language-change', updateLanguage);
  updateLanguage();

  passwordToggle?.addEventListener('click', () => {
    const showPassword = passwordInput.type === 'password';
    passwordInput.type = showPassword ? 'text' : 'password';
    passwordToggle.setAttribute('aria-label', t(showPassword ? 'auth.hidePassword' : 'auth.showPassword'));
    passwordToggle.title = t(showPassword ? 'auth.hidePassword' : 'auth.showPassword');
    passwordToggle.setAttribute('aria-pressed', String(showPassword));
    eyeOpenIcon.toggleAttribute('hidden', showPassword);
    eyeOffIcon.toggleAttribute('hidden', !showPassword);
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
    showError(loginCopy[getLanguage()].forgotPasswordHelp);
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (isSubmitting) return;

    const email = emailInput.value.trim();
    const password = passwordInput.value;
    const emailValid = validateEmail();
    const passwordValid = validatePassword();

    if (!emailValid || !passwordValid) {
      showError(loginCopy[getLanguage()].emailPasswordRequired);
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
        showError(error.data?.message || loginCopy[getLanguage()].tooManyAttempts);
      } else {
        showError(error.data?.error === 'Account is deactivated'
          ? t('auth.accountLocked')
          : t('auth.invalidCredentials'));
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
});
