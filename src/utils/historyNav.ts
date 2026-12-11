export interface HistoryManagedView {
  id: string;
  element: HTMLElement;
  activeClass: 'is-open' | 'is-active';
  onClose: () => void;
  externalHistory?: boolean;
}

/**
 * Coordinates Browser History (pushState/popstate) and left-to-right
 * touchscreen/touchpad swipe-back gestures across modals and overlays
 * without resetting unsaved form/draft state.
 */
export function initHistoryNavigation(views: HistoryManagedView[]): () => void {
  const activeViews = views.filter((v) => Boolean(v.element));
  const openStack: string[] = [];
  let isApplyingPopstate = false;
  let suppressNextPopstate = false;

  const prevOpenState = new Map<string, boolean>();
  activeViews.forEach((v) => {
    const isOpen = v.element.classList.contains(v.activeClass);
    prevOpenState.set(v.id, isOpen);
    if (isOpen) openStack.push(v.id);
  });

  function pushViewHistory(id: string): void {
    if (!openStack.includes(id)) {
      openStack.push(id);
    }
    try {
      window.history.pushState({ tradexView: id }, '', window.location.href);
    } catch {
      // Ignore history pushState errors in restricted contexts
    }
  }

  function removeFromStack(id: string): void {
    const idx = openStack.lastIndexOf(id);
    if (idx !== -1) openStack.splice(idx, 1);
  }

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type !== 'attributes' || m.attributeName !== 'class') continue;
      const target = m.target as HTMLElement;
      const view = activeViews.find((v) => v.element === target);
      if (!view) continue;

      const wasOpen = prevOpenState.get(view.id) ?? false;
      const isNowOpen = target.classList.contains(view.activeClass);
      if (wasOpen === isNowOpen) continue;

      prevOpenState.set(view.id, isNowOpen);

      if (isApplyingPopstate || view.externalHistory) continue;

      if (isNowOpen) {
        pushViewHistory(view.id);
      } else {
        removeFromStack(view.id);
        const currentState = window.history.state as { tradexView?: string } | null;
        if (currentState?.tradexView === view.id) {
          suppressNextPopstate = true;
          window.history.back();
        }
      }
    }
  });

  activeViews.forEach((v) => {
    observer.observe(v.element, { attributes: true, attributeFilter: ['class'] });
  });

  function closeTopmostOpenView(): boolean {
    const stackTopId = openStack[openStack.length - 1];
    const targetView =
      (stackTopId ? activeViews.find((v) => v.id === stackTopId && v.element.classList.contains(v.activeClass)) : undefined) ||
      [...activeViews].reverse().find((v) => v.element.classList.contains(v.activeClass));

    if (!targetView) return false;

    removeFromStack(targetView.id);
    prevOpenState.set(targetView.id, false);
    targetView.onClose();
    return true;
  }

  const onPopState = (event: PopStateEvent) => {
    if (suppressNextPopstate) {
      suppressNextPopstate = false;
      return;
    }

    const targetId = (event.state as { tradexView?: string } | null)?.tradexView;
    isApplyingPopstate = true;
    try {
      const openList = activeViews.filter((v) => !v.externalHistory && v.element.classList.contains(v.activeClass));
      if (openList.length > 0) {
        // Close any view above or different from targetId
        const toClose = [...openList].reverse().find((v) => v.id !== targetId);
        if (toClose) {
          removeFromStack(toClose.id);
          prevOpenState.set(toClose.id, false);
          toClose.onClose();
        }
      }
    } finally {
      isApplyingPopstate = false;
    }
  };

  window.addEventListener('popstate', onPopState);

  // Touchscreen left-to-right swipe-back gesture support
  let touchStartX = 0;
  let touchStartY = 0;
  let touchTracking = false;

  const onTouchStart = (e: TouchEvent) => {
    if (e.touches.length !== 1) {
      touchTracking = false;
      return;
    }
    const target = e.target;
    if (
      target instanceof Element &&
      target.closest('input, textarea, select, [contenteditable="true"], .categories-grid, #carousel-track, .listing-gallery, #modal-details-img')
    ) {
      touchTracking = false;
      return;
    }
    const touch = e.touches[0];
    const hasOpenOverlay = activeViews.some((v) => v.element.classList.contains(v.activeClass));
    // Allow edge swipes anywhere, or full-surface swipe inside an open overlay
    if (touch.clientX <= 48 || hasOpenOverlay) {
      touchStartX = touch.clientX;
      touchStartY = touch.clientY;
      touchTracking = true;
    } else {
      touchTracking = false;
    }
  };

  const onTouchEnd = (e: TouchEvent) => {
    if (!touchTracking || e.changedTouches.length === 0) return;
    touchTracking = false;

    const touch = e.changedTouches[0];
    const deltaX = touch.clientX - touchStartX;
    const deltaY = touch.clientY - touchStartY;

    // Left-to-right horizontal swipe threshold (>= 70px, clearly horizontal)
    if (deltaX >= 70 && Math.abs(deltaX) > Math.abs(deltaY) * 1.5) {
      const currentState = window.history.state as { tradexView?: string } | null;
      if (currentState?.tradexView) {
        window.history.back();
      } else {
        closeTopmostOpenView();
      }
    }
  };

  document.addEventListener('touchstart', onTouchStart, { passive: true });
  document.addEventListener('touchend', onTouchEnd, { passive: true });

  return () => {
    observer.disconnect();
    window.removeEventListener('popstate', onPopState);
    document.removeEventListener('touchstart', onTouchStart);
    document.removeEventListener('touchend', onTouchEnd);
  };
}
