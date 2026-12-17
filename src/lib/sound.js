// Sound & Haptic notification utility for Mazar App
// Uses Web Audio API for zero-dependency, ultra-reliable alert chimes & Web Bell

let audioCtx = null;
let audioUnlockBound = false;
const MUTE_STORAGE_KEY = 'mazar_bell_muted';

export function isAudioMuted() {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(MUTE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setAudioMuted(muted) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(MUTE_STORAGE_KEY, muted ? 'true' : 'false');
    }
  } catch (_) {}
}

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) {
      audioCtx = new AudioContextClass();
    }
  }
  return audioCtx;
}

export function unlockAudio() {
  try {
    const ctx = getAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return true;
  } catch {
    return false;
  }
}

export function initAudioUnlock() {
  if (typeof window === 'undefined' || audioUnlockBound) return;
  audioUnlockBound = true;

  const handleGesture = () => {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().then(() => {
        if (ctx.state === 'running') {
          window.removeEventListener('pointerdown', handleGesture);
          window.removeEventListener('click', handleGesture);
          window.removeEventListener('touchstart', handleGesture);
          window.removeEventListener('keydown', handleGesture);
        }
      }).catch(() => {});
    } else if (ctx.state === 'running') {
      window.removeEventListener('pointerdown', handleGesture);
      window.removeEventListener('click', handleGesture);
      window.removeEventListener('touchstart', handleGesture);
      window.removeEventListener('keydown', handleGesture);
    }
  };

  window.addEventListener('pointerdown', handleGesture, { passive: true });
  window.addEventListener('click', handleGesture, { passive: true });
  window.addEventListener('touchstart', handleGesture, { passive: true });
  window.addEventListener('keydown', handleGesture, { passive: true });
}

function withAudioContext(playFn) {
  try {
    if (isAudioMuted()) return;
    const ctx = getAudioContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      ctx.resume().then(() => {
        playFn(ctx);
      }).catch((err) => {
        console.warn('AudioContext resume blocked until user gesture:', err);
      });
    } else {
      playFn(ctx);
    }
  } catch (e) {
    console.warn('Audio alert could not be played:', e);
  }
}

/**
 * Play a realistic metallic two-strike bell chime for Web/Driver notifications
 */
export function playBellAlert() {
  if ('vibrate' in navigator) {
    try { navigator.vibrate([250, 100, 250]); } catch (_) {}
  }

  withAudioContext((ctx) => {
    const strikeBell = (startTime, gainScale = 1) => {
      const harmonics = [
        { freq: 1046.5, amp: 0.28, decay: 0.55 }, // C6 fundamental
        { freq: 2093.0, amp: 0.14, decay: 0.40 }, // C7 2nd harmonic
        { freq: 3136.0, amp: 0.08, decay: 0.25 }, // G7 metallic shimmer
      ];

      harmonics.forEach(({ freq, amp, decay }) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, startTime);
        gain.gain.setValueAtTime(0.0001, startTime);
        gain.gain.linearRampToValueAtTime(amp * gainScale, startTime + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, startTime + decay);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(startTime);
        osc.stop(startTime + decay + 0.02);
      });
    };

    const now = ctx.currentTime;
    strikeBell(now, 1.0);
    strikeBell(now + 0.35, 0.9);
  });
}

/**
 * Play a crisp pleasant double-ping bell for incoming chat messages
 */
export function playChatBell() {
  if ('vibrate' in navigator) {
    try { navigator.vibrate([120, 60, 120]); } catch (_) {}
  }

  withAudioContext((ctx) => {
    const now = ctx.currentTime;
    const notes = [
      { freq: 880, offset: 0, duration: 0.22 },    // A5
      { freq: 1318.5, offset: 0.14, duration: 0.32 } // E6
    ];

    notes.forEach(({ freq, offset, duration }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + offset);
      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.linearRampToValueAtTime(0.28, now + offset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + duration + 0.02);
    });
  });
}

/**
 * Play a vibrant double-chime for incoming new ride requests (like a taxi/airport chime)
 */
export function playNewOrderAlert() {
  if ('vibrate' in navigator) {
    try { navigator.vibrate([200, 100, 200, 100, 300]); } catch (_) {}
  }

  withAudioContext((ctx) => {
    const now = ctx.currentTime;

    // Tone 1: 587.33 Hz (D5)
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(587.33, now);
    gain1.gain.setValueAtTime(0, now);
    gain1.gain.linearRampToValueAtTime(0.3, now + 0.05);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.35);

    // Tone 2: 880 Hz (A5)
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(880, now + 0.18);
    gain2.gain.setValueAtTime(0, now + 0.18);
    gain2.gain.linearRampToValueAtTime(0.35, now + 0.22);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(now + 0.18);
    osc2.stop(now + 0.6);

    // Tone 3: 1174.66 Hz (D6)
    const osc3 = ctx.createOscillator();
    const gain3 = ctx.createGain();
    osc3.type = 'triangle';
    osc3.frequency.setValueAtTime(1174.66, now + 0.36);
    gain3.gain.setValueAtTime(0, now + 0.36);
    gain3.gain.linearRampToValueAtTime(0.4, now + 0.4);
    gain3.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
    osc3.connect(gain3);
    gain3.connect(ctx.destination);
    osc3.start(now + 0.36);
    osc3.stop(now + 0.9);
  });
}

/**
 * Play a pleasant confirmation chime (for order accepted)
 */
export function playSuccessChime() {
  if ('vibrate' in navigator) {
    try { navigator.vibrate([150]); } catch (_) {}
  }

  withAudioContext((ctx) => {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(523.25, now); // C5
    osc.frequency.exponentialRampToValueAtTime(1046.5, now + 0.25); // C6

    gain.gain.setValueAtTime(0.25, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.5);
  });
}

/**
 * Play a distinctive urgent alert for direct/dedicated driver requests
 */
export function playUrgentAlert() {
  if ('vibrate' in navigator) {
    try { navigator.vibrate([300, 100, 300, 100, 500]); } catch (_) {}
  }

  withAudioContext((ctx) => {
    const now = ctx.currentTime;
    const notes = [659.25, 880, 1046.5, 1318.5]; // E5, A5, C6, E6
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.12);
      gain.gain.setValueAtTime(0, now + i * 0.12);
      gain.gain.linearRampToValueAtTime(0.4, now + i * 0.12 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.12 + 0.3);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.12);
      osc.stop(now + i * 0.12 + 0.3);
    });
  });
}

/**
 * Play a descending chime for trip cancellation
 */
export function playCancelChime() {
  if ('vibrate' in navigator) {
    try { navigator.vibrate([200, 100, 200]); } catch (_) {}
  }

  withAudioContext((ctx) => {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(659.25, now); // E5
    osc.frequency.exponentialRampToValueAtTime(329.63, now + 0.4); // E4

    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.45);
  });
}
