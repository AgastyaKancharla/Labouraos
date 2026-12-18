/**
 * The new-message sound (WhatsApp inbox v2, 18 Dec 2026): a short two-tone beep made with the
 * Web Audio API, so there is no audio file to ship. Browsers keep audio locked until the person
 * has clicked or pressed a key once: unlockAudio() is called on the first such gesture.
 */
const SOUND_KEY = 'laboura.whatsapp.sound';

/** Sound is on unless the person switched it off. */
export function readSoundEnabled(): boolean {
  try {
    return window.localStorage.getItem(SOUND_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function writeSoundEnabled(on: boolean): void {
  try {
    window.localStorage.setItem(SOUND_KEY, on ? 'on' : 'off');
  } catch {
    // Private mode or blocked storage: the choice just lasts until the page is closed.
  }
}

type AudioCtor = new () => AudioContext;
let context: AudioContext | null = null;

function audioContext(): AudioContext | null {
  if (context) return context;
  try {
    const Ctor = (window as unknown as { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor }).AudioContext
      ?? (window as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext;
    if (!Ctor) return null;
    context = new Ctor();
    return context;
  } catch {
    return null;
  }
}

/** Call from a click or key press: lets the browser play sound later without a gesture. */
export function unlockAudio(): void {
  try {
    const ctx = audioContext();
    if (ctx && ctx.state === 'suspended') void ctx.resume();
  } catch {
    // Nothing to do: the sound is a convenience.
  }
}

/** Forgets the audio context (tests). */
export function resetAudioForTests(): void {
  context = null;
}

const TONES: ReadonlyArray<{ hz: number; start: number; length: number }> = [
  { hz: 880, start: 0, length: 0.13 },
  { hz: 1175, start: 0.16, length: 0.14 },
];

/** Plays the two-tone beep (about 0.3 s). Never throws. */
export function playMessageSound(): void {
  try {
    const ctx = audioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') void ctx.resume();
    const t0 = ctx.currentTime;
    for (const tone of TONES) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = tone.hz;
      const from = t0 + tone.start;
      const to = from + tone.length;
      gain.gain.setValueAtTime(0.0001, from);
      gain.gain.exponentialRampToValueAtTime(0.25, from + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, to);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(from);
      osc.stop(to + 0.02);
    }
  } catch {
    // Audio blocked or unsupported: the pop-up and the tab title still tell the agent.
  }
}
