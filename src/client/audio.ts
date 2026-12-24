type Clip = { url: string; durationMs: number };

export type Effect =
  | "join"
  | "ready"
  | "countdown"
  | "tick"
  | "submit"
  | "good"
  | "bad"
  | "streak"
  | "rank"
  | "drum"
  | "win";

let unlocked = false;
let effectsMuted = localStorage.getItem("hearthbee.mute") === "1";
let speechDepth = 0;
let pending: Effect | null = null;
let context: AudioContext | null = null;
let source: AudioBufferSourceNode | null = null;
let playGeneration = 0;
const buffers = new Map<string, Promise<AudioBuffer | null>>();

export function effectsAreMuted(): boolean {
  return effectsMuted;
}

export function setEffectsMuted(muted: boolean): void {
  effectsMuted = muted;
  localStorage.setItem("hearthbee.mute", muted ? "1" : "0");
}

function audioContext(): AudioContext | null {
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!context) context = new Ctor();
  return context;
}

function decode(ctx: AudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise((resolve, reject) => {
    const copy = data.slice(0);
    const maybe = ctx.decodeAudioData(copy, resolve, reject);
    if (maybe) maybe.then(resolve, reject);
  });
}

export function audioNeedsTap(): boolean {
  const ctx = context;
  return !unlocked || !ctx || ctx.state !== "running";
}

export async function unlockAudio(): Promise<void> {
  const ctx = audioContext();
  if (!ctx) return;
  try {
    if (ctx.state !== "running") await ctx.resume();
    const silent = ctx.createBuffer(1, 1, ctx.sampleRate || 22050);
    const node = ctx.createBufferSource();
    node.buffer = silent;
    node.connect(ctx.destination);
    node.start();
    unlocked = ctx.state === "running";
  } catch {
    unlocked = false;
  }
}

export function isUnlocked(): boolean {
  return unlocked && context?.state === "running";
}

export function speechIsPlaying(): boolean {
  return speechDepth > 0;
}

function loadBuffer(url: string): Promise<AudioBuffer | null> {
  const cached = buffers.get(url);
  if (cached) return cached;
  const pendingLoad = (async () => {
    const ctx = audioContext();
    if (!ctx || !url) return null;
    try {
      const response = await fetch(url);
      if (!response.ok) return null;
      return await decode(ctx, await response.arrayBuffer());
    } catch {
      buffers.delete(url);
      return null;
    }
  })();
  buffers.set(url, pendingLoad);
  return pendingLoad;
}

export async function preload(clips: Clip[]): Promise<void> {
  await Promise.all(clips.map((clip) => (clip.url ? loadBuffer(clip.url) : Promise.resolve(null))));
}

export function stopSpeech(): void {
  playGeneration += 1;
  if (source) {
    try {
      source.stop();
    } catch {
      // already stopped
    }
    source = null;
  }
  speechDepth = 0;
  flushPending();
}

export async function playClip(url: string): Promise<boolean> {
  if (!url) return false;
  stopSpeech();
  const generation = playGeneration;
  const ctx = audioContext();
  if (!ctx || ctx.state !== "running") return false;
  const buffer = await loadBuffer(url);
  if (!buffer || generation !== playGeneration || ctx.state !== "running") return false;
  speechDepth = 1;
  return await new Promise((resolve) => {
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(ctx.destination);
    source = node;
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      if (source === node) source = null;
      if (generation === playGeneration) {
        speechDepth = 0;
        flushPending();
      }
      resolve(ok);
    };
    node.onended = () => finish(generation === playGeneration);
    try {
      node.start();
    } catch {
      finish(false);
    }
  });
}

function flushPending(): void {
  const next = pending;
  pending = null;
  if (next) tone(next);
}

function beep(frequency: number, duration: number, type: OscillatorType, gainValue: number, slideTo?: number): void {
  const ctx = audioContext();
  if (!ctx || ctx.state !== "running") return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, ctx.currentTime);
  if (slideTo) osc.frequency.linearRampToValueAtTime(slideTo, ctx.currentTime + duration);
  gain.gain.setValueAtTime(gainValue, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + duration + 0.02);
}

export function tone(kind: Effect): void {
  if (effectsMuted) return;
  if (speechDepth > 0) {
    pending = kind;
    return;
  }
  if (kind === "join") beep(392, 0.12, "sine", 0.04);
  else if (kind === "ready") beep(523, 0.1, "triangle", 0.045);
  else if (kind === "countdown") beep(440, 0.14, "sine", 0.05);
  else if (kind === "tick") beep(740, 0.07, "square", 0.03);
  else if (kind === "submit") beep(330, 0.08, "triangle", 0.035);
  else if (kind === "good") beep(523, 0.16, "sine", 0.05, 659);
  else if (kind === "bad") beep(196, 0.18, "triangle", 0.045);
  else if (kind === "streak") {
    beep(523, 0.1, "sine", 0.045);
    window.setTimeout(() => beep(659, 0.12, "sine", 0.045), 90);
  } else if (kind === "rank") beep(587, 0.14, "sine", 0.04, 784);
  else if (kind === "drum") beep(90, 0.08, "triangle", 0.06);
  else beep(523, 0.4, "sine", 0.06, 784);
}

export function haptic(pattern: number | number[]): void {
  if (effectsMuted) return;
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // optional
  }
}
