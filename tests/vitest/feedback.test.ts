// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dismissToast, showToast } from '../../src/utils/feedback';

function visibleToasts() {
  return [...document.querySelectorAll<HTMLElement>('.tradex-toast')].filter(el => !el.hidden);
}

describe('Global action notifications', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
  });
  afterEach(() => {
    document.querySelectorAll<HTMLElement>('.tradex-toast').forEach(el => dismissToast(el.id));
    vi.useRealTimers();
  });

  it('queues bursts without stacking over controls and gives each message its full reading time', () => {
    showToast('Login successful', 'success', { durationMs: 1000 });
    showToast('Listing published', 'success', { durationMs: 1000 });
    showToast('Message sent', 'success', { durationMs: 1000 });
    expect(visibleToasts()).toHaveLength(1);
    vi.advanceTimersByTime(1000);
    expect(visibleToasts()[0].textContent).toContain('Listing published');
    vi.advanceTimersByTime(999);
    expect(visibleToasts()[0].textContent).toContain('Listing published');
    vi.advanceTimersByTime(1001);
    expect(visibleToasts()).toHaveLength(0);
  });

  it('replacing a loading notification cancels its old timer', () => {
    showToast('Posting', 'loading', { id: 'post' });
    showToast('Published', 'success', { id: 'post', durationMs: 1000 });
    vi.advanceTimersByTime(500);
    showToast('Updated', 'success', { id: 'post', durationMs: 2000 });
    vi.advanceTimersByTime(500);
    expect(document.getElementById('post')?.textContent).toContain('Updated');
    vi.advanceTimersByTime(1500);
    expect(document.getElementById('post')).toBeNull();
  });
});

describe('Toast actions and reserved layout', () => {
  beforeEach(() => { vi.useFakeTimers(); document.body.innerHTML = ''; });
  afterEach(() => {
    document.querySelectorAll<HTMLElement>('.tradex-toast').forEach(el => dismissToast(el.id));
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('preserves independent Undo callbacks when actions arrive together', () => {
    const undoMessage = vi.fn();
    const undoConversation = vi.fn();
    showToast('Message deleted', 'info', { action: { label: 'Undo', onClick: undoMessage } });
    showToast('Conversation deleted', 'info', { action: { label: 'Undo', onClick: undoConversation } });
    visibleToasts()[0].querySelector<HTMLButtonElement>('.tradex-toast-action')!.click();
    expect(undoMessage).toHaveBeenCalledOnce();
    expect(undoConversation).not.toHaveBeenCalled();
    visibleToasts()[0].querySelector<HTMLButtonElement>('.tradex-toast-action')!.click();
    expect(undoConversation).toHaveBeenCalledOnce();
    expect(document.documentElement.classList.contains('has-toast')).toBe(false);
  });

  it('pauses the timeout while a notification is being read or used', () => {
    showToast('Check your account details', 'error', { durationMs: 2000 });
    const toast = visibleToasts()[0];
    vi.advanceTimersByTime(1000);
    toast.dispatchEvent(new Event('pointerenter'));
    vi.advanceTimersByTime(10000);
    expect(toast.isConnected).toBe(true);
    toast.dispatchEvent(new Event('pointerleave'));
    vi.advanceTimersByTime(1000);
    expect(toast.isConnected).toBe(false);
  });

  it('reserves the measured rail height, updates on resize, and releases space on dismissal', () => {
    let height = 60;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return { height: this.id === 'tradex-toast-container' ? height : 0 } as DOMRect;
    });
    const id = showToast('Unable to publish. Please try again.', 'error');
    expect(document.documentElement.style.getPropertyValue('--toast-space')).toBe('60px');
    height = 90;
    window.dispatchEvent(new Event('resize'));
    expect(document.documentElement.style.getPropertyValue('--toast-space')).toBe('90px');
    dismissToast(id);
    expect(document.documentElement.style.getPropertyValue('--toast-space')).toBe('0px');
  });
});
