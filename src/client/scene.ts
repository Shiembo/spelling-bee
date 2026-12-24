import { christmasOn } from "./season";

export function sceneHtml(): string {
  const snow = christmasOn()
    ? `<div class="snow" aria-hidden="true">${Array.from({ length: 18 }, (_, i) => `<i style="--i:${i}"></i>`).join("")}</div>
       <div class="fairy" aria-hidden="true">${Array.from({ length: 14 }, (_, i) => `<i style="--i:${i}"></i>`).join("")}</div>`
    : "";
  return `
    <div class="scene" aria-hidden="true">
      <div class="sky"></div>
      <svg class="scene-art" viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice" width="100%" height="100%">
        <defs>
          <linearGradient id="dusk" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#16324f"/>
            <stop offset="0.45" stop-color="#1d6a78"/>
            <stop offset="1" stop-color="#0e3b45"/>
          </linearGradient>
          <radialGradient id="glow" cx="50%" cy="40%" r="50%">
            <stop offset="0" stop-color="#ffd56a" stop-opacity="0.95"/>
            <stop offset="1" stop-color="#ffc53d" stop-opacity="0"/>
          </radialGradient>
        </defs>
        <rect width="1200" height="800" fill="url(#dusk)"/>
        <circle cx="980" cy="120" r="70" fill="#ffe7a3" opacity="0.9"/>
        <circle cx="980" cy="120" r="120" fill="url(#glow)"/>
        <g class="layer-far">
          <ellipse cx="180" cy="640" rx="260" ry="90" fill="#145864"/>
          <ellipse cx="980" cy="660" rx="300" ry="100" fill="#124e5c"/>
        </g>
        <g class="layer-hive">
          <ellipse cx="600" cy="430" rx="210" ry="250" fill="#c9841a"/>
          <ellipse cx="600" cy="430" rx="188" ry="228" fill="#f0b429"/>
          <path d="M430 360h340M418 430h364M430 500h340" stroke="#a86b10" stroke-width="10" stroke-linecap="round"/>
          <ellipse cx="600" cy="560" rx="46" ry="58" fill="#5a3208"/>
          ${christmasOn() ? `<path d="M430 250c40-36 300-36 340 0-30 18-310 18-340 0Z" fill="#f7fbff"/>` : ""}
          <path class="drip" d="M470 250c0 40 8 70 0 96" stroke="#ffc53d" stroke-width="14" stroke-linecap="round" fill="none"/>
          <path class="drip drip-2" d="M730 248c0 36-6 64 2 90" stroke="#ffb020" stroke-width="12" stroke-linecap="round" fill="none"/>
        </g>
        <g class="layer-near">
          <path d="M0 800V620c80-40 140 10 200-10 70-24 90 30 160 8 40 40 20 90 40 182Z" fill="#0f4a38"/>
          <path d="M1200 800V600c-90-30-130 20-210 0-60-16-80 24-140 10 20 70 10 120 0 190Z" fill="#146348"/>
          <ellipse cx="90" cy="700" rx="70" ry="28" fill="#1f7a52"/>
          <ellipse cx="1120" cy="690" rx="80" ry="30" fill="#1b6e4c"/>
        </g>
      </svg>
      <div class="flies" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></div>
      ${snow}
    </div>
  `;
}
