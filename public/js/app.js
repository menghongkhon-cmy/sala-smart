/**
 * Main Application Entry Point for Sala Smart
 * Initializes app, handles auth, routing, and global state
 */

import { router } from './router.js';
import { api } from './api.js';
import { Modal, confirmDialog, alertDialog } from './components/modal.js';
import { toast } from './components/toast.js';
import { t, setLanguage, applyStaticTranslations } from './lang.js';
export { t };

const SCHOOL_LOGO_SRC = '/images/sala-smart-logo.jpg';

export function getUserAvatarText(user) {
  const name = typeof user?.name === 'string' ? user.name : '';
  const firstLetter = Array.from(name).find(character => /\p{L}/u.test(character));
  return (firstLetter || user?.role?.[0] || '?').toLocaleUpperCase();
}

function updateAvatarElement(element, user, avatarText) {
  const avatarUrl = typeof user?.avatarUrl === 'string' ? user.avatarUrl.trim() : '';
  element.replaceChildren();
  if (!avatarUrl) {
    element.textContent = avatarText;
    return;
  }

  const image = document.createElement('img');
  image.src = avatarUrl;
  image.alt = '';
  image.referrerPolicy = 'no-referrer';
  image.addEventListener('error', () => {
    if (image.isConnected) element.textContent = avatarText;
  }, { once: true });
  element.appendChild(image);
}

