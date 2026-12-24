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
let htmlUnlocked = false;
let lastPlayBlocked = false;
let effectsMuted = (localStorage.getItem("whizzlebee.mute") ?? localStorage.getItem("hearthbee.mute")) === "1";
let speechDepth = 0;
let sequenceHeld = false;
let pending: Effect | null = null;
let context: AudioContext | null = null;
let source: AudioBufferSourceNode | null = null;
let playGeneration = 0;
let speechEl: HTMLAudioElement | null = null;
const buffers = new Map<string, Promise<AudioBuffer | null>>();
const SILENT_WAV = "data:audio/wav;base64,UklGRjQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YRAAAAAAAAAAAAAAAAAAAAAAAAAA";
const RESUME_MS = 280;

export function effectsAreMuted(): boolean {
  return effectsMuted;
}

export function setEffectsMuted(muted: boolean): void {
  effectsMuted = muted;
  localStorage.setItem("whizzlebee.mute", muted ? "1" : "0");
}

function audioContext(): AudioContext | null {
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!context) context = new Ctor();
  return context;
}

function setPlaybackSession(): void {
  try {
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session) session.type = "playback";
  } catch {
    // optional
  }
}

function speechElement(): HTMLAudioElement {
  if (speechEl) return speechEl;
  const el = new Audio();
  el.id = "hearthbee-speech";
  el.preload = "auto";
  el.setAttribute("playsinline", "true");
  el.setAttribute("webkit-playsinline", "true");
  el.style.display = "none";
  document.body.appendChild(el);
  speechEl = el;
  return el;
}

function resumeSoon(ctx: AudioContext): Promise<void> {
  if (ctx.state === "running") return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    window.setTimeout(finish, RESUME_MS);
    try {
      const pendingResume = ctx.resume();
      if (pendingResume) pendingResume.then(finish, finish);
      else finish();
    } catch {
      finish();
    }
  });
}

function decode(ctx: AudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise((resolve, reject) => {
    const copy = data.slice(0);
    const maybe = ctx.decodeAudioData(copy, resolve, reject);
    if (maybe) maybe.then(resolve, reject);
  });
}

export function audioNeedsTap(): boolean {
  if (htmlUnlocked) return false;
  const ctx = context;
  return !unlocked || !ctx || ctx.state !== "running";
}

export function unlockAudio(): void {
  setPlaybackSession();
  const el = speechElement();
  if (!htmlUnlocked && speechDepth === 0) {
    try {
      el.src = SILENT_WAV;
      const started = el.play();
      if (started) {
        started.then(() => {
          htmlUnlocked = true;
          unlocked = true;
          lastPlayBlocked = false;
        }, (error: unknown) => {
          htmlUnlocked = false;
          lastPlayBlocked = error instanceof DOMException && error.name === "NotAllowedError";
        });
      } else {
        htmlUnlocked = true;
        unlocked = true;
      }
    } catch {
      htmlUnlocked = false;
    }
  }
  const ctx = audioContext();
  if (!ctx) return;
  void resumeSoon(ctx).then(() => {
    try {
      const silent = ctx.createBuffer(1, 1, ctx.sampleRate || 22050);
      const node = ctx.createBufferSource();
      node.buffer = silent;
      node.connect(ctx.destination);
      node.start();
      unlocked = unlocked || ctx.state === "running" || htmlUnlocked;
    } catch {
      if (!htmlUnlocked) unlocked = false;
    }
  });
}

export function isUnlocked(): boolean {
  return htmlUnlocked || (unlocked && context?.state === "running");
}

export function htmlAudioUnlocked(): boolean {
  return htmlUnlocked;
}

export function playWasBlocked(): boolean {
  return lastPlayBlocked;
}

export function speechIsPlaying(): boolean {
  return speechDepth > 0 || sequenceHeld;
}

/** Keeps game sounds quiet through a whole word, sentence, word sequence, including the pauses between clips. */
export function holdSpeechSequence(held: boolean): void {
  sequenceHeld = held;
  if (!held && speechDepth === 0) flushPending();
}

