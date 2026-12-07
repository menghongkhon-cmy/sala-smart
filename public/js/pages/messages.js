import { app, t } from '../app.js';
import { api } from '../api.js';
import { toast } from '../components/toast.js';
import { getLanguage } from '../lang.js';

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[character]));
}

function idOf(value) {
  return String(value?._id || value || '');
}

function getInitial(name) {
  return Array.from(String(name || '?'))[0] || '?';
}

function formatDisplayName(rawName) {
  const name = String(rawName || '').trim();
  if (!name) return '';
  const englishName = name.match(/\(([^()]*)\)\s*$/);
  if (getLanguage() === 'en') return englishName?.[1]?.trim() || name;
  return englishName ? name.slice(0, englishName.index).trim() || name : name;
}

export default class MessagesPage {
  constructor() {
    this.container = null;
    this.contacts = [];
    this.messages = [];
    this.selectedContactId = null;
    this.activeFilter = 'all';
    this.searchTerm = '';
    this.pollTimer = null;
    this.isPolling = false;
    this.isSending = false;
    this.hasUnauthorizedError = false;
  }

  async render(container) {
    this.container = container;
    container.innerHTML = this.renderShell();
    this.bindEvents();

    try {
      await this.refreshContacts();
      if (!this.selectedContactId && this.contacts.length) {
        this.selectedContactId = idOf(this.contacts[0]._id);
      }
      if (this.selectedContactId) {
        await this.refreshConversation({ updateBadge: false });
      }
    } catch (error) {
      if (error.status === 401) this.handleUnauthorized();
      else {
        console.error('Failed to initialize messages:', error);
        toast.error(t('chat.loadFailed'));
      }
    }

    this.renderContactList();
    this.renderThreadPane();
    if (this.isMessagesRoute() && !this.hasUnauthorizedError) this.startPolling();
  }

  handleUnauthorized() {
    this.hasUnauthorizedError = true;
    this.destroy();
  }

