/**
 * API Client for Sala Smart
 * Handles all HTTP requests to the backend
 */

class ApiClient {
  constructor() {
    this.baseUrl = '/api';
    this.csrfToken = null;
    this.isHandlingUnauthorized = false;
  }

  async handleUnauthorized(endpoint) {
    if (this.isHandlingUnauthorized) return;
    this.isHandlingUnauthorized = true;

    try {
      if (typeof localStorage !== 'undefined') {
        Object.keys(localStorage)
          .filter(key => /auth|token/i.test(key))
          .forEach(key => localStorage.removeItem(key));
      }
    } catch (error) {
      console.warn('Unable to clear local authentication tokens:', error);
    }

    if (endpoint !== '/auth/logout') {
      try {
        const response = await fetch(`${this.baseUrl}/auth/logout`, {
          method: 'POST',
          credentials: 'include',
        });
        if (!response.ok) {
          console.warn('Unable to clear expired session cookie:', response.status);
        }
      } catch (error) {
        console.warn('Unable to clear expired session cookie:', error);
      }
    }

    if (
      typeof window !== 'undefined'
      && (window.location.pathname !== '/' || window.location.hash)
    ) {
      window.location.replace('/');
    }
  }

  async request(endpoint, options = {}) {
    const url = `${this.baseUrl}${endpoint}`;
    const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
    const headers = {
      'Content-Type': 'application/json',
      ...options.headers,
    };
    if (isFormData) {
      delete headers['Content-Type'];
      delete headers['content-type'];
    }
    const config = {
      ...options,
      headers,
      credentials: 'include', // Include cookies for auth
    };

    if (options.body && typeof options.body !== 'string' && !isFormData) {
      config.body = JSON.stringify(options.body);
    }

    try {
      const response = await fetch(url, config);
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        if (response.status === 401) await this.handleUnauthorized(endpoint);
        const error = new Error(data.error || 'Request failed');
        error.status = response.status;
        error.data = data;
        throw error;
      }

      return data;
    } catch (error) {
      if (error.status) {
        throw error;
      }
      // Network or other error
      throw new Error('Network error. Please check your connection.');
    }
  }

  // Auth
  async login(email, password) {
    return this.request('/auth/login', {
      method: 'POST',
      body: { email, password },
    });
  }

  async logout() {
    return this.request('/auth/logout', { method: 'POST' });
  }

  async me() {
    return this.request('/auth/me');
  }

  async updateProfile(profile) {
    return this.request('/auth/profile', {
      method: 'PUT',
      body: profile,
    });
  }

  async updatePassword(passwords) {
    return this.request('/auth/password', {
      method: 'PUT',
      body: passwords,
    });
  }

  async getParentPortal() {
    return this.request('/parent/portal');
  }

  async getParentAttendance() {
    return this.request('/parent/attendance');
  }

  async payParentInvoice(paymentData) {
    return this.request('/parent/pay', {
      method: 'POST',
      body: paymentData,
    });
  }

  // User listing (owner all-users list or same-school teacher lookup)
  async getUsers(params = {}) {
    const query = new URLSearchParams(params).toString();
    return this.request(`/users${query ? `?${query}` : ''}`);
  }

  async createUser(userData) {
    return this.request('/users', {
      method: 'POST',
      body: userData,
    });
  }

  async updateUser(id, userData) {
    return this.request(`/users/${id}`, {
      method: 'PATCH',
      body: userData,
    });
  }

  async deleteParentUser(id) {
    return this.request(`/users/${id}`, { method: 'DELETE' });
  }

  async resetPassword(id, password) {
    return this.request(`/users/${id}/reset-password`, {
      method: 'POST',
      body: { password },
    });
  }

  async deactivateUser(id) {
    return this.request(`/users/${id}/deactivate`, {
      method: 'POST',
    });
  }

  // Classes
  async getClasses() {
    return this.request('/classes');
  }

  async createClass(classData) {
    return this.request('/classes', {
      method: 'POST',
      body: classData,
    });
  }

  async updateClass(id, classData) {
    return this.request(`/classes/${id}`, {
      method: 'PATCH',
      body: classData,
    });
  }

  // Students
  async getStudents(params = {}) {
    const query = new URLSearchParams(params).toString();
    return this.request(`/students?${query}`);
  }

  async getStudent(id) {
    return this.request(`/students/${id}`);
  }

  async createStudent(studentData) {
    return this.request('/students', {
      method: 'POST',
      body: studentData,
    });
  }

  async updateStudent(id, studentData) {
    return this.request(`/students/${id}`, {
      method: 'PATCH',
      body: studentData,
    });
  }

  // Invoices
  async getInvoices(params = {}) {
    const query = new URLSearchParams(params).toString();
    return this.request(`/invoices?${query}`);
  }

  async generateInvoices(data) {
    return this.request('/invoices', {
      method: 'POST',
      body: data,
    });
  }

  async updateInvoice(id, data) {
    return this.request(`/invoices/${id}`, {
      method: 'PATCH',
      body: data,
    });
  }

  // Payments
  async recordPayment(invoiceId, paymentData) {
    return this.request(`/invoices/${invoiceId}/payments`, {
      method: 'POST',
      body: paymentData,
    });
  }

  async getPayment(id) {
    return this.request(`/payments/${id}`);
  }

  async getPaymentRequests(params = {}) {
    const query = new URLSearchParams(params).toString();
    return this.request(`/payments/requests${query ? `?${query}` : ''}`);
  }

  async confirmPaymentRequest(id) {
    return this.request(`/payments/requests/${id}/confirm`, { method: 'POST' });
  }

  async rejectPaymentRequest(id) {
    return this.request(`/payments/requests/${id}/reject`, { method: 'POST' });
  }

  async getTuitionIncomeOverview(month = '') {
    const query = month ? `?${new URLSearchParams({ month })}` : '';
    return this.request(`/payments/admin/overview${query}`);
  }

  async approveTuitionPayment(id, amountUsd) {
    return this.request(`/payments/${id}/approve`, {
      method: 'PATCH',
      body: { amountUsd },
    });
  }

  async rejectTuitionPayment(id) {
    return this.request(`/payments/${id}/reject`, { method: 'PATCH', body: {} });
  }

  async getSchoolCatalog() {
    return this.request('/store-charges/catalog');
  }

  async createSchoolCatalogItem(data) {
    return this.request('/store-charges/catalog', { method: 'POST', body: data });
  }

  async updateSchoolCatalogItem(id, data) {
    return this.request(`/store-charges/catalog/${id}`, { method: 'PUT', body: data });
  }

  async deactivateSchoolCatalogItem(id) {
    return this.request(`/store-charges/catalog/${id}`, { method: 'DELETE' });
  }

  async assignStudentCharges(data) {
    return this.request('/store-charges/assign', { method: 'POST', body: data });
  }

  async getTeacherChargeHistory() {
    return this.request('/store-charges/teacher-history');
  }

  async getParentStoreCharges() {
    return this.request('/store-charges/parent');
  }

  // Extra classes and monthly bills
  async getExtraClasses() {
    return this.request('/extra-classes');
  }

  async getExtraClassFees(params = {}) {
    const query = new URLSearchParams(params).toString();
    return this.request(`/extra-classes/fees${query ? `?${query}` : ''}`);
  }

  async getExtraClassStudents(params = {}) {
    const query = new URLSearchParams(params).toString();
    return this.request(`/extra-classes/students${query ? `?${query}` : ''}`);
  }

  async createExtraClass(data) {
    return this.request('/extra-classes', { method: 'POST', body: data });
  }

  async updateExtraClass(id, data) {
    return this.request(`/extra-classes/${id}`, { method: 'PUT', body: data });
  }

  async enrollExtraClassStudents(id, data) {
    return this.request(`/extra-classes/${id}/enroll`, { method: 'POST', body: data });
  }

  async unenrollExtraClassStudent(id, studentId) {
    return this.request(`/extra-classes/${id}/enroll/${studentId}`, { method: 'DELETE' });
  }

  async generateExtraClassFees(id, month) {
    return this.request(`/extra-classes/${id}/generate-fees`, {
      method: 'POST',
      body: { month },
    });
  }

  async voidPayment(id, reason) {
    return this.request(`/payments/${id}/void`, {
      method: 'POST',
      body: { reason },
    });
  }

  // Attendance
  async getAttendance(params = {}) {
    const query = new URLSearchParams(params).toString();
    return this.request(`/attendance?${query}`);
  }

  async saveAttendance(classId, date, records, options = {}) {
    return this.request('/attendance', {
      method: 'POST',
      body: { classId, date, records, ...options },
    });
  }

  async getAttendanceOwnerReports() {
    return this.request('/attendance/owner-reports');
  }

  async notifyAttendance(data) {
    return this.request('/attendance/notify-parents', {
      method: 'POST',
      body: data,
    });
  }

  async getAttendanceReport(params = {}) {
    const query = new URLSearchParams(params).toString();
    return this.request(`/attendance/report?${query}`);
  }

  async getMonthlyAttendance(params = {}) {
    const query = new URLSearchParams(params).toString();
    return this.request(`/attendance/monthly?${query}`);
  }

  async getMessageContacts() {
    return this.request('/messages/contacts');
  }

  async getMessageConversation(userId) {
    return this.request(`/messages/conversation/${encodeURIComponent(userId)}`);
  }

  async sendMessage(messageData) {
    return this.request('/messages', {
      method: 'POST',
      body: messageData,
    });
  }

  async getUnreadMessageCount() {
    return this.request('/messages/unread-count');
  }

  // Expenses
  async getExpenses(params = {}) {
    const query = new URLSearchParams(params).toString();
    return this.request(`/expenses?${query}`);
  }

  async createExpense(expenseData) {
    return this.request('/expenses', {
      method: 'POST',
      body: expenseData,
    });
  }

  async updateExpense(id, expenseData) {
    return this.request(`/expenses/${id}`, {
      method: 'PUT',
      body: expenseData,
    });
  }

  async deleteExpense(id) {
    return this.request(`/expenses/${id}`, {
      method: 'DELETE',
    });
  }

  async getMonthlyExpenseSummary(month) {
    const query = new URLSearchParams({ month }).toString();
    return this.request(`/expenses/summary/monthly?${query}`);
  }

  async getSalaryStaff() {
    return this.request('/salary');
  }

  async getSalarySummary(month) {
    const query = month ? `?${new URLSearchParams({ month }).toString()}` : '';
    return this.request(`/salary/summary${query}`);
  }

  async getSalaryPayments() {
    return this.request('/salary/payments');
  }

  async getSalaryReportExpenses(month) {
    const query = new URLSearchParams({ month }).toString();
    return this.request(`/salary/report-expenses?${query}`);
  }

  async paySalary(data) {
    return this.request('/salary', {
      method: 'POST',
      body: data,
    });
  }

  async paySalaryBulk(data) {
    return this.request('/salary/bulk', {
      method: 'POST',
      body: data,
    });
  }

  // Dashboard
  async getDashboardSummary() {
    return this.request('/dashboard/summary');
  }

  async getTeacherAnalytics(params = {}) {
    const query = new URLSearchParams(params).toString();
    return this.request(`/dashboard/teacher-analytics${query ? `?${query}` : ''}`);
  }

  async saveTeacherGradesBulk(grades) {
    return this.request('/dashboard/teacher-grades/bulk', {
      method: 'POST',
      body: grades,
    });
  }

  async getParentAnalytics(params = {}) {
    const query = new URLSearchParams(params).toString();
    return this.request(`/dashboard/parent-analytics${query ? `?${query}` : ''}`);
  }
}

// Export singleton instance
export const api = new ApiClient();