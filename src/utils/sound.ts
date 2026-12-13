const NOTIF_SOUND_MUTED_KEY = 'tradex_notif_sound_muted';
const NOTIF_SOUND_VOLUME_KEY = 'tradex_notif_sound_volume';
const NOTIF_SOUND_PREFERENCES_KEY = 'tradex_notif_sound_preferences';

export type NotificationSoundCategory = 'messages' | 'listings' | 'account';
export type NotificationSoundPreferences = Record<NotificationSoundCategory, boolean>;

const DEFAULT_SOUND_PREFERENCES: NotificationSoundPreferences = {
  messages: true,
  listings: true,
  account: true,
};

type AudioContextConstructor = typeof AudioContext;

let sharedAudioCtx: AudioContext | null = null;
let unlockBound = false;
let soundUnlocked = false;

function getAudioContextConstructor(): AudioContextConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: AudioContextConstructor;
    webkitAudioContext?: AudioContextConstructor;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

function getOrCreateAudioContext(): AudioContext | null {
  const Ctor = getAudioContextConstructor();
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  return sharedAudioCtx;
}

/**
 * Unlocks the Web Audio API context on the first user gesture so incoming
 * WebSocket notifications can play audio without browser autoplay blocks.
 */
export function initNotificationSoundUnlock(): void {
  if (typeof document === 'undefined' || unlockBound) return;
  unlockBound = true;

  const unlock = () => {
    soundUnlocked = true;
    const ctx = getOrCreateAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  };

  document.addEventListener('pointerdown', unlock, { passive: true });
  document.addEventListener('keydown', unlock, { passive: true });
}

export function isNotificationSoundMuted(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(NOTIF_SOUND_MUTED_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setNotificationSoundMuted(muted: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(NOTIF_SOUND_MUTED_KEY, muted ? 'true' : 'false');
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function toggleNotificationSoundMuted(): boolean {
  const next = !isNotificationSoundMuted();
  setNotificationSoundMuted(next);
  return next;
}

export function getNotificationSoundVolume(): number {
  try {
    const stored = Number(localStorage.getItem(NOTIF_SOUND_VOLUME_KEY));
    return Number.isFinite(stored) ? Math.min(1, Math.max(0, stored)) : 0.65;
  } catch {
    return 0.65;
  }
}

export function setNotificationSoundVolume(volume: number): void {
  try {
    localStorage.setItem(NOTIF_SOUND_VOLUME_KEY, String(Math.min(1, Math.max(0, volume))));
  } catch {
    // Ignore storage quota errors
  }
}

export function getNotificationSoundPreferences(): NotificationSoundPreferences {
  try {
    const stored = JSON.parse(localStorage.getItem(NOTIF_SOUND_PREFERENCES_KEY) || '{}') as Partial<NotificationSoundPreferences>;
    return {
      messages: stored.messages !== false,
      listings: stored.listings !== false,
      account: stored.account !== false,
    };
  } catch {
    return { ...DEFAULT_SOUND_PREFERENCES };
  }
}

export function setNotificationSoundPreference(category: NotificationSoundCategory, enabled: boolean): void {
  const next = { ...getNotificationSoundPreferences(), [category]: enabled };
  try {
    localStorage.setItem(NOTIF_SOUND_PREFERENCES_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Plays a subtle two-tone notification chime using the Web Audio API.
 * Safe no-op when muted or when AudioContext is unavailable (e.g. JSDOM/SSR).
 */
export function playNotificationSound(category: NotificationSoundCategory = 'account'): void {
  if (!soundUnlocked || isNotificationSoundMuted() || !getNotificationSoundPreferences()[category]) return;
  const ctx = getOrCreateAudioContext();
  if (!ctx) return;

  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const notes = [
      { freq: 523.25, start: 0, duration: 0.12 }, // C5
      { freq: 659.25, start: 0.09, duration: 0.16 }, // E5
    ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, now + note.start);

      gain.gain.setValueAtTime(0.0001, now + note.start);
      gain.gain.exponentialRampToValueAtTime(0.28 * getNotificationSoundVolume(), now + note.start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + note.start);
      osc.stop(now + note.start + note.duration + 0.02);
    }
  } catch {
    // Ignore audio playback errors when blocked by browser autoplay policy
  }
}