function loadBuffer(url: string): Promise<AudioBuffer | null> {
  const cached = buffers.get(url);
  if (cached) return cached;
  const pendingLoad = (async () => {
    const ctx = audioContext();
    if (!ctx || !url) return null;
    try {
      let lastError: unknown = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const response = await fetch(url);
          if (!response.ok) throw new Error("bad status");
          return await decode(ctx, await response.arrayBuffer());
        } catch (error) {
          lastError = error;
          await new Promise((resolve) => setTimeout(resolve, 120 * (attempt + 1)));
        }
      }
      throw lastError;
    } catch {
      buffers.delete(url);
      return null;
    }
  })();
  buffers.set(url, pendingLoad);
  return pendingLoad;
}

async function warmUrl(url: string): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // retry
    }
    await new Promise((resolve) => setTimeout(resolve, 120 * (attempt + 1)));
  }
}

export async function preload(clips: Clip[]): Promise<void> {
  await Promise.all(clips.map((clip) => (clip.url ? Promise.all([warmUrl(clip.url), loadBuffer(clip.url)]) : Promise.resolve(null))));
}

export function stopSpeech(): void {
  playGeneration += 1;
  if (speechEl) {
    try {
      speechEl.pause();
    } catch {
      // already stopped
    }
  }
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

function playHtml(url: string, generation: number): Promise<boolean> {
  const el = speechElement();
  setPlaybackSession();
  el.src = url;
  let started: Promise<void>;
  try {
    started = el.play() ?? Promise.resolve();
  } catch {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      el.removeEventListener("ended", onEnded);
      el.removeEventListener("error", onError);
      el.removeEventListener("pause", onPause);
      if (ok) {
        htmlUnlocked = true;
        unlocked = true;
        lastPlayBlocked = false;
      }
      if (ok && generation === playGeneration) {
        speechDepth = 0;
        flushPending();
      }
      resolve(ok && generation === playGeneration);
    };
    const onEnded = () => finish(true);
    const onError = () => finish(false);
    const onPause = () => {
      if (generation !== playGeneration) finish(false);
    };
    el.addEventListener("ended", onEnded);
    el.addEventListener("error", onError);
    el.addEventListener("pause", onPause);
    started.then(() => {
      htmlUnlocked = true;
      unlocked = true;
      lastPlayBlocked = false;
    }, (error: unknown) => {
      lastPlayBlocked = error instanceof DOMException && error.name === "NotAllowedError";
      if (lastPlayBlocked) htmlUnlocked = false;
      finish(false);
    });
  });
}

async function playHtmlWithRetry(url: string, generation: number): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (generation !== playGeneration) return false;
    const ok = await playHtml(url, generation);
    if (ok) return true;
    if (generation !== playGeneration) return false;
    if (lastPlayBlocked) return false;
    await new Promise((resolve) => setTimeout(resolve, 140 * (attempt + 1)));
  }
  return false;
}

async function playWebAudio(url: string, generation: number): Promise<boolean> {
  const ctx = audioContext();
  if (!ctx) return false;
  await resumeSoon(ctx);
  if (generation !== playGeneration || ctx.state !== "running") return false;
  const buffer = await loadBuffer(url);
  if (!buffer || generation !== playGeneration || ctx.state !== "running") return false;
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

export async function playClip(url: string): Promise<boolean> {
  if (!url) return false;
  stopSpeech();
  const generation = playGeneration;
  speechDepth = 1;
  const htmlOk = await playHtmlWithRetry(url, generation);
  if (htmlOk) return true;
  if (generation !== playGeneration) return false;
  speechDepth = 1;
  const webOk = await playWebAudio(url, generation);
  if (!webOk && generation === playGeneration) {
    speechDepth = 0;
    flushPending();
  }
  return webOk;
}

function flushPending(): void {
  if (sequenceHeld) return;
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
