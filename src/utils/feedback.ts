export function playAudioTone(type: 'start' | 'success' | 'alert' | 'error', enabled: boolean): void {
  if (!enabled) return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    const now = ctx.currentTime;
    if (type === 'start') {
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.18);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.005, now + 0.2);
      osc.start(now);
      osc.stop(now + 0.2);
    } else if (type === 'success') {
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(659.25, now + 0.09);
      osc.frequency.setValueAtTime(783.99, now + 0.18);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.005, now + 0.34);
      osc.start(now);
      osc.stop(now + 0.34);
    } else if (type === 'error') {
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.linearRampToValueAtTime(160, now + 0.22);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.005, now + 0.24);
      osc.start(now);
      osc.stop(now + 0.24);
    } else {
      osc.frequency.setValueAtTime(820, now);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.005, now + 0.15);
      osc.start(now);
      osc.stop(now + 0.15);
    }
    osc.onended = () => {
      ctx.close().catch(() => {});
    };
  } catch {
    // Audio playback blocked or unavailable
  }
}

export function triggerHaptic(enabled: boolean, pattern: number | number[] = [80, 40, 80]): void {
  if (!enabled || typeof navigator === 'undefined' || !navigator.vibrate) return;
  try {
    navigator.vibrate(pattern);
  } catch {
    // Ignore unsupported vibration
  }
}

class WakeLockManager {
  private sentinel: WakeLockSentinel | null = null;
  private wanted = false;
  private listenerAttached = false;

  private ensureListener(): void {
    if (this.listenerAttached || typeof document === 'undefined') return;
    this.listenerAttached = true;
    document.addEventListener('visibilitychange', () => {
      if (this.wanted && document.visibilityState === 'visible') {
        void this.acquireInternal();
      }
    });
  }

  private async acquireInternal(): Promise<void> {
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
    if (this.sentinel && !this.sentinel.released) return;
    try {
      this.sentinel = await navigator.wakeLock.request('screen');
      this.sentinel.addEventListener('release', () => {
        this.sentinel = null;
      });
    } catch {
      // Battery saver or denied wake lock
    }
  }

  async retain(): Promise<void> {
    this.wanted = true;
    this.ensureListener();
    await this.acquireInternal();
  }

  release(): void {
    this.wanted = false;
    if (this.sentinel) {
      const s = this.sentinel;
      this.sentinel = null;
      s.release().catch(() => {});
    }
  }
}

export const wakeLockManager = new WakeLockManager();
