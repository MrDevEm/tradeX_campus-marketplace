export type ToastVariant = 'success' | 'error' | 'warning' | 'info' | 'loading';

export interface ToastOptions {
  id?: string;
  durationMs?: number;
}

const TOAST_CONTAINER_ID = 'tradex-toast-container';

function ensureToastContainer(): HTMLElement {
  let container = document.getElementById(TOAST_CONTAINER_ID);
  if (!container) {
    container = document.createElement('div');
    container.id = TOAST_CONTAINER_ID;
    container.setAttribute('aria-live', 'polite');
    container.setAttribute('aria-atomic', 'false');
    container.style.cssText = [
      'position:fixed',
      'top:16px',
      'right:16px',
      'z-index:10060',
      'display:flex',
      'flex-direction:column',
      'gap:8px',
      'max-width:min(400px, calc(100vw - 32px))',
      'width:max-content',
      'pointer-events:none',
    ].join(';');
    document.body.appendChild(container);
  }
  return container;
}

function getVariantStyles(variant: ToastVariant): { bg: string; border: string; iconSvg: string } {
  switch (variant) {
    case 'success':
      return {
        bg: '#047857',
        border: '#10B981',
        iconSvg:
          '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>',
      };
    case 'error':
      return {
        bg: '#9F1239',
        border: '#FB7185',
        iconSvg:
          '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>',
      };
    case 'warning':
      return {
        bg: '#92400E',
        border: '#FBBF24',
        iconSvg:
          '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>',
      };
    case 'loading':
      return {
        bg: '#0F172A',
        border: '#34D399',
        iconSvg:
          '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.219-8.56"></path></svg>',
      };
    case 'info':
    default:
      return {
        bg: '#0F172A',
        border: '#38BDF8',
        iconSvg:
          '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>',
      };
  }
}

export function dismissToast(id: string): void {
  const el = document.getElementById(id);
  if (el) el.remove();
}

export function showToast(
  message: string,
  variant: ToastVariant = 'info',
  options: ToastOptions = {}
): string {
  if (typeof document === 'undefined') return '';
  const container = ensureToastContainer();
  const id = options.id || `tradex-toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  const existing = document.getElementById(id);
  if (existing) existing.remove();

  const { bg, border, iconSvg } = getVariantStyles(variant);
  const toast = document.createElement('div');
  toast.id = id;
  toast.className = `tradex-toast is-${variant}`;
  toast.setAttribute('role', variant === 'error' ? 'alert' : 'status');
  toast.style.cssText = [
    'pointer-events:auto',
    'display:flex',
    'align-items:center',
    'gap:10px',
    `background:${bg}`,
    'color:#FFFFFF',
    `border:1px solid ${border}`,
    'border-radius:12px',
    'padding:11px 14px',
    'font-size:13.5px',
    'font-weight:600',
    'line-height:1.4',
    'box-shadow:0 12px 30px rgba(0,0,0,0.24)',
    'max-width:100%',
    'box-sizing:border-box',
  ].join(';');

  const iconWrap = document.createElement('span');
  iconWrap.style.cssText = 'display:inline-flex;align-items:center;flex-shrink:0;';
  iconWrap.innerHTML = iconSvg;

  const textEl = document.createElement('span');
  textEl.className = 'tradex-toast-message';
  textEl.textContent = message;
  textEl.style.cssText = 'flex:1;min-width:0;word-break:break-word;';

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Dismiss notification');
  closeBtn.textContent = '×';
  closeBtn.style.cssText = [
    'background:transparent',
    'border:none',
    'color:rgba(255,255,255,0.85)',
    'font-size:18px',
    'line-height:1',
    'cursor:pointer',
    'padding:2px 4px',
    'min-width:28px',
    'min-height:28px',
    'flex-shrink:0',
  ].join(';');
  closeBtn.addEventListener('click', () => toast.remove());

  toast.appendChild(iconWrap);
  toast.appendChild(textEl);
  toast.appendChild(closeBtn);
  container.appendChild(toast);

  if (variant !== 'loading') {
    const duration = options.durationMs ?? (variant === 'error' ? 5000 : 3800);
    window.setTimeout(() => {
      toast.remove();
    }, duration);
  }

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
