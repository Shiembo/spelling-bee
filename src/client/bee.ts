import { GAME_NAME } from "../shared/brand";
import { christmasOn } from "./season";

export type BeeMood = "idle" | "listening" | "cheering" | "wincing" | "crowned";

const LOOKS = [
  { colour: "#ffc53d", accent: "#e39b12", accessory: "none", wing: "#f4fbff" },
  { colour: "#ff6b57", accent: "#c43d2c", accessory: "bow", wing: "#ffe3dc" },
  { colour: "#3ddea8", accent: "#1a9a72", accessory: "cap", wing: "#e5fff6" },
  { colour: "#5ec8ff", accent: "#2a8fbf", accessory: "glasses", wing: "#e7f7ff" },
  { colour: "#ff9f43", accent: "#c46a12", accessory: "flower", wing: "#fff1dc" },
  { colour: "#f4d35e", accent: "#c9a227", accessory: "scarf", wing: "#fff8dc" },
  { colour: "#7ddea0", accent: "#2f9d62", accessory: "bow", wing: "#e9fff1" },
  { colour: "#ff8fab", accent: "#c94d6d", accessory: "glasses", wing: "#ffe8ef" },
  { colour: "#ffd166", accent: "#d4a017", accessory: "cap", wing: "#fff6d8" },
  { colour: "#80ed99", accent: "#2d6a4f", accessory: "flower", wing: "#eafff0" },
  { colour: "#f4a261", accent: "#bc6c25", accessory: "scarf", wing: "#fff0e4" },
  { colour: "#90e0ef", accent: "#0077b6", accessory: "none", wing: "#e8fbff" },
] as const;

function hash(value: string): number {
  let total = 0;
  for (const char of value) total = (total * 33 + char.charCodeAt(0)) >>> 0;
  return total;
}

export function beeLook(id: string): (typeof LOOKS)[number] {
  return LOOKS[hash(id || "bee") % LOOKS.length]!;
}

function face(mood: BeeMood): string {
  if (mood === "listening") {
    return `<ellipse class="eye" cx="42" cy="40" rx="3.4" ry="5" fill="#1a1408"/><ellipse class="eye" cx="58" cy="40" rx="3.4" ry="5" fill="#1a1408"/><path d="M44 50c3 2 9 2 12 0" fill="none" stroke="#1a1408" stroke-width="2.4" stroke-linecap="round"/>`;
  }
  if (mood === "cheering") {
    return `<path d="M37 40c3-4 7-4 10 0" fill="none" stroke="#1a1408" stroke-width="2.6" stroke-linecap="round"/><path d="M53 40c3-4 7-4 10 0" fill="none" stroke="#1a1408" stroke-width="2.6" stroke-linecap="round"/><path d="M42 49c4 6 12 6 16 0" fill="none" stroke="#1a1408" stroke-width="2.6" stroke-linecap="round"/>`;
  }
  if (mood === "wincing") {
    return `<path d="M37 37l10 5M63 37l-10 5" fill="none" stroke="#1a1408" stroke-width="2.6" stroke-linecap="round"/><path d="M43 52c4-3 10-3 14 0" fill="none" stroke="#1a1408" stroke-width="2.6" stroke-linecap="round"/>`;
  }
  if (mood === "crowned") {
    return `<ellipse class="eye" cx="42" cy="42" rx="3.2" ry="4.2" fill="#1a1408"/><ellipse class="eye" cx="58" cy="42" rx="3.2" ry="4.2" fill="#1a1408"/><path d="M43 51c4 5 10 5 14 0" fill="none" stroke="#1a1408" stroke-width="2.6" stroke-linecap="round"/>`;
  }
  return `<ellipse class="eye" cx="42" cy="40" rx="3.2" ry="4.4" fill="#1a1408"/><ellipse class="eye" cx="58" cy="40" rx="3.2" ry="4.4" fill="#1a1408"/><path d="M44 50c3 3 9 3 12 0" fill="none" stroke="#1a1408" stroke-width="2.4" stroke-linecap="round"/>`;
}

function accessory(kind: (typeof LOOKS)[number]["accessory"]): string {
  if (kind === "bow") return `<path d="M32 24c8 9 8 9 16 0-8-3-8-3-16 0Z" fill="#c43d2c" stroke="#1a1408" stroke-width="1.5"/><circle cx="48" cy="26" r="3" fill="#ffc53d"/>`;
  if (kind === "cap") return `<path d="M28 32c8-18 36-18 44 0Z" fill="#1d4e89" stroke="#1a1408" stroke-width="2"/><rect x="24" y="30" width="40" height="6" rx="3" fill="#163a66"/>`;
  if (kind === "glasses") return `<circle cx="42" cy="40" r="8" fill="none" stroke="#1a1408" stroke-width="2.2"/><circle cx="58" cy="40" r="8" fill="none" stroke="#1a1408" stroke-width="2.2"/><path d="M50 40h0" stroke="#1a1408" stroke-width="2"/>`;
  if (kind === "flower") return `<circle cx="70" cy="24" r="6" fill="#e23d4a" stroke="#1a1408" stroke-width="1.5"/><circle cx="70" cy="24" r="2.2" fill="#ffc53d"/>`;
  if (kind === "scarf") return `<path d="M30 62c12 10 28 10 40 0" fill="none" stroke="#e23d4a" stroke-width="6" stroke-linecap="round"/>`;
  return "";
}

