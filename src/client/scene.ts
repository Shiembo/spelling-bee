import { christmasOn } from "./season";

function flakes(): string {
  return Array.from({ length: 22 }, (_, i) => {
    const left = (i * 37 + 11) % 100;
    const size = 4 + ((i * 5) % 9);
    const delay = -((i * 0.7) % 8);
    const duration = 7 + (i % 6);
    return `<i style="left:${left}%;width:${size}px;height:${size}px;animation-delay:${delay}s;animation-duration:${duration}s"></i>`;
  }).join("");
}

function bulbs(): string {
  const colors = ["#ffd56a", "#ff8d7a", "#7ddea0", "#fff4cc"];
  const bulbs = Array.from({ length: 11 }, (_, i) => {
    const x = 20 + i * 36;
    const y = 18 + (i % 2) * 10;
    return `<circle cx="${x}" cy="${y + 8}" r="6" fill="${colors[i % colors.length]}" stroke="#1a1408" stroke-width="1.5"/>`;
  }).join("");
  return `<svg class="fairy" viewBox="0 0 400 40" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><path d="M0 8 C 40 28, 80 0, 120 16 S 200 28, 240 10 S 320 26, 400 8" fill="none" stroke="#1a1408" stroke-width="2"/>${bulbs}</svg>`;
}

function hive(): string {
  const snow = christmasOn()
    ? `<path d="M455 292c30-46 260-50 300-4 8 18-18 28-46 22-70-16-150-14-214 4-28 8-48-4-40-22Z" fill="#f7fbff"/>`
    : "";
  return `
    <g class="layer-hive">
      <ellipse cx="600" cy="620" rx="250" ry="36" fill="#0a3038" opacity="0.35"/>
      <path d="M430 560c-20-150 40-280 170-310 140-32 250 70 250 230 0 120-70 190-210 190-120 0-190-40-210-110Z" fill="#b87412"/>
      <path d="M455 545c-12-130 36-246 150-274 124-28 220 64 220 206 0 104-62 166-186 166-104 0-168-36-184-98Z" fill="#f0b429"/>
      <path d="M470 360c70-28 190-30 270 4" fill="none" stroke="#ffe08a" stroke-width="16" stroke-linecap="round" opacity="0.85"/>
      <path d="M448 430c90 22 230 22 320-2" fill="none" stroke="#c9841a" stroke-width="18" stroke-linecap="round"/>
      <path d="M456 500c86 20 220 18 304-4" fill="none" stroke="#c9841a" stroke-width="18" stroke-linecap="round"/>
      <path d="M478 560c70 16 180 14 250-4" fill="none" stroke="#a86b10" stroke-width="16" stroke-linecap="round"/>
      <ellipse cx="610" cy="575" rx="42" ry="54" fill="#5a3208"/>
      <ellipse cx="610" cy="568" rx="28" ry="36" fill="#3d2208"/>
      ${snow}
      <path class="drip" d="M452 318c-6 28 2 52-4 78" stroke="#ffc53d" stroke-width="16" stroke-linecap="round" fill="none"/>
      <circle cx="448" cy="404" r="10" fill="#ffc53d"/>
      <path class="drip drip-2" d="M742 330c4 26-2 48 4 70" stroke="#ffb020" stroke-width="12" stroke-linecap="round" fill="none"/>
    </g>
  `;
}

export function sceneHtml(home = false): string {
  const snow = christmasOn() ? `<div class="snow" aria-hidden="true">${flakes()}</div>${bulbs()}` : "";
  return `
    <div class="scene ${home ? "scene-home" : "scene-game"}" aria-hidden="true">
      <div class="sky"></div>
      <svg class="scene-art" viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice" width="100%" height="100%">
        <defs>
          <linearGradient id="dusk" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#16324f"/>
            <stop offset="0.5" stop-color="#1d6a78"/>
            <stop offset="1" stop-color="#0e3b45"/>
          </linearGradient>
        </defs>
        <rect width="1200" height="800" fill="url(#dusk)"/>
        <circle cx="980" cy="110" r="54" fill="#ffe7a3"/>
        <g class="layer-far">
          <ellipse cx="160" cy="680" rx="280" ry="80" fill="#145864"/>
          <ellipse cx="1040" cy="700" rx="260" ry="70" fill="#124e5c"/>
        </g>
        ${home ? hive() : `<g class="layer-far"><ellipse cx="600" cy="760" rx="420" ry="70" fill="#123f4c"/></g>`}
        <g class="layer-near">
          <path d="M0 800V680c90-30 150 16 230 0 40 36 10 70 20 120Z" fill="#0f4a38"/>
          <path d="M1200 800V670c-80-24-140 18-220 2 16 50 8 90 0 128Z" fill="#146348"/>
        </g>
      </svg>
      <div class="flies" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
      ${snow}
    </div>
  `;
}
