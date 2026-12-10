export type ToastVariant = 'success' | 'error' | 'warning' | 'info' | 'loading';

export interface ToastOptions {
  id?: string;
  durationMs?: number;
  action?: { label: string; onClick: () => void };
}

const TOAST_CONTAINER_ID = 'tradex-toast-container';

interface ToastEntry {
  element: HTMLElement;
  duration: number | null;
  timer?: number;
  remaining: number;
  startedAt: number;
}

const toastEntries = new Map<string, ToastEntry>();
let activeToastId: string | null = null;
let releaseLayout: (() => void) | undefined;

function ensureToastContainer(): HTMLElement {
  let container = document.getElementById(TOAST_CONTAINER_ID);
  if (!container) {
    // A new document/body (including tests and page navigation) starts a new queue.
    releaseLayout?.();
    toastEntries.forEach(entry => window.clearTimeout(entry.timer));
    toastEntries.clear();
    activeToastId = null;
    container = document.createElement('div');
    container.id = TOAST_CONTAINER_ID;
    container.setAttribute('aria-label', 'Notifications');
    container.setAttribute('aria-live', 'polite');
    container.setAttribute('aria-atomic', 'false');
    document.body.appendChild(container);

    const updateLayout = () => {
      const viewport = window.visualViewport;
      const offset = viewport?.offsetTop ?? 0;
      const height = viewport?.height ?? window.innerHeight;
      const railHeight = container!.hidden ? 0 : Math.ceil(container!.getBoundingClientRect().height);
      const root = document.documentElement;
      root.style.setProperty('--toast-space', `${railHeight}px`);
      root.style.setProperty('--toast-viewport-top', `${offset}px`);
      root.style.setProperty('--toast-viewport-height', `${height}px`);
    };
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateLayout) : null;
    observer?.observe(container);
    window.addEventListener('resize', updateLayout);
    window.visualViewport?.addEventListener('resize', updateLayout);
    window.visualViewport?.addEventListener('scroll', updateLayout);
    releaseLayout = () => {
      observer?.disconnect();
      window.removeEventListener('resize', updateLayout);
      window.visualViewport?.removeEventListener('resize', updateLayout);
      window.visualViewport?.removeEventListener('scroll', updateLayout);
    };
    container.addEventListener('toast-layout', updateLayout);
  }
  return container;
}

function pauseToast(entry: ToastEntry): void {
  if (entry.timer === undefined) return;
  window.clearTimeout(entry.timer);
  entry.timer = undefined;
  entry.remaining = Math.max(0, entry.remaining - (Date.now() - entry.startedAt));
}

function resumeToast(entry: ToastEntry): void {
  if (entry.duration === null || entry.timer !== undefined || entry.element.hidden) return;
  entry.startedAt = Date.now();
  entry.timer = window.setTimeout(() => dismissToast(entry.element.id), entry.remaining);
}

function advanceToastQueue(): void {
  const container = document.getElementById(TOAST_CONTAINER_ID);
  if (!container) return;
  if (!activeToastId) {
    const next = toastEntries.entries().next().value;
    if (next) {
      const [id, entry] = next;
      activeToastId = id;
      entry.element.hidden = false;
      entry.element.setAttribute('role', entry.element.classList.contains('is-error') ? 'alert' : 'status');
      resumeToast(entry);
    }
  }
  container.hidden = !activeToastId;
  document.documentElement.classList.toggle('has-toast', Boolean(activeToastId));
  container.dispatchEvent(new Event('toast-layout'));
}

function getVariantStyles(variant: ToastVariant): { border: string; iconSvg: string } {
  switch (variant) {
    case 'success':
      return {
        border: '#10B981',
        iconSvg:
          '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>',
      };
    case 'error':
      return {
        border: '#FB7185',
        iconSvg:
          '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>',
      };
    case 'warning':
      return {
        border: '#FBBF24',
        iconSvg:
          '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>',
      };
    case 'loading':
      return {
        border: '#34D399',
        iconSvg:
          '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.219-8.56"></path></svg>',
      };
    case 'info':
    default:
      return {
        border: '#38BDF8',
        iconSvg:
          '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>',
      };
  }
}

export function dismissToast(id: string): void {
  const entry = toastEntries.get(id);
  if (!entry) return;
  window.clearTimeout(entry.timer);
  entry.element.hidden = true;
  entry.element.remove();
  toastEntries.delete(id);
  if (activeToastId === id) activeToastId = null;
  advanceToastQueue();
}

