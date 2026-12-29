export interface AudioAlertPreferences {
  criticalCongestion: boolean;
  newIncidents: boolean;
}

const STORAGE_KEY = 'trafficmind_audio_alerts_v1';

const DEFAULT_PREFERENCES: AudioAlertPreferences = {
  criticalCongestion: false,
  newIncidents: false,
};

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sharedCtx || sharedCtx.state === 'closed') {
    sharedCtx = new AudioCtx();
  }
  if (sharedCtx.state === 'suspended') {
    void sharedCtx.resume().catch(() => {
      // Autoplay policies may still block resume until next user gesture.
    });
  }
  return sharedCtx;
}

export function unlockAudioContext(): boolean {
  try {
    const ctx = getAudioContext();
    return Boolean(ctx);
  } catch {
    return false;
  }
}

export function loadAudioAlertPreferences(): AudioAlertPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_PREFERENCES };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<AudioAlertPreferences>;
    return {
      criticalCongestion: Boolean(parsed.criticalCongestion),
      newIncidents: Boolean(parsed.newIncidents),
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function saveAudioAlertPreferences(prefs: AudioAlertPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

function scheduleTone(
  ctx: AudioContext,
  startOffsetSec: number,
  frequency: number,
  durationSec: number,
  type: OscillatorType,
  peakGain: number
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(frequency, ctx.currentTime + startOffsetSec);

  const startTime = ctx.currentTime + startOffsetSec;
  const attackEnd = startTime + 0.018;
  const endTime = startTime + durationSec;

  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.exponentialRampToValueAtTime(peakGain, attackEnd);
  gain.gain.exponentialRampToValueAtTime(0.0001, endTime);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(startTime);
  osc.stop(endTime + 0.02);
}

/**
 * Distinct double-pulse warning chime for critical congestion events.
 */
export function playCriticalCongestionAlert(): boolean {
  try {
    const ctx = getAudioContext();
    if (!ctx) return false;

    scheduleTone(ctx, 0.0, 622.25, 0.16, 'triangle', 0.13); // D#5
    scheduleTone(ctx, 0.17, 466.16, 0.18, 'triangle', 0.12); // A#4
    scheduleTone(ctx, 0.4, 622.25, 0.16, 'triangle', 0.13); // D#5
    scheduleTone(ctx, 0.57, 415.3, 0.28, 'sine', 0.14); // G#4
    return true;
  } catch {
    return false;
  }
}

/**
 * Crisp ascending two-note chime for newly detected traffic incidents.
 */
export function playIncidentAlert(): boolean {
  try {
    const ctx = getAudioContext();
    if (!ctx) return false;

    scheduleTone(ctx, 0.0, 587.33, 0.14, 'sine', 0.12); // D5
    scheduleTone(ctx, 0.15, 880.0, 0.28, 'sine', 0.13); // A5
    scheduleTone(ctx, 0.15, 1174.66, 0.22, 'sine', 0.045); // subtle D6 harmonic
    return true;
  } catch {
    return false;
  }
}