  destroy() {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  isMessagesRoute() {
    const page = window.location.hash.replace(/^#\/?/, '').split(/[/?]/)[0];
    return page === 'messages';
  }

  renderShell() {
    const isParent = app.user?.role === 'parent';
    const filters = isParent
      ? [
        ['all', 'chat.allContacts'],
        ['teacher', 'chat.childHomeroomTeacher'],
        ['owner', 'chat.owner'],
      ]
      : [
        ['all', 'chat.allContacts'],
        ['teacher', 'chat.teacher'],
        ['staff', 'chat.staffGroup'],
        ['parent', 'chat.parent'],
      ];
    return `
      <section class="page messages-page">
        <div class="messages-layout">
          <aside class="messages-contacts-pane" aria-label="${t('chat.title')}">
            <div class="messages-search-wrap">
              <label class="sr-only" for="messagesSearch">${t('common.search')}</label>
              <input id="messagesSearch" type="search" placeholder="${t('chat.searchContacts')}" autocomplete="off">
            </div>
            <div class="messages-filter-pills" role="group" aria-label="${t('common.filter')}">
              ${filters.map(([filter, label]) => `
                <button type="button" class="messages-filter-pill${this.activeFilter === filter ? ' is-active' : ''}"
                  data-chat-filter="${filter}" aria-pressed="${this.activeFilter === filter}">
                  <span>${t(label)}</span>
                  <span class="messages-filter-count">0</span>
                </button>
              `).join('')}
            </div>
            <div class="messages-contact-list" id="messagesContactList">
              <p class="messages-loading">${t('common.loading')}</p>
            </div>
          </aside>
          <section class="messages-thread-pane" id="messagesThreadPane" aria-label="${t('chat.title')}">
            ${this.renderThreadPaneContent()}
          </section>
        </div>
      </section>
    `;
  }

  renderThreadPaneContent() {
    const contact = this.getSelectedContact();
    if (!contact) {
      return `
        <div class="messages-empty-thread">
          <div class="messages-empty-icon" aria-hidden="true">✉</div>
          <h2>${t('chat.selectContact')}</h2>
        </div>
      `;
    }

    return `
      <header class="messages-thread-header" id="messagesThreadHeader">
        ${this.renderThreadHeaderMarkup(contact)}
      </header>
      <div class="messages-thread-scroll" id="messagesThreadScroll" role="log" aria-live="polite">
        <div class="messages-thread-list" id="messagesThreadList">
          ${this.renderMessageList()}
        </div>
      </div>
      <form class="messages-composer" id="messagesComposer">
        <div class="messages-starters${this.messages.length ? ' is-hidden' : ''}" id="messagesStarters">
          <p>${t('chat.startConversation')}</p>
          <div>
            ${this.getStarterPrompts().map(prompt => `
              <button type="button" class="messages-starter-chip" data-chat-starter="${escapeHtml(prompt)}">
                ${escapeHtml(prompt)}
              </button>
            `).join('')}
          </div>
        </div>
        ${this.renderStudentContext(contact)}
        <div class="messages-composer-row">
          <textarea id="messagesComposerText" rows="1" maxlength="5000"
            placeholder="${t('chat.messagePlaceholder')}" aria-label="${t('chat.messagePlaceholder')}"></textarea>
          <button type="submit" class="btn btn-primary messages-send-button">
            <span>${t('chat.send')}</span>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <path d="m22 2-7 20-4-9-9-4Z"></path>
              <path d="M22 2 11 13"></path>
            </svg>
          </button>
        </div>
        <small>${t('chat.enterToSend')}</small>
      </form>
    `;
  }

  renderThreadHeaderMarkup(contact) {
    const details = this.getContactDetails(contact);
    const displayName = formatDisplayName(contact.name);
    const backLabel = getLanguage() === 'en' ? 'Contact list' : 'បញ្ជីទំនាក់ទំនង';
    return `
      <button type="button" class="messages-back-button" data-chat-back aria-label="${escapeHtml(backLabel)}">
        <span aria-hidden="true">←</span><span>${escapeHtml(backLabel)}</span>
      </button>
      <div class="messages-avatar messages-thread-avatar">${escapeHtml(getInitial(displayName))}</div>
      <div class="messages-thread-contact">
        <strong>${escapeHtml(displayName)}</strong>
        <span>${escapeHtml(details)}</span>
      </div>
      <span class="messages-role-badge role-${escapeHtml(contact.role)}">${escapeHtml(this.getRoleLabel(contact.role))}</span>
    `;
  }

  getStarterPrompts() {
    const role = app.user?.role;
    if (role === 'owner' || role === 'admin') {
      return getLanguage() === 'en'
        ? [
          'Hello! Please report today’s student attendance.',
          'Have this month’s grades been entered?',
          'Please review the students’ tuition payments.',
        ]
        : [
          'សួស្តី! សូមរាយការណ៍អំពីវត្តមានសិស្សថ្ងៃនេះ',
          'តើការបញ្ចូលពិន្ទុប្រចាំខែរួចរាល់ឬនៅ?',
          'សូមពិនិត្យមើលការទូទាត់ថ្លៃសិក្សារបស់សិស្ស',
        ];
    }
    if (role === 'teacher') {
      return getLanguage() === 'en'
        ? [
          'Hello! I’d like to share an update on the student’s learning progress.',
          'Could you please let me know the reason for the student’s absence today?',
          'I’d like to discuss a classroom matter with you.',
        ]
        : [
          'សួស្តី! ខ្ញុំចង់ជូនដំណឹងអំពីវឌ្ឍនភាពសិក្សារបស់សិស្ស',
          'សូមជួយបញ្ជាក់មូលហេតុអវត្តមានរបស់សិស្សថ្ងៃនេះ',
          'ខ្ញុំចង់ពិភាក្សាអំពីបញ្ហាក្នុងថ្នាក់ជាមួយអ្នក',
        ];
    }
    if (role === 'parent') {
      return ['chat.helloStarter', 'chat.progressStarter', 'chat.attendanceStarter'].map(key => t(key));
    }
    return [];
  }

  renderStudentContext(contact) {
    if (!contact.students?.length) return '';
    return `
      <label class="messages-context-select">
        <span>${t('chat.aboutStudent')}</span>
        <select id="messagesStudentContext">
          <option value="">${t('chat.noStudentContext')}</option>
          ${contact.students.map(student => `
            <option value="${escapeHtml(idOf(student._id))}">
              ${escapeHtml(this.getStudentLabel(student))}
            </option>
          `).join('')}
        </select>
      </label>
    `;
  }

  getSelectedContact() {
    return this.contacts.find(contact => idOf(contact._id) === this.selectedContactId) || null;
  }

  getRoleLabel(role) {
    return t(`chat.${role}`) || role;
  }

  getStudentLabel(student) {
    const name = [student.nameKh, student.nameEn].filter(Boolean).join(' · ');
    return [name || student.code, student.class?.name].filter(Boolean).join(' — ');
  }

  getContactDetails(contact) {
    if (app.user?.role === 'parent' && contact.role === 'teacher' && contact.classChildren?.length) {
      return contact.classChildren
        .map(item => t('chat.homeroomSubtitle', {
          className: item.className,
          childNames: item.childNames.join(', '),
        }))
        .join(' / ');
    }
    if (app.user?.role === 'parent' && contact.role === 'owner') {
      return t('chat.owner');
    }
    const classNames = contact.classNames?.length ? contact.classNames : [...new Set((contact.students || [])
      .map(student => student.class?.name)
      .filter(Boolean))];
    const roleLabel = this.getRoleLabel(contact.role);
    return [roleLabel, classNames.join(', '), contact.email].filter(Boolean).join(' · ');
  }

  getContactBadgeLabel(contact) {
    if (contact.role === 'teacher') {
      const className = contact.classNames?.length
        ? contact.classNames.join(', ')
        : contact.className;
      return className ? `${t('chat.classLabel')} ${className}` : this.getRoleLabel(contact.role);
    }
    if (contact.role === 'admin') return t('chat.adminBadge');
    if (contact.role === 'parent') {
      const studentCode = contact.students?.find(student => student.code)?.code;
      return `${this.getRoleLabel(contact.role)}${studentCode ? ` • ${studentCode}` : ''}`;
    }
    return this.getRoleLabel(contact.role);
  }

  updateFilterCounts() {
    const counts = {
      all: this.contacts.length,
      teacher: this.contacts.filter(contact => contact.role === 'teacher').length,
      staff: this.contacts.filter(contact => ['owner', 'admin'].includes(contact.role)).length,
      owner: this.contacts.filter(contact => contact.role === 'owner').length,
      parent: this.contacts.filter(contact => contact.role === 'parent').length,
    };
    this.container?.querySelectorAll('[data-chat-filter]').forEach(button => {
      const count = button.querySelector('.messages-filter-count');
      if (count) count.textContent = String(counts[button.dataset.chatFilter] || 0);
    });
  }

  getFilteredContacts() {
    const query = this.searchTerm.trim().toLocaleLowerCase();
    const contacts = this.contacts.filter(contact => {
      if (this.activeFilter === 'staff' && !['owner', 'admin'].includes(contact.role)) return false;
      if (this.activeFilter === 'owner' && contact.role !== 'owner') return false;
      if (['teacher', 'parent'].includes(this.activeFilter) && contact.role !== this.activeFilter) return false;
      if (!query) return true;
      const studentText = (contact.students || [])
        .map(student => `${student.nameKh || ''} ${student.nameEn || ''} ${student.code || ''} ${student.class?.name || ''}`)
        .join(' ');
      const linkedStudentNames = (contact.studentNames || []).join(' ');
      const classText = [contact.className, ...(contact.classNames || [])].filter(Boolean).join(' ');
      return `${contact.name || ''} ${contact.email || ''} ${linkedStudentNames} ${classText} ${studentText}`
        .toLocaleLowerCase()
        .includes(query);
    });
    if (this.activeFilter === 'teacher') {
      contacts.sort((left, right) => {
        const leftClass = left.classNames?.[0] || left.className || '';
        const rightClass = right.classNames?.[0] || right.className || '';
        return leftClass.localeCompare(rightClass, undefined, { numeric: true, sensitivity: 'base' })
          || left.name.localeCompare(right.name);
      });
    }
    return contacts;
  }

  renderContactList() {
    const list = this.container?.querySelector('#messagesContactList');
    if (!list) return;
    this.updateFilterCounts();
    const contacts = this.getFilteredContacts();
    if (!this.contacts.length) {
      list.innerHTML = `<p class="messages-list-empty">${t('chat.noContacts')}</p>`;
      return;
    }
    if (!contacts.length) {
      list.innerHTML = `<p class="messages-list-empty">${t('chat.noSearchResults')}</p>`;
      return;
    }

    list.innerHTML = contacts.map(contact => {
      const contactId = idOf(contact._id);
      const lastMessage = contact.lastMessage;
      const isOwnMessage = lastMessage && idOf(lastMessage.senderId) === idOf(app.user?._id);
      const snippet = lastMessage
        ? `${isOwnMessage ? `${t('chat.you')}: ` : ''}${lastMessage.text || ''}`
        : t('chat.startConversation');
      const unreadCount = Number(contact.unreadCount) || 0;
      const subtitle = app.user?.role === 'parent' ? this.getContactDetails(contact) : '';
      const displayName = formatDisplayName(contact.name);
      return `
        <button type="button" class="messages-contact${contactId === this.selectedContactId ? ' is-active' : ''}"
          data-contact-id="${escapeHtml(contactId)}" aria-pressed="${contactId === this.selectedContactId}">
          <span class="messages-avatar messages-contact-avatar">${escapeHtml(getInitial(displayName))}</span>
          <span class="messages-contact-copy">
            <span class="messages-contact-main">
              <strong>${escapeHtml(displayName)}</strong>
              <span class="messages-role-badge role-${escapeHtml(contact.role)}">${escapeHtml(this.getContactBadgeLabel(contact))}</span>
            </span>
            ${subtitle ? `<span class="messages-contact-subtitle">${escapeHtml(subtitle)}</span>` : ''}
            <span class="messages-contact-bottom">
              <span class="messages-contact-snippet">${escapeHtml(snippet)}</span>
              ${unreadCount ? `<span class="messages-unread-count">${unreadCount > 99 ? '99+' : unreadCount}</span>` : ''}
            </span>
          </span>
        </button>
      `;
    }).join('');
  }

  renderMessageList() {
    if (!this.messages.length) {
      return `<div class="messages-no-thread"><span aria-hidden="true">✦</span><p>${t('chat.noMessages')}</p></div>`;
    }
    return this.messages.map(message => {
      const isOwnMessage = idOf(message.senderId) === idOf(app.user?._id);
      const senderName = message.senderId?.name || (isOwnMessage ? t('chat.you') : '');
      const student = message.studentId && typeof message.studentId === 'object' ? message.studentId : null;
      return `
        <article class="messages-bubble-row${isOwnMessage ? ' is-own' : ''}">
          <div class="messages-bubble">
            ${!isOwnMessage && senderName ? `<span class="messages-bubble-sender">${escapeHtml(senderName)}</span>` : ''}
            ${student ? `<span class="messages-bubble-context">${escapeHtml([student.nameKh, student.nameEn].filter(Boolean).join(' · ') || student.code || '')}</span>` : ''}
            <p>${escapeHtml(message.text).replace(/\r?\n/g, '<br>')}</p>
            <time datetime="${escapeHtml(message.createdAt || '')}">${escapeHtml(this.formatTimestamp(message.createdAt))}</time>
          </div>
        </article>
      `;
    }).join('');
  }

  formatTimestamp(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const language = document.documentElement.lang.toLowerCase().startsWith('en') ? 'en-US' : 'km-KH';
    return date.toLocaleString(language, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  }

  renderThreadPane() {
    const pane = this.container?.querySelector('#messagesThreadPane');
    const layout = this.container?.querySelector('.messages-layout');
    if (!pane || !layout) return;
    layout.classList.toggle('has-active-chat', Boolean(this.getSelectedContact()));
    pane.innerHTML = this.renderThreadPaneContent();
    this.scrollThreadToBottom();
  }

  bindEvents() {
    this.container.addEventListener('click', event => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;

      const filterButton = target.closest('[data-chat-filter]');
      if (filterButton) {
        this.activeFilter = filterButton.dataset.chatFilter;
        this.container.querySelectorAll('[data-chat-filter]').forEach(button => {
          const active = button.dataset.chatFilter === this.activeFilter;
          button.classList.toggle('is-active', active);
          button.setAttribute('aria-pressed', String(active));
        });
        this.renderContactList();
        return;
      }

      const contactButton = target.closest('[data-contact-id]');
      if (contactButton) {
        this.openConversation(contactButton.dataset.contactId);
        return;
      }

      if (target.closest('[data-chat-back]')) {
        this.selectedContactId = null;
        this.messages = [];
        this.renderContactList();
        this.renderThreadPane();
        return;
      }

      const starter = target.closest('[data-chat-starter]');
      if (starter) {
        const composer = this.container.querySelector('#messagesComposerText');
        if (composer) {
          composer.value = starter.dataset.chatStarter;
          composer.focus();
        }
      }
    });

    this.container.addEventListener('input', event => {
      if (event.target.id === 'messagesSearch') {
        this.searchTerm = event.target.value;
        this.renderContactList();
      }
    });

    this.container.addEventListener('submit', event => {
      if (event.target.id === 'messagesComposer') {
        event.preventDefault();
        this.sendCurrentMessage();
      }
    });

    this.container.addEventListener('keydown', event => {
      if (
        event.target.id === 'messagesComposerText'
        && event.key === 'Enter'
        && !event.shiftKey
      ) {
        event.preventDefault();
        this.container.querySelector('#messagesComposer')?.requestSubmit();
      }
    });
  }

  async refreshContacts() {
    const result = await api.getMessageContacts();
    this.contacts = Array.isArray(result?.contacts) ? result.contacts : [];
    let selectionCleared = false;
    if (this.selectedContactId && !this.getSelectedContact()) {
      this.selectedContactId = null;
      this.messages = [];
      selectionCleared = true;
    }
    this.renderContactList();
    if (selectionCleared) this.renderThreadPane();
    else this.refreshThreadHeader();
  }

  refreshThreadHeader() {
    const header = this.container?.querySelector('#messagesThreadHeader');
    const contact = this.getSelectedContact();
    if (header && contact) header.innerHTML = this.renderThreadHeaderMarkup(contact);
  }

  async refreshConversation({ updateBadge = true, preserveScroll = false } = {}) {
    if (!this.isMessagesRoute()) {
      this.destroy();
      return;
    }
    if (!this.selectedContactId) return;
    const contactId = this.selectedContactId;
    const scroll = this.container?.querySelector('#messagesThreadScroll');
    const nearBottom = !scroll || scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 100;
    let result;
    try {
      result = await api.getMessageConversation(contactId);
    } catch (error) {
      if (error.status === 401) this.handleUnauthorized();
      else if (!this.isMessagesRoute()) this.destroy();
      throw error;
    }
    if (!this.isMessagesRoute()) {
      this.destroy();
      return;
    }
    if (this.selectedContactId !== contactId) return;
    this.messages = Array.isArray(result?.messages) ? result.messages : [];

    const list = this.container?.querySelector('#messagesThreadList');
    if (list) list.innerHTML = this.renderMessageList();
    const starters = this.container?.querySelector('#messagesStarters');
    if (starters) starters.classList.toggle('is-hidden', this.messages.length > 0);
    if (!preserveScroll || nearBottom) this.scrollThreadToBottom();
    if (updateBadge) await app.updateMessagesUnreadBadge();
  }

  async openConversation(contactId) {
    if (!this.contacts.some(contact => idOf(contact._id) === String(contactId))) return;
    this.selectedContactId = String(contactId);
    this.messages = [];
    this.renderContactList();
    this.renderThreadPane();
    try {
      await this.refreshConversation();
      await this.refreshContacts();
      this.renderContactList();
    } catch (error) {
      if (error.status === 401) this.handleUnauthorized();
      else {
        console.error('Failed to open message conversation:', error);
        toast.error(t('chat.loadFailed'));
      }
    }
  }

  scrollThreadToBottom() {
    const scroll = this.container?.querySelector('#messagesThreadScroll');
    if (scroll) scroll.scrollTop = scroll.scrollHeight;
  }

  async sendCurrentMessage() {
    const composer = this.container?.querySelector('#messagesComposerText');
    const form = this.container?.querySelector('#messagesComposer');
    const sendButton = form?.querySelector('button[type="submit"]');
    const text = composer?.value.trim();
    if (!text || !this.selectedContactId || !composer) return;

    const receiverId = this.selectedContactId;
    const studentId = this.container.querySelector('#messagesStudentContext')?.value;
    this.isSending = true;
    sendButton.disabled = true;
    sendButton.querySelector('span').textContent = t('chat.sending');
    try {
      const message = await api.sendMessage({
        receiverId,
        text,
        ...(studentId ? { studentId } : {}),
      });
      if (this.selectedContactId === receiverId) {
        this.messages.push(message);
        composer.value = '';
        const list = this.container.querySelector('#messagesThreadList');
        if (list) list.innerHTML = this.renderMessageList();
        this.container.querySelector('#messagesStarters')?.classList.add('is-hidden');
        this.scrollThreadToBottom();
      }
      await this.refreshContacts();
      this.renderContactList();
      await app.updateMessagesUnreadBadge();
    } catch (error) {
      if (error.status === 401) this.handleUnauthorized();
      else {
        console.error('Failed to send message:', error);
        toast.error(error.message || t('chat.sendFailed'));
      }
    } finally {
      this.isSending = false;
      if (sendButton.isConnected) {
        sendButton.disabled = false;
        sendButton.querySelector('span').textContent = t('chat.send');
      }
    }
  }

  startPolling() {
    this.destroy();
    this.pollTimer = setInterval(async () => {
      if (!this.isMessagesRoute()) {
        this.destroy();
        return;
      }
      if (this.isPolling || this.isSending) return;
      this.isPolling = true;
      try {
        if (this.selectedContactId) {
          await this.refreshConversation({ updateBadge: false, preserveScroll: true });
        }
        if (!this.isMessagesRoute()) {
          this.destroy();
          return;
        }
        await this.refreshContacts();
        await app.updateMessagesUnreadBadge();
      } catch (error) {
        if (error.status === 401) this.handleUnauthorized();
        else console.error('Failed to refresh messages:', error);
      } finally {
        this.isPolling = false;
      }
    }, 4000);
  }
}