export function showToast(
  message: string,
  variant: ToastVariant = 'info',
  options: ToastOptions = {}
): string {
  if (typeof document === 'undefined') return '';
  const container = ensureToastContainer();
  const id = options.id || `tradex-toast-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const previous = toastEntries.get(id);
  const wasActive = activeToastId === id;
  if (previous) {
    window.clearTimeout(previous.timer);
    previous.element.hidden = true;
    previous.element.remove();
  }

  const { border, iconSvg } = getVariantStyles(variant);
  const toast = document.createElement('div');
  toast.id = id;
  toast.className = `tradex-toast is-${variant}`;
  toast.style.setProperty('--toast-accent', border);
  toast.hidden = true;

  const iconWrap = document.createElement('span');
  iconWrap.className = 'tradex-toast-icon';
  iconWrap.innerHTML = iconSvg;
  const textEl = document.createElement('span');
  textEl.className = 'tradex-toast-message';
  textEl.textContent = message;
  toast.append(iconWrap, textEl);

  if (options.action) {
    const action = document.createElement('button');
    action.type = 'button';
    action.className = 'tradex-toast-action';
    action.textContent = options.action.label;
    action.addEventListener('click', () => {
      dismissToast(id);
      options.action?.onClick();
    });
    toast.appendChild(action);
  }
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'tradex-toast-close';
  closeBtn.setAttribute('aria-label', 'Dismiss notification');
  closeBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6"/></svg>';
  closeBtn.addEventListener('click', () => dismissToast(id));
  toast.appendChild(closeBtn);
  container.appendChild(toast);

  const readingTime = Math.max(variant === 'error' || options.action ? 6000 : 3800, Math.min(12000, message.length * 45));
  const duration = variant === 'loading' ? null : Math.max(1000, options.durationMs ?? readingTime);
  const entry: ToastEntry = { element: toast, duration, remaining: duration ?? 0, startedAt: 0 };
  toastEntries.set(id, entry);
  toast.addEventListener('pointerenter', () => pauseToast(entry));
  toast.addEventListener('pointerleave', () => {
    if (!toast.contains(document.activeElement)) resumeToast(entry);
  });
  toast.addEventListener('focusin', () => pauseToast(entry));
  toast.addEventListener('focusout', (event) => {
    if (!toast.contains(event.relatedTarget as Node | null) && !toast.matches(':hover')) resumeToast(entry);
  });
  if (wasActive) activeToastId = null;
  // An update to an active loading/status toast keeps its place in the queue.
  advanceToastQueue();
  return id;
}

export interface ConfirmDialogOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

export function showConfirmDialog(options: ConfirmDialogOptions): Promise<boolean> {
  if (typeof document === 'undefined') return Promise.resolve(false);

  return new Promise((resolve) => {
    const existing = document.getElementById('tradex-confirm-backdrop');
    if (existing) existing.remove();

    const backdrop = document.createElement('div');
    backdrop.id = 'tradex-confirm-backdrop';
    backdrop.setAttribute('role', 'alertdialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-labelledby', 'tradex-confirm-title');
    backdrop.style.cssText = [
      'position:fixed',
      'inset:0',
      'z-index:10070',
      'background:rgba(9,13,22,0.65)',
      'display:flex',
      'align-items:center',
      'justify-content:center',
      'padding:16px',
    ].join(';');

    const card = document.createElement('div');
    card.style.cssText = [
      'width:min(420px, 100%)',
      'background:#FFFFFF',
      'color:#0F172A',
      'border-radius:16px',
      'padding:22px',
      'box-shadow:0 24px 48px rgba(0,0,0,0.28)',
      'border:1px solid #E2E8F0',
    ].join(';');

    const titleEl = document.createElement('h3');
    titleEl.id = 'tradex-confirm-title';
    titleEl.textContent = options.title;
    titleEl.style.cssText = 'margin:0 0 8px;font-size:17px;font-weight:700;color:#0F172A;';

    const msgEl = document.createElement('p');
    msgEl.textContent = options.message;
    msgEl.style.cssText = 'margin:0 0 18px;font-size:14px;line-height:1.5;color:#475569;';

    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;justify-content:flex-end;gap:10px;';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.id = 'tradex-confirm-cancel';
    cancelBtn.textContent = options.cancelLabel || 'Cancel';
    cancelBtn.style.cssText = [
      'min-height:40px',
      'padding:0 16px',
      'border-radius:10px',
      'border:1px solid #CBD5E1',
      'background:#F8FAFC',
      'color:#334155',
      'font-size:13.5px',
      'font-weight:600',
      'cursor:pointer',
    ].join(';');

    const okBtn = document.createElement('button');
    okBtn.type = 'button';
    okBtn.id = 'tradex-confirm-ok';
    okBtn.textContent = options.confirmLabel || 'Confirm';
    okBtn.style.cssText = [
      'min-height:40px',
      'padding:0 16px',
      'border-radius:10px',
      'border:none',
      `background:${options.danger ? '#BE123C' : '#047857'}`,
      'color:#FFFFFF',
      'font-size:13.5px',
      'font-weight:600',
      'cursor:pointer',
    ].join(';');

    const cleanup = (result: boolean) => {
      document.removeEventListener('keydown', onKeyDown);
      backdrop.remove();
      resolve(result);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cleanup(false);
    };

    cancelBtn.addEventListener('click', () => cleanup(false));
    okBtn.addEventListener('click', () => cleanup(true));
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) cleanup(false);
    });
    document.addEventListener('keydown', onKeyDown);

    actions.appendChild(cancelBtn);
    actions.appendChild(okBtn);
    card.appendChild(titleEl);
    card.appendChild(msgEl);
    card.appendChild(actions);
    backdrop.appendChild(card);
    document.body.appendChild(backdrop);
    okBtn.focus();
  });
}

export function showPromptDialog(options: {
  title: string;
  message: string;
  placeholder?: string;
  confirmLabel?: string;
}): Promise<string | null> {
  if (typeof document === 'undefined') return Promise.resolve(null);

  return new Promise((resolve) => {
    const existing = document.getElementById('tradex-confirm-backdrop');
    if (existing) existing.remove();

    const backdrop = document.createElement('div');
    backdrop.id = 'tradex-confirm-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.style.cssText = [
      'position:fixed',
      'inset:0',
      'z-index:10070',
      'background:rgba(9,13,22,0.65)',
      'display:flex',
      'align-items:center',
      'justify-content:center',
      'padding:16px',
    ].join(';');

    const card = document.createElement('div');
    card.style.cssText = [
      'width:min(420px, 100%)',
      'background:#FFFFFF',
      'color:#0F172A',
      'border-radius:16px',
      'padding:22px',
      'box-shadow:0 24px 48px rgba(0,0,0,0.28)',
      'border:1px solid #E2E8F0',
    ].join(';');

    const titleEl = document.createElement('h3');
    titleEl.textContent = options.title;
    titleEl.style.cssText = 'margin:0 0 8px;font-size:17px;font-weight:700;color:#0F172A;';

    const msgEl = document.createElement('p');
    msgEl.textContent = options.message;
    msgEl.style.cssText = 'margin:0 0 12px;font-size:13.5px;line-height:1.5;color:#475569;';

    const inputEl = document.createElement('input');
    inputEl.type = 'text';
    inputEl.placeholder = options.placeholder || '';
    inputEl.style.cssText = [
      'width:100%',
      'box-sizing:border-box',
      'padding:10px 12px',
      'border-radius:10px',
      'border:1px solid #CBD5E1',
      'font-size:14px',
      'margin-bottom:16px',
    ].join(';');

    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;justify-content:flex-end;gap:10px;';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.style.cssText =
      'min-height:40px;padding:0 16px;border-radius:10px;border:1px solid #CBD5E1;background:#F8FAFC;color:#334155;font-size:13.5px;font-weight:600;cursor:pointer;';

    const okBtn = document.createElement('button');
    okBtn.type = 'button';
    okBtn.textContent = options.confirmLabel || 'Submit';
    okBtn.style.cssText =
      'min-height:40px;padding:0 16px;border-radius:10px;border:none;background:#047857;color:#FFFFFF;font-size:13.5px;font-weight:600;cursor:pointer;';

    const cleanup = (val: string | null) => {
      document.removeEventListener('keydown', onKeyDown);
      backdrop.remove();
      resolve(val);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cleanup(null);
      if (e.key === 'Enter') cleanup(inputEl.value);
    };

    cancelBtn.addEventListener('click', () => cleanup(null));
    okBtn.addEventListener('click', () => cleanup(inputEl.value));
    document.addEventListener('keydown', onKeyDown);

    actions.appendChild(cancelBtn);
    actions.appendChild(okBtn);
    card.appendChild(titleEl);
    card.appendChild(msgEl);
    card.appendChild(inputEl);
    card.appendChild(actions);
    backdrop.appendChild(card);
    document.body.appendChild(backdrop);
    inputEl.focus();
  });
}