// Global app state
export const app = {
  user: null,
  permissions: {},
  modal: null,
  currentPage: null,
  pageInstances: {},
  messageBadgeRequestId: 0,

  // Initialize app
  async init() {
    const sidebarLogo = document.querySelector('.sidebar-logo img');
    if (sidebarLogo && sidebarLogo.getAttribute('src') !== SCHOOL_LOGO_SRC) {
      sidebarLogo.src = SCHOOL_LOGO_SRC;
    }

    applyStaticTranslations();
    this.modal = new Modal();
    window.modalInstance = this.modal;

    // Setup navigation
    this.setupNavigation();

    // Setup global event listeners
    this.setupGlobalListeners();
    window.addEventListener('sala-language-change', async () => {
      applyStaticTranslations();
      this.updateUIForUser();
      const currentPath = router.getCurrentPath().split('?')[0].replace(/^\/+/, '').split('/')[0];
      if (this.user && currentPath && currentPath !== 'login') {
        this.updatePageTitle(currentPath === 'parent' ? 'parent-portal' : currentPath);
        await router.handleHashChange();
      } else {
        this.updatePageTitle(currentPath || 'dashboard');
      }
    });

    // Start the router before auth so route changes are caught during initialization
    await router.init();

    // Check auth on load
    await this.checkAuth();

    console.log('Sala Smart initialized');
  },

  // Check if user is authenticated
  async checkAuth() {
    try {
      const data = await api.me();
      this.user = data.user;
      this.setPermissions(data.user.role);
      this.updateUIForUser();
      this.showApp();
    } catch (error) {
      this.user = null;
      this.showLogin();
    }
  },

  // Set permissions based on role
  setPermissions(role) {
    const permissions = {
      owner: {
        dashboard: true,
        classes: { view: true, create: true, edit: true, delete: true },
        students: { view: true, create: true, edit: true, delete: true },
        fees: { view: true, generate: true, payment: true, void: true },
        extraClasses: { view: true, manage: true },
        tuitionIncome: { view: true },
        schoolCatalog: { view: true },
        attendance: { view: true, create: true, edit: true, allClasses: true },
        expenses: { view: true, create: true, edit: true, delete: true },
        users: { view: true, create: true, edit: true, delete: true },
        salary: { view: true },
        messages: { view: true },
      },
      admin: {
        dashboard: false,
        classes: { view: true, create: true, edit: true, delete: false },
        students: { view: true, create: true, edit: true, delete: false },
        fees: { view: true, generate: true, payment: true, void: false },
        extraClasses: { view: true, manage: true },
        tuitionIncome: { view: true },
        schoolCatalog: { view: true },
        attendance: { view: false, create: false, edit: false, allClasses: false },
        expenses: { view: true, create: true, edit: true, delete: false },
        users: { view: true, create: true, edit: false, delete: false },
        salary: { view: true },
        messages: { view: true },
      },
      accountant: {
        dashboard: false,
        classes: { view: true, create: true, edit: true, delete: false },
        students: { view: false, create: false, edit: false, delete: false },
        fees: { view: false, generate: false, payment: false, void: false },
        extraClasses: { view: true, manage: true },
        attendance: { view: false, create: false, edit: false, allClasses: false },
        expenses: { view: false, create: false, edit: false, delete: false },
        users: { view: false, create: false, edit: false, delete: false },
        salary: { view: true },
        tuitionIncome: { view: true },
        messages: { view: false },
      },
      teacher: {
        dashboard: true,
        classes: { view: true, create: false, edit: false, delete: false, ownOnly: true },
        students: { view: true, create: false, edit: false, delete: false, ownClassOnly: true },
        fees: { view: false, generate: false, payment: false, void: false },
        extraClasses: { view: true, manage: false },
        teacherCharges: { view: true },
        attendance: { view: true, create: true, edit: true, allClasses: false, ownClassOnly: true },
        expenses: { view: false, create: false, edit: false, delete: false },
        users: { view: false, create: false, edit: false, delete: false },
        salary: { view: true },
        score: { view: true },
        messages: { view: true },
      },
      parent: {
        dashboard: true,
        classes: { view: false, create: false, edit: false, delete: false },
        students: { view: false, create: false, edit: false, delete: false },
        fees: { view: false, generate: false, payment: false, void: false },
        attendance: { view: false, create: false, edit: false, allClasses: false },
        expenses: { view: false, create: false, edit: false, delete: false },
        users: { view: false, create: false, edit: false, delete: false },
        parentPortal: { view: true },
        salary: { view: false },
        messages: { view: true },
      },
    };

    this.permissions = permissions[role] || permissions.teacher;
  },

  // Check if user has permission
  can(permission, action = 'view') {
    const perm = this.permissions[permission];
    if (!perm) return false;
    if (typeof perm === 'boolean') return perm;
    if (typeof perm === 'object') return perm[action] === true;
    return false;
  },

  canAccessAttendance() {
    return ['owner', 'teacher'].includes(this.user?.role);
  },

  // Check if teacher can access specific class
  canAccessClass(classId) {
    if (!this.user) return false;
    if (this.user.role === 'owner' || this.user.role === 'admin' || this.user.role === 'accountant') return true;
    if (this.user.role === 'teacher') {
      return this.user.teacherClassId === classId;
    }
    return false;
  },

  // Update UI based on user
  updateUIForUser() {
    if (!this.user) return;

    // Update user info in sidebar and top bar
    const avatarText = getUserAvatarText(this.user);

    document.querySelectorAll('#userAvatar, #topUserAvatar, #dropdownUserAvatar').forEach(el => {
      updateAvatarElement(el, this.user, avatarText);
    });

    document.querySelectorAll('#userName, #topUserName, #dropdownUserName').forEach(el => {
      el.textContent = this.user.name;
    });

    document.querySelectorAll('#userRole, #dropdownUserRole').forEach(el => {
      el.textContent = t(`users.roles.${this.user.role}`);
    });
    const roleBadge = document.getElementById('topRoleBadge');
    if (roleBadge) roleBadge.textContent = t(`users.roles.${this.user.role}`);
    document.querySelectorAll('[data-salary-nav-label]').forEach(element => {
      element.textContent = t(this.user.role === 'teacher' ? 'nav.mySalary' : 'nav.teacherPayroll');
    });

    // Hide/show nav items based on permissions
    this.updateNavVisibility();
  },

  // Update navigation visibility
  updateNavVisibility() {
    const navItems = {
      dashboard: this.can('dashboard'),
      classes: this.can('classes', 'view'),
      students: this.can('students', 'view'),
      fees: this.can('fees', 'view'),
      'extra-classes': this.can('extraClasses', 'view'),
      'tuition-income': this.can('tuitionIncome', 'view'),
      'school-catalog': this.can('schoolCatalog', 'view'),
      'teacher-charges': this.can('teacherCharges', 'view'),
      attendance: this.canAccessAttendance() && this.can('attendance', 'view'),
      score: this.can('score', 'view'),
      expenses: this.can('expenses', 'view'),
      users: this.can('users', 'view'),
      'parent-portal': this.can('parentPortal', 'view'),
      salary: this.can('salary', 'view'),
      messages: this.can('messages', 'view'),
    };

    Object.entries(navItems).forEach(([page, visible]) => {
      const links = document.querySelectorAll(`[data-page="${page}"]`);
      links.forEach(link => {
        if (link.tagName === 'A' || link.tagName === 'BUTTON') {
          link.style.display = visible ? '' : 'none';
        }
        const li = link.closest('li');
        if (li) li.style.display = visible ? '' : 'none';
      });
    });
    this.updateMessagesUnreadBadge();
  },

  async updateMessagesUnreadBadge() {
    const badges = document.querySelectorAll('[data-messages-unread]');
    const requestId = ++this.messageBadgeRequestId;
    if (!this.can('messages', 'view')) {
      badges.forEach(badge => {
        badge.hidden = true;
        badge.textContent = '';
      });
      return;
    }

    const userId = this.user?._id;
    try {
      const { unreadCount = 0 } = await api.getUnreadMessageCount();
      if (
        requestId !== this.messageBadgeRequestId
        || !this.user
        || String(this.user._id) !== String(userId)
      ) return;
      const count = Math.max(0, Number(unreadCount) || 0);
      badges.forEach(badge => {
        badge.textContent = count > 99 ? '99+' : String(count);
        badge.hidden = count === 0;
        badge.setAttribute('aria-label', `${count} unread messages`);
      });
    } catch (error) {
      console.error('Failed to load unread message count:', error);
    }
  },

  // Show login page
  showLogin() {
    document.body.classList.remove('app-page');
    document.body.classList.add('login-page');
    window.location.hash = '';
  },

  // Show main app
  showApp() {
    document.body.classList.remove('login-page');
    document.body.classList.add('app-page');

    // Navigate to dashboard if no hash, otherwise render current hash route
    if (!window.location.hash || window.location.hash === '#/' || window.location.hash === '#') {
      router.navigate(this.getDefaultPage());
    } else {
      router.handleHashChange();
    }
  },

  getDefaultPage() {
    const defaultPages = {
      owner: '/dashboard',
      admin: '/students',
      accountant: '/classes',
      teacher: '/dashboard',
      parent: '/dashboard',
    };
    return defaultPages[this.user?.role] || '/dashboard';
  },

  // Setup global event listeners
  setupGlobalListeners() {
    document.querySelectorAll('[data-language-toggle] [data-language-option]').forEach(button => {
      button.addEventListener('click', () => setLanguage(button.dataset.languageOption));
    });

    // Logout buttons
    document.querySelectorAll('#logoutBtn, #logoutBtn2').forEach(btn => {
      btn.addEventListener('click', () => this.logout());
    });

    // Sidebar toggle
    const sidebar = document.getElementById('sidebar');
    const sidebarToggles = Array.from(document.querySelectorAll('#sidebarToggle, #mobileSidebarToggle'));
    const sidebarBackdrop = document.getElementById('sidebarBackdrop');
    const setSidebarOpen = (open) => {
      if (!sidebar) return;
      sidebar.classList.toggle('open', open);
      sidebarToggles.forEach(toggle => toggle.setAttribute('aria-expanded', String(open)));
      if (sidebarBackdrop) sidebarBackdrop.hidden = !open;
    };

    if (sidebar) {
      sidebarToggles.forEach(toggle => {
        toggle.addEventListener('click', () => {
          setSidebarOpen(!sidebar.classList.contains('open'));
        });
      });
      sidebarBackdrop?.addEventListener('click', () => setSidebarOpen(false));

      // Close sidebar on link click (mobile)
      document.querySelectorAll('.sidebar .nav-link').forEach(link => {
        link.addEventListener('click', () => {
          if (window.innerWidth <= 1024) setSidebarOpen(false);
        });
      });
    }

    // User menu dropdown
    const userMenuTrigger = document.getElementById('userMenuTrigger');
    const userMenuDropdown = document.getElementById('userMenuDropdown');
    if (userMenuTrigger && userMenuDropdown) {
      userMenuTrigger.addEventListener('click', (e) => {
        e.stopPropagation();
        const expanded = userMenuTrigger.getAttribute('aria-expanded') === 'true';
        userMenuTrigger.setAttribute('aria-expanded', !expanded);
        userMenuDropdown.hidden = expanded;
      });

      document.addEventListener('click', (e) => {
        if (!userMenuTrigger.contains(e.target) && !userMenuDropdown.contains(e.target)) {
          userMenuTrigger.setAttribute('aria-expanded', 'false');
          userMenuDropdown.hidden = true;
        }
      });
    }

    // More menu (mobile)
    const moreBtn = document.getElementById('moreBtn');
    const moreMenu = document.getElementById('moreMenu');
    const closeMoreMenu = document.getElementById('closeMoreMenu');
    const moreMenuBackdrop = document.getElementById('moreMenuBackdrop');

    if (moreBtn && moreMenu) {
      moreBtn.addEventListener('click', () => {
        const expanded = moreBtn.getAttribute('aria-expanded') === 'true';
        moreBtn.setAttribute('aria-expanded', !expanded);
        moreMenu.hidden = expanded;
      });

      closeMoreMenu?.addEventListener('click', () => {
        moreBtn.setAttribute('aria-expanded', 'false');
        moreMenu.hidden = true;
      });

      moreMenuBackdrop?.addEventListener('click', () => {
        moreBtn.setAttribute('aria-expanded', 'false');
        moreMenu.hidden = true;
      });

      moreMenu.querySelectorAll('.more-menu-item').forEach(item => {
        item.addEventListener('click', () => {
          moreBtn.setAttribute('aria-expanded', 'false');
          moreMenu.hidden = true;
        });
      });
    }

  },

  // Update active navigation
  updateActiveNav() {
    const rawPath = window.location.hash.replace(/^#\/?/, '').split('/')[0] || 'dashboard';
    const path = rawPath === 'parent' ? 'parent-portal' : rawPath;

    document.querySelectorAll('[data-page]').forEach(el => {
      const page = el.dataset.page;
      const isActive = page === path;
      el.classList.toggle('active', isActive);
      el.setAttribute('aria-current', isActive ? 'page' : 'false');
    });
  },

  // Setup navigation guards
  setupNavigation() {
    const pages = ['dashboard', 'classes', 'students', 'fees', 'extra-classes', 'tuition-income', 'school-catalog', 'teacher-charges', 'attendance', 'score', 'expenses', 'users', 'parent-portal', 'salary', 'messages', 'profile'];
    pages.forEach((page) => {
      const renderPage = ({ params, query }) => this.renderPage(page, { ...params, query });
      router.addRoute(`/${page}`, renderPage);
      router.addRoute(page, renderPage);
    });
    const renderParentPortal = ({ params, query }) => this.renderPage('parent-portal', { ...params, query });
    router.addRoute('/parent', renderParentPortal);
    router.addRoute('parent', renderParentPortal);

    router.addBeforeEach(async ({ path }) => {
      const requestedPage = path.replace(/^\/+/, '').split('/')[0] || 'dashboard';
      const page = requestedPage === 'parent' ? 'parent-portal' : requestedPage;

      // Check auth
      if (!this.user && page !== 'login') {
        return false;
      }

      // Check permissions
      const pagePermissions = {
        dashboard: 'dashboard',
        classes: 'classes',
        students: 'students',
        fees: 'fees',
        'extra-classes': 'extraClasses',
        'tuition-income': 'tuitionIncome',
        'school-catalog': 'schoolCatalog',
        'teacher-charges': 'teacherCharges',
        attendance: 'attendance',
        score: 'score',
        expenses: 'expenses',
        users: 'users',
        'parent-portal': 'parentPortal',
        salary: 'salary',
        messages: 'messages',
      };

      const permission = pagePermissions[page];
      if (page === 'attendance' && !this.canAccessAttendance()) {
        toast.error(t('auth.unauthorized'));
        return this.can('tuitionIncome', 'view') ? '/tuition-income' : this.getDefaultPage();
      }
      if (permission && !this.can(permission, 'view')) {
        toast.error(t('auth.unauthorized'));
        return this.getDefaultPage();
      }

      // Close mobile menus
      document.getElementById('sidebar')?.classList.remove('open');
      document.querySelectorAll('#sidebarToggle, #mobileSidebarToggle').forEach(toggle => {
        toggle.setAttribute('aria-expanded', 'false');
      });
      const sidebarBackdrop = document.getElementById('sidebarBackdrop');
      if (sidebarBackdrop) sidebarBackdrop.hidden = true;
      const moreMenu = document.getElementById('moreMenu');
      if (moreMenu) moreMenu.hidden = true;
      const userMenuTrigger = document.getElementById('userMenuTrigger');
      userMenuTrigger?.setAttribute('aria-expanded', 'false');
      const userMenuDropdown = document.getElementById('userMenuDropdown');
      if (userMenuDropdown) userMenuDropdown.hidden = true;
    });

    router.addAfterEach(() => {
      this.updateActiveNav();
      this.updateMessagesUnreadBadge();
    });
  },

  // Load page module
  async loadPage(pageName) {
    try {
      const module = await import(`./pages/${pageName}.js`);
      return module.default;
    } catch (error) {
      console.error(`Failed to load page: ${pageName}`, error);
      toast.error(t('messages.error'));
      return null;
    }
  },

  // Render page
  async renderPage(pageName, params = {}) {
    if (pageName === 'attendance' && !this.canAccessAttendance()) {
      router.navigate(this.can('tuitionIncome', 'view') ? '/tuition-income' : this.getDefaultPage());
      return;
    }

    const PageClass = await this.loadPage(pageName);
    if (!PageClass) return;

    const pageContent = document.getElementById('pageContent');
    if (!pageContent) return;

    // Clean up previous page
    if (this.currentPage && this.currentPage.destroy) {
      this.currentPage.destroy();
    }

    // Create new page instance
    this.currentPage = new PageClass(params);
    this.pageInstances[pageName] = this.currentPage;

    // Render
    pageContent.innerHTML = '';
    if (this.currentPage.render) {
      await this.currentPage.render(pageContent);
    }

    // Update page title
    this.updatePageTitle(pageName);
  },

  // Update page title
  updatePageTitle(pageName) {
    const titles = {
      dashboard: t('nav.dashboard'),
      classes: t('nav.classes'),
      students: t('nav.students'),
      fees: t('nav.fees'),
      'extra-classes': t('nav.extraClasses'),
      'tuition-income': t('nav.tuitionIncome'),
      'school-catalog': t('nav.schoolCatalog'),
      'teacher-charges': t('nav.teacherCharges'),
      attendance: t('nav.attendance'),
      score: t('nav.score'),
      expenses: t('nav.expenses'),
      users: t('nav.users'),
      'parent-portal': t('nav.parentPortal'),
      salary: t(this.user?.role === 'teacher' ? 'nav.mySalary' : 'nav.teacherPayroll'),
      messages: t('nav.messages'),
      profile: t('nav.profile'),
    };

    const title = titles[pageName] || t('common.appName');
    document.getElementById('pageTitle').textContent = title;
    document.title = `${title} - ${t('common.appName')}`;
  },

  // Logout
  async logout() {
    try {
      await api.logout();
    } catch (error) {
      console.error('Logout error:', error);
    } finally {
      this.user = null;
      this.permissions = {};
      this.showLogin();
      window.location.reload();
    }
  },

  // Get empty dashboard summary
  getEmptySummary() {
    return {
      activeStudents: 0,
      billedThisMonth: 0,
      collectedThisMonth: 0,
      totalUnpaid: 0,
      expensesThisMonth: 0,
      netIncome: 0,
      absentToday: 0,
      onTimeRate: 0,
      collectionRate: 0,
      chartData: [],
      topOverdue: [],
      attendanceSummary: { present: 0, excused: 0, absent: 0, recorded: 0, students: 0, rate: 0 },
      attendanceByClass: [],
      absentStudents: [],
    };
  },

  // Format currency
  formatCurrency(cents) {
    if (cents === null || cents === undefined) return '—';
    const language = document.documentElement.lang === 'en' ? 'en-US' : 'km-KH';
    const dollars = cents / 100;
    return new Intl.NumberFormat(language, {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
    }).format(dollars);
  },

  // Format date
  formatDate(dateString) {
    if (!dateString) return '—';
    const date = new Date(dateString);
    return date.toLocaleDateString(document.documentElement.lang === 'en' ? 'en-US' : 'km-KH', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  },

  // Format short date
  formatShortDate(dateString) {
    if (!dateString) return '—';
    const date = new Date(dateString);
    return date.toLocaleDateString(document.documentElement.lang === 'en' ? 'en-US' : 'km-KH', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  },

  // Get current month in YYYY-MM format (Asia/Phnom_Penh)
  getCurrentMonth() {
    const now = new Date();
    const phnomPenhTime = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Phnom_Penh' }));
    return `${phnomPenhTime.getFullYear()}-${String(phnomPenhTime.getMonth() + 1).padStart(2, '0')}`;
  },

  // Get current date in YYYY-MM-DD format (Asia/Phnom_Penh)
  getCurrentDate() {
    const now = new Date();
    const phnomPenhTime = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Phnom_Penh' }));
    return `${phnomPenhTime.getFullYear()}-${String(phnomPenhTime.getMonth() + 1).padStart(2, '0')}-${String(phnomPenhTime.getDate()).padStart(2, '0')}`;
  },
};

// Initialize app when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
  app.init();
});

// Export for use in pages
export default app;