const MUTE_KEY = 'rps.sound.muted';

let audioCtx = null;
const listeners = new Set();

function readMuted() {
  try {
    return localStorage.getItem(MUTE_KEY) === 'true';
  } catch {
    return false;
  }
}

let muted = readMuted();

function getContext() {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function isSoundMuted() {
  return muted;
}

export function setSoundMuted(next) {
  muted = Boolean(next);
  try {
    localStorage.setItem(MUTE_KEY, String(muted));
  } catch {
    // ignore storage failures
  }
  listeners.forEach((fn) => fn(muted));
}

export function toggleSoundMuted() {
  setSoundMuted(!muted);
  return muted;
}

export function subscribeSoundMute(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function triggerHaptic(pattern = 10) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // ignore unsupported browsers
  }
}

function playTone({ freq = 440, endFreq = null, duration = 0.08, type = 'triangle', volume = 0.09, delay = 0 }) {
  if (muted) return;
  const ctx = getContext();
  if (!ctx) return;

  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq != null) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
  }

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(volume, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.015);
}

const PENTATONIC = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51, 1567.98];

export const soundEngine = {
  tap() {
    playTone({ freq: 340, endFreq: 240, duration: 0.045, type: 'triangle', volume: 0.05 });
  },
  chip() {
    playTone({ freq: 920, endFreq: 1240, duration: 0.04, type: 'sine', volume: 0.05 });
    triggerHaptic(8);
  },
  cardSnap() {
    playTone({ freq: 210, endFreq: 680, duration: 0.06, type: 'triangle', volume: 0.08 });
    triggerHaptic(10);
  },
  tick(pitchScale = 1) {
    playTone({ freq: 640 * pitchScale, endFreq: 420 * pitchScale, duration: 0.03, type: 'square', volume: 0.03 });
  },
  gemStep(streak = 1) {
    const idx = Math.min(PENTATONIC.length - 1, Math.max(0, streak - 1));
    const base = PENTATONIC[idx];
    playTone({ freq: base, endFreq: base * 1.03, duration: 0.13, type: 'sine', volume: 0.1 });
    playTone({ freq: base * 1.5, duration: 0.09, type: 'triangle', volume: 0.045, delay: 0.03 });
    triggerHaptic(12);
  },
  win(big = false) {
    const notes = big ? [523.25, 659.25, 783.99, 1046.5, 1318.51] : [523.25, 659.25, 783.99];
    notes.forEach((n, i) => {
      playTone({ freq: n, duration: big ? 0.2 : 0.14, type: 'triangle', volume: 0.095, delay: i * 0.06 });
    });
    triggerHaptic(big ? [20, 35, 35] : 18);
  },
  loss() {
    playTone({ freq: 220, endFreq: 110, duration: 0.18, type: 'sawtooth', volume: 0.07 });
    playTone({ freq: 165, endFreq: 82, duration: 0.22, type: 'triangle', volume: 0.06, delay: 0.06 });
    triggerHaptic([30, 20, 40]);
  },
  explode() {
    playTone({ freq: 140, endFreq: 42, duration: 0.34, type: 'sawtooth', volume: 0.12 });
    playTone({ freq: 96, endFreq: 38, duration: 0.3, type: 'square', volume: 0.08, delay: 0.03 });
    triggerHaptic([45, 25, 60]);
  },
  slam() {
    playTone({ freq: 180, endFreq: 68, duration: 0.11, type: 'triangle', volume: 0.11 });
    triggerHaptic(18);
  },
};

export default soundEngine;
