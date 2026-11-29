// All sound is synthesised with WebAudio: no audio files to ship, nothing to load over
// the network. A thud is a low sine burst, a snap is filtered noise, a boom is both at
// once, and a win is a little arpeggio. The context is created on the first user gesture,
// so autoplay rules never block it; muted state survives in localStorage.
import { MUTE_KEY } from './config.js';

export function createAudio() {
  let context = null;
  let muted = false;
  try {
    muted = window.localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    muted = false;
  }

  function ensure() {
    if (context === null) {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        context = new AC();
      } catch {
        context = null;
      }
    }
    if (context !== null && context.state === 'suspended') context.resume();
    return context;
  }

  function tone(freq, dur, type, gain, slideTo) {
    const ctx = ensure();
    if (ctx === null || muted) return;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    if (slideTo !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), ctx.currentTime + dur);
    amp.gain.setValueAtTime(gain, ctx.currentTime);
    amp.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    osc.connect(amp);
    amp.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + dur + 0.02);
  }

  function noise(dur, gain, filterFreq) {
    const ctx = ensure();
    if (ctx === null || muted) return;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = filterFreq;
    const amp = ctx.createGain();
    amp.gain.value = gain;
    src.connect(filter);
    filter.connect(amp);
    amp.connect(ctx.destination);
    src.start();
  }

  /** Unlock audio on a user gesture; call from pointerdown/keydown handlers. */
  function unlock() {
    ensure();
  }

  function thud(strength) {
    const s = Math.min(1, Math.max(0.15, strength));
    tone(90 + 40 * s, 0.14, 'sine', 0.35 * s, 45);
    noise(0.08, 0.12 * s, 500);
  }

  function snap() {
    noise(0.06, 0.3, 2400);
    tone(320, 0.07, 'triangle', 0.16, 140);
  }

  function boom() {
    tone(70, 0.5, 'sine', 0.5, 28);
    noise(0.45, 0.4, 900);
  }

  function pop() {
    tone(520, 0.09, 'sine', 0.2, 880);
  }

  function win() {
    const notes = [523, 659, 784, 1047];
    notes.forEach((freq, i) => {
      window.setTimeout(() => tone(freq, 0.22, 'triangle', 0.22), i * 110);
    });
  }

  function toggleMute() {
    muted = !muted;
    try {
      window.localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    } catch {
      // Storage off: mute lasts this visit only.
    }
    return muted;
  }

  return {
    unlock, thud, snap, boom, pop, win, toggleMute,
    get muted() { return muted; },
  };
}
