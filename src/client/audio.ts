type Clip = { url: string; durationMs: number };

let unlocked = false;
let effectsMuted = localStorage.getItem("hearthbee.mute") === "1";
let current: HTMLAudioElement | null = null;
const cache = new Map<string, HTMLAudioElement>();

export function effectsAreMuted(): boolean {
  return effectsMuted;
}

export function setEffectsMuted(muted: boolean): void {
  effectsMuted = muted;
  localStorage.setItem("hearthbee.mute", muted ? "1" : "0");
}

export async function unlockAudio(): Promise<void> {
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
}

export async function playClip(url: string): Promise<boolean> {
  if (!url) return false;
  stopSpeech();
  const audio = cache.get(url) ?? new Audio(url);
  cache.set(url, audio);
  current = audio;
  audio.currentTime = 0;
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
  }
}

export function tone(kind: "tick" | "good" | "bad" | "start" | "win"): void {
  if (effectsMuted) return;
  const ctx = new AudioContext();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.connect(gain);
  gain.connect(ctx.destination);
  const now = ctx.currentTime;
  if (kind === "tick") {
    osc.frequency.value = 660;
    gain.gain.setValueAtTime(0.04, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.start(now);
    osc.stop(now + 0.09);
  } else if (kind === "good") {
    osc.frequency.value = 520;
    gain.gain.setValueAtTime(0.05, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.start(now);
    osc.stop(now + 0.2);
  } else if (kind === "bad") {
    osc.type = "triangle";
    osc.frequency.value = 180;
    gain.gain.setValueAtTime(0.05, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.start(now);
    osc.stop(now + 0.22);
  } else if (kind === "start") {
    osc.frequency.value = 392;
    gain.gain.setValueAtTime(0.05, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc.start(now);
    osc.stop(now + 0.26);
  } else {
    osc.frequency.value = 523;
    gain.gain.setValueAtTime(0.06, now);
    osc.frequency.linearRampToValueAtTime(784, now + 0.28);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    osc.start(now);
    osc.stop(now + 0.46);
  }
  osc.addEventListener("ended", () => void ctx.close());
}

export function haptic(pattern: number | number[]): void {
  if (effectsMuted) return;
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // optional
  }
}
