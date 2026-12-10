import { authService } from '../services/api/auth.service';
import { dismissToast, showToast } from './feedback';

interface PendingAction {
  resume?: () => void;
  views: { element: HTMLElement; className: string }[];
  url: string;
  bodyOverflow: string;
  chatWasOpen: boolean;
}

let pendingAction: PendingAction | null = null;
let openLogin: (() => void) | undefined;
let dispose: (() => void) | undefined;

/** Uses the existing sign-in screen on both desktop and mobile. */
export function configureAuthenticationNavigation(showLogin: () => void): void {
  dispose?.();
  pendingAction = null;
  openLogin = showLogin;
  const onRequired = () => {
    authService.setCurrentUser(null);
    requestAuthentication();
  };
  window.addEventListener('tradex:authentication-required', onRequired);
  const modal = document.getElementById('modal-auth');
  const observer = new MutationObserver(() => {
    // Closing sign-in, including Back/Escape, cancels the deferred action.
    if (modal && !modal.classList.contains('is-open')) pendingAction = null;
  });
  if (modal) observer.observe(modal, { attributes: true, attributeFilter: ['class'] });
  dispose = () => {
    window.removeEventListener('tradex:authentication-required', onRequired);
    observer.disconnect();
  };
}

export function requestAuthentication(resume?: () => void, message = 'Please sign in to continue.'): void {
  const alreadyPending = Boolean(pendingAction);
  if (!pendingAction) {
    const views = [...document.querySelectorAll<HTMLElement>(
      '.modal-backdrop.is-open:not(#modal-auth), .dashboard-view-container.is-active, .admin-dashboard-container.is-active, .admin-dashboard-container.is-open'
    )].map(element => ({ element, className: element.classList.contains('is-open') ? 'is-open' : 'is-active' }));
    pendingAction = { resume, views, url: window.location.href, bodyOverflow: document.body.style.overflow, chatWasOpen: document.body.classList.contains('chat-modal-open') };
    document.body.style.overflow = '';
    document.body.classList.remove('chat-modal-open');
    views.forEach(({ element, className }) => element.classList.remove(className));
  } else if (resume) {
    pendingAction.resume = resume;
  }
  if (!alreadyPending) {
    if (openLogin) openLogin();
    else document.getElementById('modal-auth')?.classList.add('is-open');
  }
  showToast(message, 'info', { id: 'tradex-sign-in-required' });
}

export function requireAuthentication(resume: () => void, message?: string): boolean {
  if (authService.isAuthenticated()) return true;
  requestAuthentication(resume, message);
  return false;
}

/** Restores UI state only; expired requests are never automatically replayed. */
export function resumeAfterAuthentication(): boolean {
  if (!pendingAction || !authService.isAuthenticated()) return false;
  const action = pendingAction;
  pendingAction = null;
  dismissToast('tradex-sign-in-required');
  if (window.location.href !== action.url) window.history.replaceState(window.history.state, '', action.url);
  document.body.style.overflow = action.bodyOverflow;
  document.body.classList.toggle('chat-modal-open', action.chatWasOpen);
  action.views.forEach(({ element, className }) => {
    if (element.isConnected) {
      element.classList.add(className);
      element.dispatchEvent(new Event('tradex:resume'));
    }
  });
  action.resume?.();
  return true;
}