export function beeSvg(options: { id?: string; mood?: BeeMood; colour?: string; size?: number; title?: string; mascot?: boolean } = {}): string {
  const look = beeLook(options.id ?? "mascot");
  const colour = options.colour ?? look.colour;
  const mood = options.mood ?? "idle";
  const size = options.size ?? 72;
  const crown = mood === "crowned" ? `<path d="M30 16l8 12 12-16 12 16 8-12v18H30Z" fill="#ffc53d" stroke="#1a1408" stroke-width="2.2"/>` : "";
  const hat = options.mascot && christmasOn() && mood !== "crowned"
    ? `<path d="M32 28c6-20 30-22 38-4 2 8-8 10-18 8-12-2-20 2-20-4Z" fill="#e23d4a" stroke="#1a1408" stroke-width="2"/><circle cx="72" cy="16" r="5" fill="#fff8ee" stroke="#1a1408" stroke-width="1.5"/><path d="M30 30h42" stroke="#fff8ee" stroke-width="5" stroke-linecap="round"/>`
    : "";
  const wave = options.mascot ? `<path class="wave-arm" d="M78 58c10-2 16-10 14-18" fill="none" stroke="#1a1408" stroke-width="3" stroke-linecap="round"/>` : "";
  return `<svg class="bee bee-${mood}${options.mascot ? " bee-mascot" : ""}" viewBox="-18 -16 136 128" width="${size}" height="${size}" role="img" aria-label="${options.title ?? "Bee"}" overflow="visible">
    <ellipse class="wing wing-l" cx="22" cy="48" rx="16" ry="11" fill="${look.wing}" stroke="#1a1408" stroke-width="2.4" transform="rotate(-28 22 48)"/>
    <ellipse class="wing wing-r" cx="78" cy="48" rx="16" ry="11" fill="${look.wing}" stroke="#1a1408" stroke-width="2.4" transform="rotate(28 78 48)"/>
    <ellipse cx="50" cy="62" rx="26" ry="22" fill="${colour}" stroke="#1a1408" stroke-width="3"/>
    <path d="M30 56c12 4 28 4 40 0M28 66c14 5 30 5 44 0M34 76c10 4 22 4 32 0" fill="none" stroke="${look.accent}" stroke-width="5" stroke-linecap="round"/>
    <circle cx="50" cy="40" r="18" fill="${colour}" stroke="#1a1408" stroke-width="3"/>
    <circle cx="36" cy="46" r="3.2" fill="#ff8d7a" opacity="0.7"/>
    <circle cx="64" cy="46" r="3.2" fill="#ff8d7a" opacity="0.7"/>
    ${face(mood)}
    ${accessory(look.accessory)}
    ${hat}
    ${crown}
    ${wave}
    <path d="M42 24c-1-8-6-12-10-13M58 24c1-8 6-12 10-13" fill="none" stroke="#1a1408" stroke-width="2.6" stroke-linecap="round"/>
    <circle cx="31" cy="10" r="2.8" fill="#1a1408"/>
    <circle cx="69" cy="10" r="2.8" fill="#1a1408"/>
  </svg>`;
}

export function avatarHtml(id: string, mood: BeeMood = "idle", size = 56): string {
  return `<span class="avatar" aria-hidden="true">${beeSvg({ id, mood, size, title: "" })}</span>`;
}

export function logoSvg(name = GAME_NAME): string {
  const safe = name.replace(/[&<>"']/g, "");
  const letters = Math.max(8, Math.min(11, safe.length || 8));
  const size = Math.round(Math.min(104, 560 / (letters * 0.64)));
  return `<svg class="logo-art" viewBox="0 0 640 180" role="img" aria-label="${safe}">
    <text class="logo-ink" x="320" y="118" text-anchor="middle" font-family="Fredoka, sans-serif" font-size="${size}" font-weight="700" fill="#1a1408" stroke="#1a1408" stroke-width="16" paint-order="stroke">${safe}</text>
    <text class="logo-face" x="320" y="118" text-anchor="middle" font-family="Fredoka, sans-serif" font-size="${size}" font-weight="700" fill="#ffc53d" stroke="#fff4cc" stroke-width="4" paint-order="stroke">${safe}</text>
    <path class="logo-honey" d="M140 150c46 14 314 14 360 0" fill="none" stroke="#ffb020" stroke-width="10" stroke-linecap="round"/>
  </svg>`;
}

/** Shrink the wordmark if an 8 to 11 letter name would otherwise clip. */
export function fitLogo(): void {
  const svg = document.querySelector<SVGSVGElement>(".logo-art");
  const face = svg?.querySelector<SVGTextElement>(".logo-face");
  const ink = svg?.querySelector<SVGTextElement>(".logo-ink");
  const honey = svg?.querySelector<SVGPathElement>(".logo-honey");
  if (!svg || !face || !ink) return;
  let size = Number(face.getAttribute("font-size") || "96");
  for (let step = 0; step < 8; step += 1) {
    const width = face.getBBox().width;
    if (width <= 560) break;
    size = Math.max(48, Math.floor(size * (560 / width)));
    face.setAttribute("font-size", String(size));
    ink.setAttribute("font-size", String(size));
  }
  if (!honey) return;
  const box = face.getBBox();
  const left = Math.max(36, box.x - 8);
  const right = Math.min(604, box.x + box.width + 8);
  const mid = (left + right) / 2;
  honey.setAttribute("d", `M${left} 150c${(mid - left) * 0.35} 14 ${(right - mid) * 1.65} 14 ${right - left} 0`);
}
