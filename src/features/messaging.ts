import type { ChatHistoryChange } from '../services/api/messaging.service';
import { requireAuthentication } from '../utils/authNavigation';
import { isApiConfigured } from '../config/env';
import { INITIAL_CONVERSATIONS } from '../data/marketplaceSeed';
import { authService, messagingService, chatService, notificationService, CAMPUS_MEETUP_SPOTS } from '../services/api';
import type { CampusMeetupSpot, ChatMessage, ChatMobileView, Conversation, Listing } from '../types/marketplace';
import { escapeHtml } from '../utils/html';
import { showToast } from '../utils/feedback';
import { imageFallbackAttributes, setImageSource, variantUrl } from '../utils/imageVariants';
import { compressImageFile, uploadOptimizedImage } from '../utils/imageUpload';

export interface MessagingController {
  openChatForListing: (item: Listing) => void;
  openInboxModal: () => void;
  closeChatModal: () => void;
  modalMsg: HTMLElement | null;
}

interface MessagingOptions {
  getListings: () => Listing[];
  openItemDetails: (id: string) => void;
  getSelectedListing: () => Listing | undefined;
}

export function initMessaging(options: MessagingOptions): MessagingController {
  const modalDetails = document.getElementById('modal-details');
  const modalMsg = document.getElementById('modal-messaging');
  const chatShell = document.getElementById('chat-modal-shell');
  const convList = document.getElementById('conv-list');
  const chatInboxCount = document.getElementById('chat-inbox-count');
  const chatInboxSearch = document.getElementById('chat-inbox-search') as HTMLInputElement | null;
  const chatThread = document.getElementById('chat-thread');
  const chatComposerWrap = document.getElementById('chat-composer-wrap');
  const formSendMessage = document.getElementById('form-send-message') as HTMLFormElement | null;
  const chatMsgInput = document.getElementById('chat-msg-input') as HTMLTextAreaElement | HTMLInputElement | null;
  const activeChatSeller = document.getElementById('active-chat-seller');
  const activeChatStatus = document.getElementById('active-chat-status');
  const activeChatAvatar = document.getElementById('active-chat-avatar');
  const chatInfoAvatar = document.getElementById('chat-info-avatar');
  const chatInfoName = document.getElementById('chat-info-name');
  const chatInfoHandle = document.getElementById('chat-info-handle');
  const chatSharedMediaGrid = document.getElementById('chat-shared-media-grid');
  const chatSharedPostGrid = document.getElementById('chat-shared-post-grid');
  const btnViewAllMedia = document.getElementById('btn-chat-view-all-media');
  const chatAttachPopover = document.getElementById('chat-attach-popover');
  const btnChatPlus = document.getElementById('btn-chat-plus');
  const chatPhotoInput = document.getElementById('chat-photo-input') as HTMLInputElement | null;
  const chatMenuDropdown = document.getElementById('chat-menu-dropdown');
  const chatLightbox = document.getElementById('chat-lightbox');
  const chatLightboxImg = document.getElementById('chat-lightbox-img') as HTMLImageElement | null;

  // Real-time Meetup & Typing Elements
  const btnChatMeetupSpots = document.getElementById('btn-chat-meetup-spots');
  const chatMeetupPopover = document.getElementById('chat-meetup-popover');
  const btnCloseMeetupPicker = document.getElementById('btn-close-meetup-picker');
  const chatMeetupSpotsList = document.getElementById('chat-meetup-spots-list');
  const chatTypingIndicator = document.getElementById('chat-typing-indicator');
  const chatTypingName = document.getElementById('chat-typing-name');

  let activeConversations: Conversation[] = isApiConfigured()
    ? []
    : INITIAL_CONVERSATIONS.map((c) => ({
        ...c,
        sharedMedia: [...c.sharedMedia],
        messages: c.messages.map((m) => ({ ...m })),
      }));

  let currentConv: Conversation | null = activeConversations[0] || null;
  let conversationToRestore: string | undefined;
  let historyRevision = 0;
  const deletedMessageIds = new Set<string>();
  const pendingHistoryChanges = new Set<string>();
  let showAllMediaFlag = false;
  let unreadOnly = false;
  let conversationRefreshVersion = 0;
  let chatReturnToDetailsId: string | null = null;
  const openingListingIds = new Set<string>();

  function getFormattedNow(): string {
    const d = new Date();
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  function showChatToast(msg: string, onUndo?: () => void): void {
    showToast(msg, 'info', {
      durationMs: onUndo ? 4800 : 2400,
      action: onUndo ? { label: 'Undo', onClick: onUndo } : undefined,
    });
  }

  function setChatMobileView(view: ChatMobileView): void {
    if (chatShell) chatShell.setAttribute('data-mobile-view', view);
    if (view === 'chat' && currentConv && modalMsg?.classList.contains('is-open')) void loadConversationMessages(currentConv.id);
    document.querySelectorAll('[data-chat-tab]').forEach((tab) => {
      const active = tab.getAttribute('data-chat-tab') === view;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });
  }

  function syncChatMobileViewport(): void {
    if (!modalMsg) return;
    const vv = window.visualViewport;
    const isMobile = window.innerWidth <= 767;
    const isTopWindow = window.self === window.top;
    if (
      isMobile &&
      isTopWindow &&
      modalMsg.classList.contains('is-open') &&
      vv &&
      vv.height > 200 &&
      vv.height < window.innerHeight - 60
    ) {
      modalMsg.style.height = vv.height + 'px';
      modalMsg.style.top = vv.offsetTop + 'px';
      modalMsg.style.bottom = 'auto';
    } else {
      modalMsg.style.height = '';
      modalMsg.style.top = '';
      modalMsg.style.bottom = '';
    }
  }

  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', syncChatMobileViewport);
    window.visualViewport.addEventListener('scroll', syncChatMobileViewport);
  }

  chatMsgInput?.addEventListener('focus', () => {
    window.setTimeout(() => {
      syncChatMobileViewport();
      if (chatThread) chatThread.scrollTop = chatThread.scrollHeight;
    }, 140);
  });

  function openChatModal(): void {
    if (!modalMsg) return;
    modalMsg.classList.add('is-open');
    document.body.classList.add('chat-modal-open');
    syncChatMobileViewport();
  }

  function closeChatModal(): void {
    if (modalMsg) {
      modalMsg.classList.remove('is-open');
      modalMsg.style.height = '';
      modalMsg.style.top = '';
      modalMsg.style.bottom = '';
    }
    document.body.classList.remove('chat-modal-open');
    chatAttachPopover?.classList.remove('is-open');
    btnChatPlus?.classList.remove('is-active');
    chatMenuDropdown?.classList.remove('is-open');
  }

  function goBackFromChat(): void {
    const returnId = chatReturnToDetailsId;
    chatReturnToDetailsId = null;
    closeChatModal();
    if (returnId) {
      options.openItemDetails(returnId);
    }
  }

  function openChatLightbox(src: string | null): void {
    if (!chatLightbox || !chatLightboxImg || !src) return;
    chatLightboxImg.src = src;
    chatLightbox.classList.add('is-open');
  }

  function applyHistoryChange(change: ChatHistoryChange): void {
    historyRevision++;
    if (change.restored) {
      change.messageIds.forEach(id => deletedMessageIds.delete(id));
      refreshRemoteConversations();
      if (currentConv?.id === change.conversationId) void loadConversationMessages(change.conversationId);
      return;
    }
    change.messageIds.forEach(id => deletedMessageIds.add(id));
    if (change.conversationDeleted) {
      activeConversations = activeConversations.filter(conv => conv.id !== change.conversationId);
      if (currentConv?.id === change.conversationId) {
        currentConv = activeConversations[0] || null;
        if (window.innerWidth <= 767) setChatMobileView('inbox');
      }
    } else {
      const conv = activeConversations.find(item => item.id === change.conversationId);
      if (conv) {
        const removedMedia = new Set(conv.messages.filter(message => deletedMessageIds.has(message.id)).map(message => message.img));
        conv.messages = conv.messages.filter(message => !deletedMessageIds.has(message.id));
        conv.sharedMedia = conv.messages.length ? conv.sharedMedia.filter(url => !removedMedia.has(url)) : [];
        conv.lastTime = conv.messages[conv.messages.length - 1]?.time || '';
      }
    }
    renderConversations();
    renderChatMessages();
    renderChatInfoPanel();
    refreshRemoteConversations();
  }

  async function persistHistoryChange(
    conversationId: string,
    mutate: () => Promise<ChatHistoryChange | null>,
    successMessage: string,
    restore?: ChatHistoryChange
  ): Promise<void> {
    if (pendingHistoryChanges.has(conversationId)) return;
    if (!isApiConfigured()) {
      showToast('Connect to TradeX before changing your chat history.', 'error');
      return;
    }
    const userId = authService.getCurrentUser()?.id;
    pendingHistoryChanges.add(conversationId);
    if (restore?.conversationDeleted) conversationToRestore = conversationId;
    // Ignore message-list requests that began before this operation.
    historyRevision++;
    try {
      const change = await mutate();
      if (!change) throw new Error('Your chat history could not be saved. Please try again.');
      if (authService.getCurrentUser()?.id !== userId) return;
      applyHistoryChange(change);
      const undoable = !restore && (change.conversationDeleted || change.messageIds.length > 0);
      showChatToast(successMessage, undoable ? () => {
        void persistHistoryChange(conversationId, () => messagingService.restoreHistory(change), 'Chat history restored', change);
      } : undefined);
    } catch {
      if (restore?.conversationDeleted) conversationToRestore = undefined;
      if (authService.getCurrentUser()?.id === userId) {
        showToast(restore
          ? 'Could not restore chat history. Please try again.'
          : 'Could not save your chat changes. Please check your connection and try again.', 'error');
      }
    } finally {
      pendingHistoryChanges.delete(conversationId);
    }
  }

  function deleteMessageById(mid: string): void {
    if (!requireAuthentication(openInboxModal)) return;
    if (!currentConv || !mid) return;
    const convId = currentConv.id;
    void persistHistoryChange(convId, () => messagingService.deleteMessage(convId, mid), 'Message deleted');
  }

  function buildMessageElement(m: ChatMessage, isNew: boolean): HTMLDivElement {
    const group = document.createElement('div');
    group.className = `chat-msg-group ${m.in ? 'is-in' : 'is-out'}${isNew ? ' is-new' : ''}`;
    group.setAttribute('data-mid', m.id);

    const ticksHtml = m.in
      ? ''
      : `
      <span class="chat-read-ticks${m.read ? ' is-read' : ''}" aria-label="${m.read ? 'Read' : 'Sent'}">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 12 6 17 16 7"></polyline><polyline points="8 12 13 17 23 7"></polyline></svg>
      </span>
    `;

    const safeMid = escapeHtml(m.id);
    const safeTime = escapeHtml(m.time || '11:05');
    const safeText = escapeHtml(m.text);

    const deleteBtnHtml = `
      <button type="button" class="chat-msg-delete-btn" data-del-mid="${safeMid}" title="Delete message" aria-label="Delete message">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
      </button>
    `;

    const meetupCardHtml = m.meetupDetails
      ? `<div class="chat-meetup-proposal-card">
           <div class="chat-meetup-card-title">
             <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s-8-4.5-8-11.8A8 8 0 0 1 12 2a8 8 0 0 1 8 8.2c0 7.3-8 11.8-8 11.8z"></path><circle cx="12" cy="10" r="3"></circle></svg>
             Official Safe Campus Exchange Zone
           </div>
           <div class="chat-meetup-card-spot">${escapeHtml(m.meetupDetails.name)}</div>
           <div class="chat-meetup-card-meta">${escapeHtml(m.meetupDetails.safetyRating)} • Landmark: ${escapeHtml(m.meetupDetails.landmark)}</div>
         </div>`
      : '';

    const editedHtml = m.edited ? '<span class="chat-edited-indicator">Edited</span>' : '';
    const bodyHtml = m.img
      ? `<div class="msg-bubble ${m.in ? 'msg-in' : 'msg-out'} msg-photo-bubble" data-photo-src="${escapeHtml(m.img)}">
           <img src="${escapeHtml(m.img)}" alt="Shared photo" />
           ${m.text ? `<div class="msg-photo-caption">${safeText} ${editedHtml}</div>` : editedHtml}
         </div>`
      : `<div class="msg-bubble ${m.in ? 'msg-in' : 'msg-out'}">${safeText}${meetupCardHtml}${editedHtml}</div>`;

    group.innerHTML = `
      <div class="chat-msg-meta">
        ${m.in ? `${safeTime}${deleteBtnHtml}` : `${deleteBtnHtml}${safeTime}${ticksHtml}`}
      </div>
      ${bodyHtml}
    `;

    const photoEl = group.querySelector('.msg-photo-bubble');
    photoEl?.addEventListener('click', () => {
      openChatLightbox(photoEl.getAttribute('data-photo-src'));
    });

    const textBubble = group.querySelector<HTMLElement>('.msg-bubble:not(.msg-photo-bubble)');
    textBubble?.addEventListener('click', (event) => {
      if (m.in || (event.target as Element).closest('button, a')) return;
      startEditingMessage(m, group);
    });

    const delBtn = group.querySelector('.chat-msg-delete-btn');
    delBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteMessageById(m.id);
    });

    return group;
  }

  async function startEditingMessage(message: ChatMessage, group: HTMLDivElement): Promise<void> {
    if (message.in || group.querySelector('.chat-message-editor')) return;
    const bubble = group.querySelector<HTMLElement>('.msg-bubble');
    if (!bubble) return;
    const editor = document.createElement('div');
    editor.className = `chat-message-editor ${message.in ? 'msg-in' : 'msg-out'}`;
    editor.innerHTML = `<textarea class="chat-message-edit-input" rows="2" aria-label="Edit message"></textarea>
      <div class="chat-message-edit-actions"><button type="button" class="chat-message-edit-cancel">Cancel</button><button type="button" class="chat-message-edit-save">Save</button></div>`;
    const input = editor.querySelector<HTMLTextAreaElement>('textarea');
    const cancel = editor.querySelector<HTMLButtonElement>('.chat-message-edit-cancel');
    const save = editor.querySelector<HTMLButtonElement>('.chat-message-edit-save');
    if (!input || !cancel || !save) return;
    input.value = message.text;
    bubble.replaceWith(editor);
    input.focus();
    cancel.addEventListener('click', () => renderChatMessages());
    save.addEventListener('click', async () => {
      const text = input.value.trim();
      if (!text) { showToast('Message cannot be empty.', 'warning'); input.focus(); return; }
      save.disabled = true;
      try {
        const updated = isApiConfigured()
          ? await messagingService.editMessage(currentConv?.id || '', message.id, text)
          : { ...message, text, edited: true };
        if (!updated || !currentConv) throw new Error('Could not update the message.');
        const index = currentConv.messages.findIndex((item) => item.id === message.id);
        if (index >= 0) currentConv.messages[index] = { ...currentConv.messages[index], ...updated, text, edited: true };
        renderChatMessages();
      } catch (error) {
        showToast(error instanceof Error ? error.message : 'Could not update the message.', 'error');
        save.disabled = false;
      }
    });
  }

  function appendMessageToThread(m: ChatMessage): void {
    if (!chatThread) return;
    const typingEl = document.getElementById('chat-typing-indicator');
    const el = buildMessageElement(m, true);
    if (typingEl && typingEl.parentNode === chatThread) {
      chatThread.insertBefore(el, typingEl);
    } else {
      chatThread.appendChild(el);
    }
    if (typeof chatThread.scrollTo === 'function') {
      chatThread.scrollTo({ top: chatThread.scrollHeight, behavior: 'smooth' });
    } else {
      chatThread.scrollTop = chatThread.scrollHeight;
    }
  }

  function deleteConversationById(cid: string | null): void {
    if (!requireAuthentication(openInboxModal)) return;
    if (!cid) return;
    const conv = activeConversations.find(item => item.id === cid);
    if (!conv) return;
    void persistHistoryChange(cid, () => messagingService.deleteConversation(cid), `Deleted chat with ${conv.seller}`);
  }

  function clearCurrentChat(): void {
    if (!requireAuthentication(openInboxModal)) return;
    if (!currentConv) return;
    const convId = currentConv.id;
    void persistHistoryChange(convId, () => messagingService.clearConversation(convId), 'Chat messages cleared');
  }

  document.getElementById('chat-filter-unread')?.addEventListener('click', () => {
    unreadOnly = !unreadOnly;
    renderConversations();
  });

  function renderConversations(): void {
    if (!convList) return;
    const q = (chatInboxSearch ? chatInboxSearch.value : '').trim().toLowerCase();
    const sorted = [...activeConversations].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
    const visible = sorted.filter(c => (!unreadOnly || (c.unreadCount ?? 0) > 0) && (!q || c.seller.toLowerCase().includes(q) || c.item.toLowerCase().includes(q)));
    const unreadTotal = activeConversations.reduce((sum, c) => sum + (c.unreadCount ?? 0), 0);
    const unreadFilter = document.getElementById('chat-filter-unread');
    if (unreadFilter) { unreadFilter.textContent = `Unread (${unreadTotal})`; unreadFilter.setAttribute('aria-pressed', String(unreadOnly)); }

    if (chatInboxCount) chatInboxCount.textContent = `(${activeConversations.length})`;
    const mobileTabCount = document.getElementById('chat-mobile-tab-count');
    if (mobileTabCount) mobileTabCount.textContent = `(${activeConversations.length})`;

    if (visible.length === 0) {
      convList.innerHTML = `
        <div class="chat-empty-state">
          <div class="chat-empty-title">${unreadOnly && !q ? 'No unread conversations' : activeConversations.length === 0 ? 'No chats yet' : 'No matches'}</div>
          <div class="chat-empty-desc">${unreadOnly && !q ? 'New messages will appear here.' : activeConversations.length === 0 ? 'Start a conversation from any marketplace post.' : 'Try another seller or item name.'}</div>
        </div>
      `;
      return;
    }

    convList.innerHTML = visible
      .map((c) => {
        const lastMsg = c.messages[c.messages.length - 1];
        const preview = lastMsg ? (lastMsg.img ? 'Sent a photo' : lastMsg.text) : c.item;
        const isActive = currentConv && c.id === currentConv.id;
        return `
        <div class="conv-row-wrap ${(c.unreadCount ?? 0) > 0 ? 'is-unread' : ''} ${isActive ? 'is-active' : ''}">
          <button type="button" class="conv-item" data-cid="${escapeHtml(c.id)}">
            <div class="conv-avatar-wrap">
              <div class="conv-avatar">${escapeHtml(c.seller.charAt(0).toUpperCase())}</div>
              <span class="conv-online-dot" aria-hidden="true"></span>
            </div>
            <div class="conv-meta">
              <div class="conv-top-row">
                <span class="conv-seller">${escapeHtml(c.seller)}</span>
                <span class="conv-time">${escapeHtml(c.lastTime || 'Now')}</span>
                ${(c.unreadCount ?? 0) > 0 ? `<span class="conv-unread-count" aria-label="${c.unreadCount} unread messages">${c.unreadCount}</span>` : ''}
              </div>
              <div class="conv-item-title">
                ${c.pinned ? '<svg class="conv-pin-badge" width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><path d="M16 3l5 5-4 4v5l-2 2-3.5-3.5L6 21l-3-3 5.5-5.5L5 9l2-2h5z"/></svg>' : ''}
                <span style="overflow: hidden; text-overflow: ellipsis;">${escapeHtml(preview)}</span>
              </div>
            </div>
          </button>
          <button type="button" class="conv-delete-btn" data-del-cid="${escapeHtml(c.id)}" title="Delete chat" aria-label="Delete chat with ${escapeHtml(c.seller)}">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
          </button>
        </div>
      `;
      })
      .join('');

    convList.querySelectorAll('.conv-item').forEach((el) => {
      el.addEventListener('click', () => {
        const cid = el.getAttribute('data-cid');
        currentConv = activeConversations.find((c) => c.id === cid) || activeConversations[0] || null;
        showAllMediaFlag = false;
        renderConversations();
        renderChatMessages();
        renderChatInfoPanel();
        setChatMobileView('chat');
        if (currentConv && isApiConfigured()) {
          void loadConversationMessages(currentConv.id);
        }
      });
    });

    convList.querySelectorAll('.conv-delete-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        deleteConversationById(btn.getAttribute('data-del-cid'));
      });
    });
  }

  function renderChatInfoPanel(): void {
    if (!currentConv) {
      if (chatInfoAvatar) chatInfoAvatar.textContent = 'T';
      if (chatInfoName) chatInfoName.textContent = 'tradeX Inbox';
      if (chatInfoHandle) chatInfoHandle.textContent = 'No active conversation';
      if (chatSharedMediaGrid) chatSharedMediaGrid.innerHTML = '';
      if (chatSharedPostGrid) chatSharedPostGrid.innerHTML = '';
      return;
    }
    const initial = currentConv.seller.charAt(0).toUpperCase();
    const handleSlug = '@' + currentConv.seller.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

    if (chatInfoAvatar) chatInfoAvatar.textContent = initial;
    if (chatInfoName) chatInfoName.textContent = currentConv.seller;
    if (chatInfoHandle) chatInfoHandle.textContent = handleSlug;

    // Update Telegram button state: active when seller has linked Telegram
    const telegramBtn = document.getElementById('btn-chat-trust');
    if (telegramBtn) {
      const hasTelegram = Boolean(currentConv.sellerTelegram);
      telegramBtn.title = hasTelegram
        ? `Open @${currentConv.sellerTelegram} on Telegram`
        : 'Seller has not linked Telegram';
      telegramBtn.setAttribute('aria-label', hasTelegram ? `Message seller on Telegram` : 'Telegram not linked');
      (telegramBtn as HTMLButtonElement).style.opacity = hasTelegram ? '1' : '0.4';
      (telegramBtn as HTMLButtonElement).style.cursor = hasTelegram ? 'pointer' : 'default';
    }

    const pinBtn = document.getElementById('btn-chat-pin');
    pinBtn?.classList.toggle('is-active', Boolean(currentConv.pinned));

    const mediaItems = currentConv.sharedMedia && currentConv.sharedMedia.length ? currentConv.sharedMedia : [];

    if (chatSharedMediaGrid) {
      if (mediaItems.length === 0) {
        chatSharedMediaGrid.innerHTML =
          '<p style="grid-column: 1 / -1; font-size: 12px; color: var(--brand-muted); margin: 0;">No shared photos yet</p>';
      } else {
        const displayMedia = showAllMediaFlag ? mediaItems : mediaItems.slice(0, 6);
        chatSharedMediaGrid.innerHTML = displayMedia
          .map(
            (src, idx) => `
        <button type="button" class="chat-media-tile" data-media-src="${escapeHtml(src)}" aria-label="View shared photo ${idx + 1}">
          <img src="${escapeHtml(src)}" alt="Shared media ${idx + 1}" loading="lazy" onerror="this.src='/images/products/laptop.jpg'" />
        </button>
      `
          )
          .join('');

        chatSharedMediaGrid.querySelectorAll('.chat-media-tile').forEach((btn) => {
          btn.addEventListener('click', () => {
            openChatLightbox(btn.getAttribute('data-media-src'));
          });
        });
      }
    }

    if (btnViewAllMedia) {
      btnViewAllMedia.style.display = mediaItems.length > 6 ? 'inline-block' : 'none';
      btnViewAllMedia.textContent = showAllMediaFlag ? 'Show Less' : `View All (${mediaItems.length})`;
    }

    if (chatSharedPostGrid) {
      const relatedListing = currentConv.listingId
        ? options.getListings().find((l) => l.id === currentConv!.listingId)
        : undefined;
      const posts = relatedListing
        ? [relatedListing]
        : currentConv.listingId && currentConv.img
          ? [{ id: currentConv.listingId, title: currentConv.item || 'Listing', img: currentConv.img }]
          : [];

      if (posts.length === 0) {
        chatSharedPostGrid.innerHTML =
          '<p style="grid-column: 1 / -1; font-size: 12px; color: var(--brand-muted); margin: 0;">No shared post yet</p>';
      } else {
        chatSharedPostGrid.innerHTML = posts
          .map(
            (post) => `
        <button type="button" class="chat-media-tile" data-post-id="${escapeHtml(post.id)}" title="${escapeHtml(post.title)}" aria-label="Open listing ${escapeHtml(post.title)}">
          <img src="${escapeHtml(post.img)}" alt="${escapeHtml(post.title)}" loading="lazy" onerror="this.src='/images/products/book.png'" />
          <span class="chat-post-mini-badge" aria-hidden="true">
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3" y="3" width="18" height="18" rx="3"></rect></svg>
          </span>
        </button>
      `
          )
          .join('');

        chatSharedPostGrid.querySelectorAll('.chat-media-tile').forEach((btn) => {
          btn.addEventListener('click', () => {
            const pid = btn.getAttribute('data-post-id');
            const targetItem = options.getListings().find((l) => l.id === pid);
            if (targetItem) {
              closeChatModal();
              options.openItemDetails(targetItem.id);
            }
          });
        });
      }
    }
  }

  function renderChatMessages(): void {
    if (!chatThread) return;
    const chatListingStrip = document.getElementById('chat-listing-strip');
    const chatStripImg = document.getElementById('chat-strip-img') as HTMLImageElement | null;
    const chatStripTitle = document.getElementById('chat-strip-title');
    const chatStripPrice = document.getElementById('chat-strip-price');

    if (!currentConv) {
      if (activeChatSeller) activeChatSeller.textContent = 'No Active Chat';
      if (activeChatStatus) activeChatStatus.textContent = 'Select or start a conversation';
      if (activeChatAvatar) activeChatAvatar.textContent = 'T';
      chatListingStrip?.classList.add('is-hidden');
      if (chatComposerWrap) chatComposerWrap.style.display = 'none';
      chatThread.innerHTML = `
        <div class="chat-empty-state">
          <div class="chat-empty-icon">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>
          </div>
          <div class="chat-empty-title">Your inbox is clear</div>
          <div class="chat-empty-desc">Tap Chat on any marketplace listing to message a student seller.</div>
          <button type="button" class="chat-empty-btn" id="btn-chat-browse-mkt">Browse Marketplace</button>
        </div>
      `;
      const browseBtn = document.getElementById('btn-chat-browse-mkt');
      browseBtn?.addEventListener('click', () => {
        closeChatModal();
        const mkt = document.getElementById('marketplace');
        mkt?.scrollIntoView({ behavior: 'smooth' });
      });
      return;
    }

    if (chatComposerWrap) chatComposerWrap.style.display = 'block';
    const initial = currentConv.seller.charAt(0).toUpperCase();
    if (activeChatSeller) activeChatSeller.textContent = currentConv.seller;
    if (activeChatStatus) activeChatStatus.textContent = 'In-app chat';
    if (activeChatAvatar) activeChatAvatar.textContent = initial;

    const listingImg = currentConv.img || '/images/products/laptop.jpg';
    const listingPrice = currentConv.priceLabel || 'Campus Trade';

    if (chatListingStrip) {
      chatListingStrip.classList.remove('is-hidden');
      if (chatStripImg) {
        setImageSource(chatStripImg, variantUrl(listingImg, 'thumb'));
        chatStripImg.alt = currentConv.item || 'Listing';
      }
      if (chatStripTitle) chatStripTitle.textContent = currentConv.item || 'Campus Listing';
      if (chatStripPrice) chatStripPrice.textContent = listingPrice;
    }

    chatThread.innerHTML = '';

    const dateEl = document.createElement('div');
    dateEl.className = 'chat-date-divider';
    dateEl.textContent = 'Today';
    chatThread.appendChild(dateEl);

    const cardGroup = document.createElement('div');
    cardGroup.className = 'chat-msg-group is-in';
    cardGroup.innerHTML = `
      <div class="chat-msg-meta">${escapeHtml(currentConv.messages[0]?.time || currentConv.lastTime || '11:05')}</div>
      <button type="button" class="chat-listing-card-bubble" id="btn-chat-listing-card">
        <div class="chat-listing-thumb-wrap">
          <img src="${escapeHtml(variantUrl(listingImg, 'thumb'))}" alt="${escapeHtml(currentConv.item)}" loading="lazy" decoding="async" ${imageFallbackAttributes(listingImg)} />
          <span class="chat-listing-corner-badge" aria-hidden="true">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="3"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>
          </span>
        </div>
        <div class="chat-listing-caption">
          <strong>${escapeHtml(currentConv.item)}</strong>
        </div>
        <div class="chat-listing-submeta">
          <span>${escapeHtml(listingPrice)}</span>
          <span aria-hidden="true">·</span>
          <span>Tap to view details</span>
        </div>
      </button>
    `;
    chatThread.appendChild(cardGroup);

    const cardBtn = document.getElementById('btn-chat-listing-card');
    cardBtn?.addEventListener('click', () => {
      const targetId = currentConv?.listingId || options.getSelectedListing()?.id;
      if (targetId) {
        closeChatModal();
        options.openItemDetails(targetId);
      }
    });

    currentConv.messages.forEach((m) => {
      chatThread.appendChild(buildMessageElement(m, false));
    });

    const typingEl = document.createElement('div');
    typingEl.className = 'chat-typing-bubble';
    typingEl.id = 'chat-typing-indicator';
    typingEl.setAttribute('aria-hidden', 'true');
    typingEl.innerHTML = '<span class="chat-typing-dot"></span><span class="chat-typing-dot"></span><span class="chat-typing-dot"></span>';
    chatThread.appendChild(typingEl);

    chatThread.scrollTop = chatThread.scrollHeight;
  }

  function readingConversation(): boolean {
    return Boolean(modalMsg?.classList.contains('is-open') && document.visibilityState === 'visible'
      && (window.innerWidth > 767 || chatShell?.getAttribute('data-mobile-view') === 'chat'));
  }
  async function loadConversationMessages(convId: string): Promise<void> {
    if (!isApiConfigured() || !readingConversation()) return;
    chatService.subscribeConversation(convId);
    void notificationService.markConversationNotificationsRead(convId);
    const revision = historyRevision;
    const userId = authService.getCurrentUser()?.id;
    try {
      const msgs = await messagingService.fetchMessages(convId);
      if (revision !== historyRevision || authService.getCurrentUser()?.id !== userId) return;
      const target = activeConversations.find((c) => c.id === convId);
      if (target && Array.isArray(msgs)) {
        target.messages = msgs.filter(message => !deletedMessageIds.has(message.id));
        target.sharedMedia = target.messages.flatMap(message => message.img ? [message.img] : []);
        target.lastTime = target.messages[target.messages.length - 1]?.time || '';
        if (currentConv?.id === convId) {
          renderChatMessages();
          renderConversations();
        }
      }
    } catch (err) {
      console.warn('[Messaging] Could not load conversation messages:', err);
    }
  }

  async function openChatForListing(item: Listing): Promise<void> {
    if (!item) return;
    if (!requireAuthentication(() => { void openChatForListing(item); }, 'Please sign in to chat with the seller.')) return;
    if (openingListingIds.has(item.id)) return;
    openingListingIds.add(item.id);
    const currentUser = authService.getCurrentUser();
    if (!currentUser) { openingListingIds.delete(item.id); return; }
    if (item.sellerId && item.sellerId === currentUser.id) {
      showToast('You cannot start a buyer chat on your own listing.', 'warning');
      openingListingIds.delete(item.id);
      return;
    }
    chatReturnToDetailsId = modalDetails && modalDetails.classList.contains('is-open') ? item.id : null;
    modalDetails?.classList.remove('is-open');

    let found =
      activeConversations.find((c) => c.listingId && c.listingId === item.id) ||
      activeConversations.find((c) => c.seller === item.seller && c.item === item.title);

    if (!found) {
      found = {
        id: 'pending-' + item.id,
        listingId: item.id,
        seller: item.seller,
        item: item.title,
        priceLabel: item.priceLabel,
        img: item.img,
        pinned: false,
        lastTime: getFormattedNow(),
        sharedMedia: [],
        messages: [],
      };
      activeConversations.unshift(found);
    }
    currentConv = found;
    showAllMediaFlag = false;
    setChatMobileView('chat');
    renderConversations();
    renderChatMessages();
    renderChatInfoPanel();
    openChatModal();
    if (chatMsgInput) {
      chatMsgInput.value = '';
      chatMsgInput.focus();
    }

    if (isApiConfigured()) {
      try {
        const created = await messagingService.createOrGetConversation(item.id);
        if (created) {
          const existing = activeConversations.find((c) => c.id === created.id);
          if (existing) {
            found = existing;
          } else {
            found = {
              ...created,
              seller: created.seller || item.seller,
              item: created.item || item.title,
              priceLabel: created.priceLabel || item.priceLabel,
              img: created.img || item.img,
            };
            const pendingIndex = activeConversations.findIndex((conversation) => conversation.id === `pending-${item.id}`);
            if (pendingIndex >= 0) activeConversations.splice(pendingIndex, 1);
            activeConversations.unshift(found);
          }
          currentConv = found;
          const persistedMsgs = await messagingService.fetchMessages(found.id);
          if (Array.isArray(persistedMsgs)) {
            found.messages = persistedMsgs;
          }
        }
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Could not open conversation with the seller. Please try again.';
        showToast(msg, 'error');
        openingListingIds.delete(item.id);
        return;
      }
    }

    if (!found) {
      const nowStr = getFormattedNow();
      found = {
        id: 'c-' + Date.now(),
        listingId: item.id,
        seller: item.seller,
        item: item.title,
        priceLabel: item.priceLabel,
        img: item.img,
        pinned: false,
        lastTime: nowStr,
        sharedMedia: [],
        messages: [],
      };
      activeConversations.unshift(found);
    }

    currentConv = found;
    chatService.subscribeConversation(found.id);
    void notificationService.markConversationNotificationsRead(found.id);
    showAllMediaFlag = false;
    setChatMobileView('chat');
    renderConversations();
    renderChatMessages();
    renderChatInfoPanel();
    openChatModal();

    if (chatMsgInput) {
      chatMsgInput.value = '';
      chatMsgInput.focus();
    }
    openingListingIds.delete(item.id);
  }

  function openInboxModal(): void {
    if (!requireAuthentication(openInboxModal, 'Please sign in to view your messages.')) return;
    const currentUser = authService.getCurrentUser();
    if (!currentUser) return;
    setChatMobileView(window.innerWidth <= 767 ? 'inbox' : 'chat');
    renderConversations();
    renderChatMessages();
    renderChatInfoPanel();
    openChatModal();
    if (currentConv && isApiConfigured()) {
      void loadConversationMessages(currentConv.id);
    } else if (isApiConfigured()) {
      refreshRemoteConversations();
    }
  }

  ['btn-close-msg', 'btn-close-msg-inbox', 'btn-close-msg-info', 'btn-close-msg-mobile'].forEach((id) => {
    const el = document.getElementById(id);
    el?.addEventListener('click', () => {
      chatReturnToDetailsId = null;
      closeChatModal();
    });
  });

  modalMsg?.addEventListener('click', (e) => {
    if (e.target === modalMsg) {
      chatReturnToDetailsId = null;
      closeChatModal();
    }
  });

  document.querySelectorAll('[data-chat-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      const view = tab.getAttribute('data-chat-tab') as ChatMobileView | null;
      if (view) setChatMobileView(view);
    });
  });

  document.getElementById('btn-chat-inbox-back')?.addEventListener('click', goBackFromChat);
  document.getElementById('btn-chat-back-inbox')?.addEventListener('click', goBackFromChat);

  const btnChatOpenInfo = document.getElementById('btn-chat-open-info');
  const btnChatToggleInfo = document.getElementById('btn-chat-toggle-info');
  const btnChatBackFromInfo = document.getElementById('btn-chat-back-from-info');
  const chatTabletScrim = document.getElementById('chat-tablet-scrim');

  btnChatOpenInfo?.addEventListener('click', () => {
    if (window.innerWidth <= 1024 && currentConv) setChatMobileView('info');
  });
  btnChatToggleInfo?.addEventListener('click', () => {
    if (!currentConv) return;
    if (window.innerWidth <= 767) {
      openCurrentSellerTelegram();
      return;
    }
    const current = chatShell ? chatShell.getAttribute('data-mobile-view') : 'chat';
    setChatMobileView(current === 'info' ? 'chat' : 'info');
  });
  btnChatBackFromInfo?.addEventListener('click', () => setChatMobileView('chat'));
  chatTabletScrim?.addEventListener('click', () => setChatMobileView('chat'));

  chatInboxSearch?.addEventListener('input', () => renderConversations());

  document.querySelectorAll('.chat-accordion-trigger').forEach((btn) => {
    btn.addEventListener('click', () => {
      const acc = btn.closest('.chat-accordion');
      acc?.classList.toggle('is-open');
    });
  });

  btnViewAllMedia?.addEventListener('click', () => {
    showAllMediaFlag = !showAllMediaFlag;
    renderChatInfoPanel();
  });

  document.getElementById('btn-close-chat-lightbox')?.addEventListener('click', () => {
    chatLightbox?.classList.remove('is-open');
  });
  chatLightbox?.addEventListener('click', (e) => {
    if (e.target === chatLightbox) chatLightbox.classList.remove('is-open');
  });

  const btnChatMoreMenu = document.getElementById('btn-chat-more-menu');
  if (btnChatMoreMenu && chatMenuDropdown) {
    btnChatMoreMenu.addEventListener('click', (e) => {
      e.stopPropagation();
      chatMenuDropdown.classList.toggle('is-open');
    });
    document.addEventListener('click', (e) => {
      const target = e.target as Node | null;
      if (target && !chatMenuDropdown.contains(target) && target !== btnChatMoreMenu) {
        chatMenuDropdown.classList.remove('is-open');
      }
    });
  }

  function togglePinCurrentConv(): void {
    if (!requireAuthentication(openInboxModal)) return;
    if (!currentConv) return;
    currentConv.pinned = !currentConv.pinned;
    renderConversations();
    renderChatInfoPanel();
    if (isApiConfigured()) {
      void messagingService.togglePinConversation(currentConv.id, currentConv.pinned).catch(() => {});
    }
    showChatToast(currentConv.pinned ? 'Conversation pinned to top' : 'Conversation unpinned');
  }

  function openCurrentListingDetails(): void {
    const targetId = currentConv?.listingId || options.getSelectedListing()?.id;
    if (targetId) {
      closeChatModal();
      options.openItemDetails(targetId);
    } else {
      showChatToast('Listing details unavailable');
    }
  }

  function openCurrentSellerTelegram(): void {
    const telegram = currentConv?.sellerTelegram;
    if (telegram) {
      window.open(`https://t.me/${encodeURIComponent(telegram)}`, '_blank', 'noopener,noreferrer');
    } else {
      showChatToast('This seller has not linked a Telegram account yet.');
    }
  }

  const reportingConversations = new Set<string>();
  async function reportCurrentSeller(): Promise<void> {
    if (!requireAuthentication(openInboxModal)) return;
    chatMenuDropdown?.classList.remove('is-open');
    const conversation = currentConv;
    if (!conversation || reportingConversations.has(conversation.id)) return;
    reportingConversations.add(conversation.id);
    try {
      const report = await messagingService.reportConversation(conversation.id);
      showChatToast(report.duplicate ? 'This report is already awaiting review.' : `Reported ${conversation.seller} to Campus Safety`);
    } catch {
      showToast('Could not submit your report. Please try again.', 'error');
    } finally { reportingConversations.delete(conversation.id); }
  }

  document.getElementById('btn-chat-pin')?.addEventListener('click', togglePinCurrentConv);
  document.getElementById('chat-menu-pin')?.addEventListener('click', () => {
    chatMenuDropdown?.classList.remove('is-open');
    togglePinCurrentConv();
  });
  document.getElementById('btn-chat-details')?.addEventListener('click', openCurrentListingDetails);
  document.getElementById('chat-menu-view-listing')?.addEventListener('click', () => {
    chatMenuDropdown?.classList.remove('is-open');
    openCurrentListingDetails();
  });
  document.getElementById('chat-menu-clear')?.addEventListener('click', () => {
    chatMenuDropdown?.classList.remove('is-open');
    clearCurrentChat();
  });
  document.getElementById('chat-menu-delete')?.addEventListener('click', () => {
    chatMenuDropdown?.classList.remove('is-open');
    if (currentConv) deleteConversationById(currentConv.id);
  });
  document.getElementById('btn-chat-delete')?.addEventListener('click', () => {
    if (currentConv) deleteConversationById(currentConv.id);
  });
  document.getElementById('btn-chat-flag')?.addEventListener('click', reportCurrentSeller);
  document.getElementById('btn-report-chat')?.addEventListener('click', reportCurrentSeller);
  document.getElementById('btn-chat-trust')?.addEventListener('click', () => {
    openCurrentSellerTelegram();
  });

  document.getElementById('btn-chat-strip-view')?.addEventListener('click', (e) => {
    e.stopPropagation();
    openCurrentListingDetails();
  });
  document.getElementById('chat-listing-strip')?.addEventListener('click', () => openCurrentListingDetails());

  if (btnChatPlus && chatAttachPopover) {
    btnChatPlus.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = chatAttachPopover.classList.toggle('is-open');
      btnChatPlus.classList.toggle('is-active', isOpen);
    });
    document.addEventListener('click', (e) => {
      const target = e.target as Node | null;
      if (target && !chatAttachPopover.contains(target) && target !== btnChatPlus) {
        chatAttachPopover.classList.remove('is-open');
        btnChatPlus.classList.remove('is-active');
      }
    });
  }

  document.getElementById('btn-chat-photo-direct')?.addEventListener('click', () => chatPhotoInput?.click());

  const btnChatUploadPhoto = document.getElementById('btn-chat-upload-photo');
  if (btnChatUploadPhoto && chatPhotoInput) {
    btnChatUploadPhoto.addEventListener('click', () => chatPhotoInput.click());
    chatPhotoInput.addEventListener('change', async (e) => {
      if (!requireAuthentication(openInboxModal, 'Please sign in to send a photo.')) return;
      const input = e.target as HTMLInputElement;
      const file = input.files?.[0];
      if (!file || !currentConv) return;
      const conversationId = currentConv.id;
      try {
        const compressed = await compressImageFile(file, { maxDimension: 1280, quality: 0.82 });
        const imageUrl = isApiConfigured()
          ? await uploadOptimizedImage(compressed, 'chat')
          : compressed.dataUrl;
        if (!currentConv || currentConv.id !== conversationId) return;
        const nowStr = getFormattedNow();
        const newMsg: ChatMessage = { id: 'm-' + Date.now(), in: false, time: nowStr, img: imageUrl, text: file.name };
        currentConv.messages.push(newMsg);
        currentConv.lastTime = nowStr;
        if (!currentConv.sharedMedia) currentConv.sharedMedia = [];
        currentConv.sharedMedia.unshift(imageUrl);
        renderConversations();
        appendMessageToThread(newMsg);
        renderChatInfoPanel();

        if (isApiConfigured()) {
          const persisted = await messagingService.sendMessage(conversationId, { text: file.name, img: imageUrl });
          if (persisted && currentConv?.id === conversationId) {
            const optimisticIndex = currentConv.messages.findIndex((message) => message.id === newMsg.id);
            if (optimisticIndex >= 0) currentConv.messages[optimisticIndex] = persisted;
          }
        }
      } catch (error) {
        showChatToast(error instanceof Error ? error.message : 'Could not send this photo. Please try again.');
      }
      chatPhotoInput.value = '';
      chatAttachPopover?.classList.remove('is-open');
      btnChatPlus?.classList.remove('is-active');
    });
  }

  let chatFeedbackTimer: number | null = null;

  function setChatSendFeedback(message: string, variant: 'success' | 'error' | null): void {
    window.clearTimeout(chatFeedbackTimer ?? undefined);
    let el = document.getElementById('chat-send-feedback');
    if (!variant || !message) {
      if (el) el.style.display = 'none';
      return;
    }
    if (!el && chatComposerWrap) {
      el = document.createElement('div');
      el.id = 'chat-send-feedback';
      el.setAttribute('role', variant === 'error' ? 'alert' : 'status');
      el.setAttribute('aria-live', 'polite');
      // Place feedback below the composer form so it never covers or pushes over messages
      chatComposerWrap.appendChild(el);
    }
    if (!el) return;
    el.textContent = message;
    el.style.cssText = [
      'display:block',
      'margin:6px 0 0',
      'padding:4px 10px',
      'border-radius:6px',
      'font-size:12px',
      'font-weight:600',
      variant === 'success'
        ? 'background:rgba(16,185,129,0.14);color:#34D399;border:1px solid rgba(52,211,153,0.3);'
        : 'background:rgba(244,63,94,0.18);color:#FDA4AF;border:1px solid rgba(251,113,133,0.4);',
    ].join(';');

    if (chatThread) {
      chatThread.scrollTop = chatThread.scrollHeight;
    }

    if (variant === 'success') {
      chatFeedbackTimer = window.setTimeout(() => {
        if (el) el.style.display = 'none';
      }, 2500);
    }
  }

  modalMsg?.addEventListener('tradex:resume', () => {
    setChatSendFeedback('', null);
    syncChatMobileViewport();
  });

  async function sendMessageText(
    text: string,
    meetupDetails?: CampusMeetupSpot,
    idempotencyKey?: string
  ): Promise<boolean> {
    if (!text || !currentConv) return false;
    if (!requireAuthentication(openInboxModal, 'Please sign in to send your message.')) return false;
    const convId = currentConv.id;
    try {
      const sentMsg = await chatService.sendMessage(convId, { text, meetupDetails, idempotencyKey });
      if (sentMsg && currentConv && currentConv.id === convId) {
        const alreadyExists = currentConv.messages.some((m) => m.id === sentMsg.id);
        if (!alreadyExists) {
          currentConv.messages.push(sentMsg);
          currentConv.lastTime = sentMsg.time;
          appendMessageToThread(sentMsg);
          renderConversations();
        }
      }
      setChatSendFeedback('Message sent', 'success');
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to send message. Please try again.';
      setChatSendFeedback(msg, 'error');
      return false;
    }
  }

  // Subscribe to real-time chat service events
  chatService.onMessage((msg, convId) => {
    if (deletedMessageIds.has(msg.id)) return;
    const convTarget = activeConversations.find((c) => c.id === convId);
    if (!convTarget) {
      if (isApiConfigured() && authService.getCurrentUser()) {
        refreshRemoteConversations();
      }
      return;
    }

    const existingIndex = convTarget.messages.findIndex((m) => m.id === msg.id);
    if (msg.edited && existingIndex >= 0) {
      convTarget.messages[existingIndex] = { ...convTarget.messages[existingIndex], ...msg };
      if (currentConv?.id === convId) renderChatMessages();
      renderConversations();
      return;
    }
    const alreadyExists = existingIndex >= 0;
    // Photo sends are rendered optimistically before the API responds. The
    // realtime echo can arrive first with the persisted message id, so match
    // that echo to the pending photo instead of appending a second bubble.
    if (!alreadyExists && !msg.in && msg.img) {
      for (let index = convTarget.messages.length - 1; index >= 0; index -= 1) {
        const pending = convTarget.messages[index];
        if (pending.id.startsWith('m-') && !pending.in && pending.img === msg.img && pending.text === msg.text) {
          convTarget.messages[index] = msg;
          if (currentConv?.id === convId) renderChatMessages();
          renderConversations();
          return;
        }
      }
    }
    if (!alreadyExists) {
      convTarget.messages.push(msg);
      convTarget.lastTime = msg.time;
      if (msg.in) convTarget.unreadCount = (convTarget.unreadCount ?? 0) + 1;
      renderConversations();
      if (currentConv && currentConv.id === convId) {
        appendMessageToThread(msg);
        if (msg.in && readingConversation()) {
          void messagingService.markRead(convId).catch(() => {});
        }
      }
    }
  });

  chatService.onConversationRead(({ conversationId, messageIds = [] }) => {
    const conv = activeConversations.find((item) => item.id === conversationId);
    if (!conv) return;
    const ids = new Set(messageIds);
    conv.messages.forEach((message) => { if (ids.has(message.id)) message.read = true; });
    if (currentConv?.id === conversationId) renderChatMessages();
    renderConversations();
  });

  chatService.onTyping(({ conversationId, sender, isTyping }) => {
    if (currentConv && currentConv.id === conversationId && chatTypingIndicator) {
      if (isTyping) {
        if (chatTypingName) chatTypingName.textContent = sender;
        chatTypingIndicator.style.display = 'flex';
        if (typeof chatThread?.scrollTo === 'function') {
          chatThread.scrollTo({ top: chatThread.scrollHeight, behavior: 'smooth' });
        } else if (chatThread) {
          chatThread.scrollTop = chatThread.scrollHeight;
        }
      } else {
        chatTypingIndicator.style.display = 'none';
      }
    }
  });

  // Meetup Spots Picker Logic
  function renderMeetupSpots(): void {
    if (!chatMeetupSpotsList) return;
    chatMeetupSpotsList.innerHTML = CAMPUS_MEETUP_SPOTS.map(
      (s) => `
      <div class="chat-meetup-spot-card" data-spot-id="${s.id}">
        <div class="chat-meetup-spot-name">📍 ${escapeHtml(s.name)}</div>
        <div class="chat-meetup-spot-rating">🛡️ ${escapeHtml(s.safetyRating)}</div>
        <div class="chat-meetup-spot-desc">${escapeHtml(s.description)} (${escapeHtml(s.landmark)})</div>
      </div>
    `
    ).join('');
  }

  renderMeetupSpots();

  btnChatMeetupSpots?.addEventListener('click', () => {
    chatAttachPopover?.classList.remove('is-open');
    btnChatPlus?.classList.remove('is-active');
    chatMeetupPopover?.style.setProperty('display', 'block');
  });

  btnCloseMeetupPicker?.addEventListener('click', () => {
    chatMeetupPopover?.style.setProperty('display', 'none');
  });

  chatMeetupSpotsList?.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    const card = target?.closest<HTMLElement>('.chat-meetup-spot-card');
    if (!card) return;

    const spotId = card.getAttribute('data-spot-id');
    const spot = CAMPUS_MEETUP_SPOTS.find((s) => s.id === spotId);
    if (!spot) return;

    chatMeetupPopover?.style.setProperty('display', 'none');
    sendMessageText(`📍 Proposed Safe Campus Exchange: ${spot.name}. Let me know if this location works for you!`, spot);
  });

  document.querySelectorAll('[data-quick-msg]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const qm = btn.getAttribute('data-quick-msg');
      chatAttachPopover?.classList.remove('is-open');
      btnChatPlus?.classList.remove('is-active');
      if (qm && chatMsgInput) {
        chatMsgInput.value = qm;
        chatMsgInput.focus();
      }
    });
  });

  let isSendingMessage = false;
  let pendingMessageKey: string | null = null;

  function generateChatIdempotencyKey(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `msg-${crypto.randomUUID()}`;
    }
    return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }

  chatMsgInput?.addEventListener('keydown', (e) => {
    const keyEvent = e as KeyboardEvent;
    if (keyEvent.key === 'Enter' && !keyEvent.shiftKey && !keyEvent.isComposing) {
      keyEvent.preventDefault();
      formSendMessage?.requestSubmit();
    }
  });

  chatMsgInput?.addEventListener('input', () => {
    // Rotate idempotency key if user edits message text after a failed attempt
    pendingMessageKey = null;
    setChatSendFeedback('', null);
  });

  formSendMessage?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!chatMsgInput || isSendingMessage) return;
    const text = chatMsgInput.value.trim();
    if (!text) return;

    if (!pendingMessageKey) {
      pendingMessageKey = generateChatIdempotencyKey();
    }

    const sendBtn = formSendMessage.querySelector<HTMLButtonElement>('button[type="submit"]');
    const sendBtnLabel = sendBtn?.querySelector('span') || sendBtn;
    const originalLabel = sendBtnLabel?.textContent || 'Send';

    isSendingMessage = true;
    if (sendBtn) sendBtn.disabled = true;
    if (sendBtnLabel) sendBtnLabel.textContent = 'Sending…';
    setChatSendFeedback('', null);

    try {
      const sent = await sendMessageText(text, undefined, pendingMessageKey);
      if (sent) {
        chatMsgInput.value = '';
        pendingMessageKey = null;
        chatAttachPopover?.classList.remove('is-open');
        btnChatPlus?.classList.remove('is-active');
      }
    } finally {
      isSendingMessage = false;
      if (sendBtn) sendBtn.disabled = false;
      if (sendBtnLabel) sendBtnLabel.textContent = originalLabel;
    }
  });

  // Global window exposure for triggers
  (window as unknown as { openInboxModal: () => void }).openInboxModal = openInboxModal;

  const refreshRemoteConversations = (reloadMessages = true) => {
    if (!isApiConfigured()) return;
    if (!authService.isAuthenticated() || !authService.getCurrentUser()) {
      conversationToRestore = currentConv?.id ?? conversationToRestore;
      activeConversations = [];
      currentConv = null;
      renderConversations();
      renderChatMessages();
      renderChatInfoPanel();
      return;
    }
    const revision = historyRevision;
    const version = ++conversationRefreshVersion;
    const userId = authService.getCurrentUser()?.id;
    void messagingService
      .fetchConversations()
      .then((remoteConvs) => {
        if (version !== conversationRefreshVersion || revision !== historyRevision || authService.getCurrentUser()?.id !== userId) return;
        if (remoteConvs) {
          remoteConvs.forEach(conv => {
            const previous = activeConversations.find(item => item.id === conv.id);
            if (previous && !reloadMessages) conv.messages = previous.messages;
            conv.messages = conv.messages.filter(message => !deletedMessageIds.has(message.id));
          });
          const prevActiveId = conversationToRestore ?? currentConv?.id;
          conversationToRestore = undefined;
          activeConversations = remoteConvs;
          currentConv =
            (prevActiveId ? activeConversations.find((c) => c.id === prevActiveId) : null) ||
            activeConversations[0] ||
            null;
          remoteConvs.forEach((c) => chatService.subscribeConversation(c.id));
          renderConversations();
          renderChatMessages();
          renderChatInfoPanel();
          if (currentConv && reloadMessages) {
            void loadConversationMessages(currentConv.id);
          }
        }
      })
      .catch(() => {});
  };

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && currentConv && modalMsg?.classList.contains('is-open')) void loadConversationMessages(currentConv.id);
  });
  chatService.onHistoryChange(applyHistoryChange);
  let connectionInterrupted = false;
  chatService.onConnectionChange(status => {
    if (status !== 'connected') connectionInterrupted = true;
    else if (connectionInterrupted) {
      connectionInterrupted = false;
      historyRevision++;
      deletedMessageIds.clear();
      refreshRemoteConversations();
    }
  });
  refreshRemoteConversations();
  let sessionUserId = authService.getCurrentUser()?.id;
  authService.subscribe(() => {
    const userId = authService.getCurrentUser()?.id;
    if (userId !== sessionUserId) {
      historyRevision++;
      deletedMessageIds.clear();
      sessionUserId = userId;
    }
    refreshRemoteConversations();
  });

  return {
    openChatForListing,
    openInboxModal,
    closeChatModal,
    modalMsg,
  };
}
