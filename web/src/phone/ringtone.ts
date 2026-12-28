/**
 * The ring for an incoming call (owner, 28 Dec 2026: "it should ring so that agent can hear it"). Made with the Web Audio
 * API, so there is no audio file: 440 + 480 Hz, 2 seconds on and 4 seconds off, like a phone. Browsers keep audio locked
 * until the person has clicked or pressed a key once (unlockRingtone). Nothing here ever throws: when sound is blocked
 * or missing, the phone bar and the pop-up still show the call.
 */
type AudioCtor = new () => AudioContext;

const TONES_HZ = [440, 480] as const;
const VOLUME = 0.15;
const ON_SECONDS = 2;
const CYCLE_MS = 6000;

let context: AudioContext | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let playing: { osc: OscillatorNode; gain: GainNode }[] = [];
/** Goes up on every start and stop, so a late resume() cannot play a ring that is already over. */
let generation = 0;

function audioContext(): AudioContext | null {
  if (context && context.state !== 'closed') return context;
  try {
    const w = window as unknown as { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor };
    const Ctor = w.AudioContext ?? w.webkitAudioContext;
    context = Ctor ? new Ctor() : null;
  } catch {
    context = null;
  }
  return context;
}

function silence(): void {
  for (const { osc, gain } of playing) {
    try {
      osc.stop();
      osc.disconnect();
      gain.disconnect();
    } catch {
      // already stopped
    }
  }
  playing = [];
}

/** One 2-second ring. */
function burst(ctx: AudioContext): void {
  try {
    silence();
    const from = ctx.currentTime;
    const to = from + ON_SECONDS;
    for (const hz of TONES_HZ) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = hz;
      gain.gain.setValueAtTime(0.0001, from);
      gain.gain.exponentialRampToValueAtTime(VOLUME, from + 0.05);
      gain.gain.setValueAtTime(VOLUME, to - 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0001, to);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(from);
      osc.stop(to);
      playing.push({ osc, gain });
    }
  } catch {
    // Audio unsupported: the screen still shows the call.
  }
}

/** Rings once now, resuming a locked context first. */
function burstWhenAllowed(): void {
  const ctx = audioContext();
  if (!ctx) return;
  if (ctx.state !== 'suspended') {
    burst(ctx);
    return;
  }
  const asked = generation;
  try {
    void ctx
      .resume()
      .then(() => {
        if (asked === generation) burst(ctx);
      })
      .catch(() => undefined);
  } catch {
    // Still locked: the visual alert stays.
  }
}

/** Call from a click or key press: lets the browser ring later without one. */
export function unlockRingtone(): void {
  try {
    const ctx = audioContext();
    if (!ctx || ctx.state !== 'suspended') return;
    const asked = generation;
    void ctx
      .resume()
      .then(() => {
        // The first click came while a call was already ringing: ring now, not at the next turn.
        if (asked === generation && timer !== null) burst(ctx);
      })
      .catch(() => undefined);
  } catch {
    // Nothing to do.
  }
}

/** Rings until stopRingtone(). Safe to call again while ringing. */
export function startRingtone(): void {
  if (timer !== null) return;
  generation += 1;
  timer = setInterval(burstWhenAllowed, CYCLE_MS);
  burstWhenAllowed();
}

/** Stops the ring at once. Safe to call when nothing is ringing. */
export function stopRingtone(): void {
  generation += 1;
  if (timer !== null) clearInterval(timer);
  timer = null;
  silence();
}

/** One ring (2 seconds) to check the volume. Does nothing while a call is ringing. */
export function testRingtone(): void {
  if (timer !== null) return;
  generation += 1;
  burstWhenAllowed();
}

/** Forgets the audio context (tests). */
export function resetRingtoneForTests(): void {
  stopRingtone();
  context = null;
}
