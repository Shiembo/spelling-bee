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
let current: HTMLAudioElement | null = null;
let speechDepth = 0;
let pending: Effect | null = null;
let context: AudioContext | null = null;
const cache = new Map<string, HTMLAudioElement>();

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

export async function unlockAudio(): Promise<void> {
  const ctx = audioContext();
  if (ctx && ctx.state === "suspended") {
    try {
      await ctx.resume();
    } catch {
      // iOS keeps the context locked until a tap succeeds.
    }
  }
  if (unlocked) return;
  const silent = new Audio("data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=");
  silent.volume = 0.01;
  try {
    await silent.play();
    unlocked = true;
  } catch {
    unlocked = false;
  }
}

export function isUnlocked(): boolean {
  return unlocked;
}

export function speechIsPlaying(): boolean {
  return speechDepth > 0;
}

export async function preload(clips: Clip[]): Promise<void> {
  await Promise.all(clips.map(async (clip) => {
    if (!clip.url || cache.has(clip.url)) return;
    const audio = new Audio();
    audio.preload = "auto";
    audio.src = clip.url;
    cache.set(clip.url, audio);
    await new Promise<void>((resolve) => {
      const done = () => resolve();
      audio.addEventListener("canplaythrough", done, { once: true });
      audio.addEventListener("error", done, { once: true });
      audio.load();
      setTimeout(done, 2500);
    });
  }));
}

export function stopSpeech(): void {
  if (!current) return;
  current.pause();
  current.currentTime = 0;
  current = null;
  speechDepth = 0;
  flushPending();
}

export async function playClip(url: string): Promise<boolean> {
  if (!url) return false;
  stopSpeech();
  const audio = cache.get(url) ?? new Audio(url);
  cache.set(url, audio);
  current = audio;
  audio.currentTime = 0;
  speechDepth = 1;
  try {
    await audio.play();
    unlocked = true;
    await new Promise<void>((resolve) => {
      audio.addEventListener("ended", () => resolve(), { once: true });
      audio.addEventListener("error", () => resolve(), { once: true });
    });
    return true;
  } catch {
    return false;
  } finally {
    if (current === audio) current = null;
    speechDepth = 0;
    flushPending();
  }
}

function flushPending(): void {
  const next = pending;
  pending = null;
  if (next) tone(next);
}

function beep(frequency: number, duration: number, type: OscillatorType, gainValue: number, slideTo?: number): void {
  const ctx = audioContext();
  if (!ctx) return;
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
