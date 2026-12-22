import type { CompanionCharacterId } from "./companion-character";

export interface CompanionOrbitMotif {
  id: string;
  label: string;
  src: string;
  sizeBoost?: number;
  glowColor?: string;
}

export interface CompanionOrbitSpec {
  characterId: CompanionCharacterId;
  useGhostAsset: boolean;
  motifs: readonly [
    CompanionOrbitMotif,
    CompanionOrbitMotif,
    CompanionOrbitMotif,
    CompanionOrbitMotif,
  ];
}

export const GHOST_FALLBACK_SVG =
  `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 26'%3E` +
  `%3Cpath d='M10 1C5.58 1 2 4.58 2 9v12l2.5-2.5 2.5 2.5 2.5-2.5 2.5 2.5 2.5-2.5 2.5 2.5V9C18 4.58 14.42 1 10 1z' fill='white'/%3E` +
  `%3Ccircle cx='7.5' cy='9.5' r='1.5' fill='%23111'/%3E` +
  `%3Ccircle cx='12.5' cy='9.5' r='1.5' fill='%23111'/%3E` +
  `%3C/svg%3E`;

function svgDataUri(innerSvg: string, viewBox = "0 0 24 24"): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${innerSvg}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

// ── Yae Miko: Pink & white sakura blossoms ──────────────────────────────────
const SAKURA_PINK = svgDataUri(
  `<g transform="translate(12 12)">` +
    `<g fill="#f9a8d4" stroke="#ec4899" stroke-width="0.65">` +
    `<path d="M0 -1.4 C-2.6 -4.8 -3.4 -9.4 -0.9 -10.4 L0 -8.7 L0.9 -10.4 C3.4 -9.4 2.6 -4.8 0 -1.4Z"/>` +
    `<path d="M0 -1.4 C-2.6 -4.8 -3.4 -9.4 -0.9 -10.4 L0 -8.7 L0.9 -10.4 C3.4 -9.4 2.6 -4.8 0 -1.4Z" transform="rotate(72)"/>` +
    `<path d="M0 -1.4 C-2.6 -4.8 -3.4 -9.4 -0.9 -10.4 L0 -8.7 L0.9 -10.4 C3.4 -9.4 2.6 -4.8 0 -1.4Z" transform="rotate(144)"/>` +
    `<path d="M0 -1.4 C-2.6 -4.8 -3.4 -9.4 -0.9 -10.4 L0 -8.7 L0.9 -10.4 C3.4 -9.4 2.6 -4.8 0 -1.4Z" transform="rotate(216)"/>` +
    `<path d="M0 -1.4 C-2.6 -4.8 -3.4 -9.4 -0.9 -10.4 L0 -8.7 L0.9 -10.4 C3.4 -9.4 2.6 -4.8 0 -1.4Z" transform="rotate(288)"/>` +
    `</g>` +
    `<circle r="2.2" fill="#fde047" stroke="#f472b6" stroke-width="0.6"/>` +
    `<circle cx="-1" cy="-0.8" r="0.55" fill="#fff"/>` +
    `</g>`,
);

const SAKURA_WHITE = svgDataUri(
  `<g transform="translate(12 12) rotate(18)">` +
    `<g fill="#fff5f9" stroke="#f9a8d4" stroke-width="0.7">` +
    `<path d="M0 -1.4 C-2.5 -4.6 -3.3 -9.1 -0.9 -10.1 L0 -8.5 L0.9 -10.1 C3.3 -9.1 2.5 -4.6 0 -1.4Z"/>` +
    `<path d="M0 -1.4 C-2.5 -4.6 -3.3 -9.1 -0.9 -10.1 L0 -8.5 L0.9 -10.1 C3.3 -9.1 2.5 -4.6 0 -1.4Z" transform="rotate(72)"/>` +
    `<path d="M0 -1.4 C-2.5 -4.6 -3.3 -9.1 -0.9 -10.1 L0 -8.5 L0.9 -10.1 C3.3 -9.1 2.5 -4.6 0 -1.4Z" transform="rotate(144)"/>` +
    `<path d="M0 -1.4 C-2.5 -4.6 -3.3 -9.1 -0.9 -10.1 L0 -8.5 L0.9 -10.1 C3.3 -9.1 2.5 -4.6 0 -1.4Z" transform="rotate(216)"/>` +
    `<path d="M0 -1.4 C-2.5 -4.6 -3.3 -9.1 -0.9 -10.1 L0 -8.5 L0.9 -10.1 C3.3 -9.1 2.5 -4.6 0 -1.4Z" transform="rotate(288)"/>` +
    `</g>` +
    `<circle r="2" fill="#fbcfe8"/>` +
    `<circle r="1.1" fill="#fef08a"/>` +
    `</g>`,
);

// ── Lily: White lilies ──────────────────────────────────────────────────────
const WHITE_LILY_BLOOM = svgDataUri(
  `<g transform="translate(12 12)">` +
    `<g fill="#ffffff" stroke="#cbd5e1" stroke-width="0.65">` +
    `<path d="M0 -1 C-2.3 -4 -2.2 -8.2 0 -10.8 C2.2 -8.2 2.3 -4 0 -1Z"/>` +
    `<path d="M0 -1 C-2.3 -4 -2.2 -8.2 0 -10.8 C2.2 -8.2 2.3 -4 0 -1Z" transform="rotate(60)"/>` +
    `<path d="M0 -1 C-2.3 -4 -2.2 -8.2 0 -10.8 C2.2 -8.2 2.3 -4 0 -1Z" transform="rotate(120)"/>` +
    `<path d="M0 -1 C-2.3 -4 -2.2 -8.2 0 -10.8 C2.2 -8.2 2.3 -4 0 -1Z" transform="rotate(180)"/>` +
    `<path d="M0 -1 C-2.3 -4 -2.2 -8.2 0 -10.8 C2.2 -8.2 2.3 -4 0 -1Z" transform="rotate(240)"/>` +
    `<path d="M0 -1 C-2.3 -4 -2.2 -8.2 0 -10.8 C2.2 -8.2 2.3 -4 0 -1Z" transform="rotate(300)"/>` +
    `</g>` +
    `<circle r="2.2" fill="#ecfccb"/>` +
    `<circle cx="-1.5" cy="-1.2" r="0.7" fill="#facc15"/>` +
    `<circle cx="1.6" cy="-1" r="0.7" fill="#facc15"/>` +
    `<circle cx="0" cy="1.8" r="0.7" fill="#facc15"/>` +
    `</g>`,
);

const WHITE_LILY_TRUMPET = svgDataUri(
  `<g transform="translate(12 12) rotate(-14)">` +
    `<path d="M0 9 C0 4 0 2 0 0" stroke="#86efac" stroke-width="1.3" stroke-linecap="round"/>` +
    `<path d="M0 3 C-5.5 0 -8 -5 -6 -9 C-3 -7.5 -1 -4 0 -1 C1 -4 3 -7.5 6 -9 C8 -5 5.5 0 0 3Z" fill="#ffffff" stroke="#cbd5e1" stroke-width="0.7"/>` +
    `<path d="M0 2.5 C-2.5 -2 -2.2 -7 0 -10.2 C2.2 -7 2.5 -2 0 2.5Z" fill="#f8fafc" stroke="#e2e8f0" stroke-width="0.6"/>` +
    `<path d="M0 1 L-2.2 -4.5 M0 1 L0 -5.5 M0 1 L2.2 -4.5" stroke="#fde047" stroke-width="0.8" stroke-linecap="round"/>` +
    `<circle cx="-2.2" cy="-4.7" r="0.85" fill="#f59e0b"/>` +
    `<circle cx="0" cy="-5.7" r="0.85" fill="#f59e0b"/>` +
    `<circle cx="2.2" cy="-4.7" r="0.85" fill="#f59e0b"/>` +
    `</g>`,
);

// ── Robin: White feathers & musical notes ───────────────────────────────────
const ROBIN_WHITE_FEATHER = svgDataUri(
  `<g transform="translate(12 12) rotate(-18)">` +
    `<path d="M-2 9 C-6 3 -6.5 -4.5 1 -10 C5.5 -5 5.5 2 1 6.5 C-0.5 7.8 -1.2 8.4 -2 9Z" fill="#ffffff" stroke="#c7d2fe" stroke-width="0.75"/>` +
    `<path d="M-3.2 2 L-0.4 0.5 M-3.6 -2 L0 -3.2 M3.5 -2.5 L0.6 -1.5" stroke="#e0e7ff" stroke-width="0.7" stroke-linecap="round"/>` +
    `<path d="M-2.8 10.5 C-1 4 0.2 -2 1.2 -9.2" fill="none" stroke="#fde68a" stroke-width="0.95" stroke-linecap="round"/>` +
    `</g>`,
);

const ROBIN_MUSIC_NOTE = svgDataUri(
  `<g fill="#fef9c3" stroke="#f59e0b" stroke-width="0.55">` +
    `<path d="M9.5 16.5 V5.2 L19 3.2 V14" fill="none" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<path d="M9.5 7.4 L19 5.4" fill="none" stroke="#fde047" stroke-width="1.6" stroke-linecap="round"/>` +
    `<ellipse cx="7.2" cy="17.2" rx="3.1" ry="2.2" transform="rotate(-18 7.2 17.2)" fill="#ffffff"/>` +
    `<ellipse cx="16.7" cy="14.7" rx="3.1" ry="2.2" transform="rotate(-18 16.7 14.7)" fill="#fef08a"/>` +
    `</g>`,
);

// ── Yangyang: Wintry bell & cloud perch ─────────────────────────────────────
const YANGYANG_WINTRY_BELL = svgDataUri(
  `<g>` +
    `<path d="M16 3.5 C12 3.5 10.5 6 10.5 8" fill="none" stroke="#7dd3fc" stroke-width="1.3" stroke-linecap="round"/>` +
    `<path d="M10.5 7.2 C7.2 7.5 5.2 11 4.2 15.8 C6.8 14.6 8.6 15.8 10.5 17.5 C12.4 15.8 14.2 14.6 16.8 15.8 C15.8 11 13.8 7.5 10.5 7.2Z" fill="#e0f2fe" stroke="#38bdf8" stroke-width="0.85" stroke-linejoin="round"/>` +
    `<path d="M10.5 7.8 C9 10.2 8.5 13 9 15.6 M10.5 7.8 C12 10.2 12.5 13 12 15.6" fill="none" stroke="#bae6fd" stroke-width="0.7"/>` +
    `<circle cx="10.5" cy="17.8" r="1.5" fill="#fef08a" stroke="#38bdf8" stroke-width="0.5"/>` +
    `<path d="M15.8 3.6 C18 4.2 19.5 6 18.8 7.6 C17 7.4 15.8 5.8 15.8 3.6Z" fill="#7dd3fc"/>` +
    `</g>`,
);

const YANGYANG_CLOUD_PERCH = svgDataUri(
  `<g>` +
    `<path d="M5.5 17.5 H18.2 C20.2 17.5 21.5 16 21.5 14.2 C21.5 12.6 20.3 11.3 18.8 11.1 C18.3 8.7 16.2 7 13.7 7 C11.6 7 9.8 8.2 9 10 C8.4 9.7 7.8 9.6 7.1 9.6 C4.9 9.6 3.2 11.3 3.2 13.5 C3.2 15.7 4.2 17.5 5.5 17.5Z" fill="#f0f9ff" stroke="#7dd3fc" stroke-width="0.9"/>` +
    `<path d="M10.5 10.2 C11.8 6.8 14.8 5.2 17.5 5.8 C15.8 7.2 15.2 8.6 15.8 10.4" fill="#bae6fd" stroke="#38bdf8" stroke-width="0.75" stroke-linejoin="round"/>` +
    `<circle cx="15.3" cy="7.1" r="0.65" fill="#0369a1"/>` +
    `<path d="M6.8 14.8 C8.5 13.8 10.5 15.4 12.5 14.5 C14.5 13.6 16.2 15 18 14.4" fill="none" stroke="#93c5fd" stroke-width="0.9" stroke-linecap="round"/>` +
    `</g>`,
);

// ── Phrolova: Red spider lily (Lycoris radiata) ─────────────────────────────
const RED_SPIDER_LILY_A = svgDataUri(
  `<g transform="translate(12 13)">` +
    `<g fill="none" stroke="#fca5a5" stroke-width="0.75" stroke-linecap="round">` +
    `<path d="M0 0 C-2 -4.5 -5.5 -8.5 -8.5 -7.8"/>` +
    `<path d="M0 0 C-1 -5.5 -2.5 -10.2 -4.5 -10.8"/>` +
    `<path d="M0 0 C0.5 -5.5 2 -10.2 4.5 -10.8"/>` +
    `<path d="M0 0 C2.5 -4.5 6 -8.2 8.8 -7.2"/>` +
    `</g>` +
    `<g fill="#ef4444" stroke="#991b1b" stroke-width="0.55">` +
    `<path d="M0 1 C-3 -1 -6.5 -1.5 -9.5 1.2 C-6.8 2.8 -3.2 2.4 0 1Z"/>` +
    `<path d="M0 1 C-2.2 -2.4 -4.8 -5.4 -8 -5.4 C-6.2 -2.2 -3 -0.2 0 1Z"/>` +
    `<path d="M0 1 C-1 -2.5 -0.8 -6.5 0 -9.5 C1.4 -6.5 1.4 -2.5 0 1Z"/>` +
    `<path d="M0 1 C2.2 -2.4 4.8 -5.4 8 -5.4 C6.2 -2.2 3 -0.2 0 1Z"/>` +
    `<path d="M0 1 C3 -1 6.5 -1.5 9.5 1.2 C6.8 2.8 3.2 2.4 0 1Z"/>` +
    `<path d="M0 1 C-2 3.2 -3.5 6 -2.5 8.5 C-0.5 6.8 0 4 0 1Z"/>` +
    `<path d="M0 1 C2 3.2 3.5 6 2.5 8.5 C0.5 6.8 0 4 0 1Z"/>` +
    `</g>` +
    `<circle cx="-8.6" cy="-7.8" r="0.8" fill="#fef08a"/>` +
    `<circle cx="-4.5" cy="-10.8" r="0.8" fill="#fef08a"/>` +
    `<circle cx="4.5" cy="-10.8" r="0.8" fill="#fef08a"/>` +
    `<circle cx="8.8" cy="-7.2" r="0.8" fill="#fef08a"/>` +
    `<circle cy="1" r="1.4" fill="#b91c1c"/>` +
    `</g>`,
);

const RED_SPIDER_LILY_B = svgDataUri(
  `<g transform="translate(12 13) rotate(14)">` +
    `<g fill="none" stroke="#fda4af" stroke-width="0.75" stroke-linecap="round">` +
    `<path d="M0 0 C-3 -4.5 -7.5 -7.5 -9.5 -5.8"/>` +
    `<path d="M0 0 C-0.5 -5.5 -1.5 -10 0 -11"/>` +
    `<path d="M0 0 C3 -4.5 7.5 -7.5 9.5 -5.8"/>` +
    `</g>` +
    `<g fill="#f43f5e" stroke="#9f1239" stroke-width="0.55">` +
    `<path d="M0 1 C-3 -0.8 -6.8 -1 -9.2 2 C-6.2 3.4 -3 2.5 0 1Z"/>` +
    `<path d="M0 1 C-2 -3 -4 -6.4 -6.8 -7 C-5.5 -3.4 -2.8 -0.6 0 1Z"/>` +
    `<path d="M0 1 C2 -3 4 -6.4 6.8 -7 C5.5 -3.4 2.8 -0.6 0 1Z"/>` +
    `<path d="M0 1 C3 -0.8 6.8 -1 9.2 2 C6.2 3.4 3 2.5 0 1Z"/>` +
    `<path d="M0 1 C-1.6 3.6 -2.4 6.4 -1.4 8.6 C0.4 6.6 0.4 3.6 0 1Z"/>` +
    `</g>` +
    `<circle cx="-9.5" cy="-5.8" r="0.8" fill="#fde047"/>` +
    `<circle cx="0" cy="-11" r="0.8" fill="#fde047"/>` +
    `<circle cx="9.5" cy="-5.8" r="0.8" fill="#fde047"/>` +
    `<circle cy="1" r="1.4" fill="#be123c"/>` +
    `</g>`,
);

// ── Furina: Blue bubbles ────────────────────────────────────────────────────
const FURINA_BUBBLE_BIG = svgDataUri(
  `<defs><radialGradient id="fb1" cx="35%" cy="30%" r="70%">` +
    `<stop offset="0%" stop-color="#ffffff" stop-opacity="0.92"/>` +
    `<stop offset="35%" stop-color="#7dd3fc" stop-opacity="0.55"/>` +
    `<stop offset="80%" stop-color="#2563eb" stop-opacity="0.65"/>` +
    `<stop offset="100%" stop-color="#38bdf8" stop-opacity="0.95"/>` +
    `</radialGradient></defs>` +
    `<circle cx="12" cy="12" r="8.6" fill="url(#fb1)" stroke="#bae6fd" stroke-width="1"/>` +
    `<path d="M7.4 9.2 C8.2 6.8 10.2 5.7 12.6 5.9" fill="none" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round"/>` +
    `<circle cx="15.5" cy="15.6" r="1.1" fill="#e0f2fe" opacity="0.85"/>`,
);

const FURINA_BUBBLE_PAIR = svgDataUri(
  `<defs><radialGradient id="fb2" cx="32%" cy="28%" r="70%">` +
    `<stop offset="0%" stop-color="#ffffff" stop-opacity="0.95"/>` +
    `<stop offset="45%" stop-color="#60a5fa" stop-opacity="0.52"/>` +
    `<stop offset="100%" stop-color="#0284c7" stop-opacity="0.92"/>` +
    `</radialGradient></defs>` +
    `<circle cx="10.2" cy="13.2" r="6.8" fill="url(#fb2)" stroke="#bae6fd" stroke-width="0.95"/>` +
    `<path d="M6.8 11 C7.4 9.2 8.8 8.4 10.6 8.5" fill="none" stroke="#ffffff" stroke-width="1.35" stroke-linecap="round"/>` +
    `<circle cx="17.8" cy="7.2" r="3.4" fill="url(#fb2)" stroke="#e0f2fe" stroke-width="0.8"/>` +
    `<circle cx="16.7" cy="6.1" r="0.85" fill="#ffffff"/>`,
);

// ── Sandrone: Teacups & brass gears ─────────────────────────────────────────
const SANDRONE_TEACUP = svgDataUri(
  `<g>` +
    `<path d="M9.5 4.2 C8.8 5.4 10.4 6 9.6 7.2 M13 3.6 C12.3 4.8 13.9 5.4 13.1 6.7" fill="none" stroke="#fde68a" stroke-width="0.9" stroke-linecap="round" opacity="0.9"/>` +
    `<path d="M5 9 H16.5 V12.6 C16.5 15.8 13.9 18 10.75 18 C7.6 18 5 15.8 5 12.6 Z" fill="#fef9f3" stroke="#d97706" stroke-width="1"/>` +
    `<path d="M16.5 10.2 H18.4 C19.9 10.2 20.8 11.2 20.8 12.5 C20.8 13.9 19.8 14.9 18.2 14.9 H16.2" fill="none" stroke="#f59e0b" stroke-width="1.3" stroke-linecap="round"/>` +
    `<path d="M5.6 11.2 H15.9" stroke="#f59e0b" stroke-width="0.9"/>` +
    `<ellipse cx="11" cy="19.3" rx="7.6" ry="1.8" fill="#fde68a" stroke="#b45309" stroke-width="0.8"/>` +
    `</g>`,
);

const SANDRONE_GEAR = svgDataUri(
  `<g transform="translate(12 12)">` +
    `<path d="M-1.8 -10 H1.8 L2.4 -7.5 L4.6 -6.6 L6.8 -8 L9.2 -5.6 L7.8 -3.4 L8.7 -1.2 L11 -0.6 V1.8 L8.7 2.4 L7.8 4.6 L9.2 6.8 L6.8 9.2 L4.6 7.8 L2.4 8.7 L1.8 11 H-1.8 L-2.4 8.7 L-4.6 7.8 L-6.8 9.2 L-9.2 6.8 L-7.8 4.6 L-8.7 2.4 L-11 1.8 V-0.6 L-8.7 -1.2 L-7.8 -3.4 L-9.2 -5.6 L-6.8 -8 L-4.6 -6.6 L-2.4 -7.5 Z" fill="#f59e0b" stroke="#78350f" stroke-width="0.85" stroke-linejoin="round"/>` +
    `<circle r="4.2" fill="#451a03" stroke="#fde68a" stroke-width="1.1"/>` +
    `<circle r="1.6" fill="#fbbf24"/>` +
    `</g>`,
);

// ── Perlica: Feathers matching her golden-amber & charcoal-slate palette ────
const PERLICA_FEATHER_GOLD = svgDataUri(
  `<g transform="translate(12 12) rotate(-22)">` +
    `<path d="M-1.5 9.5 C-5.8 3.5 -6.2 -4.8 1.2 -10.2 C5.6 -5.2 5.4 2.2 1.2 6.8 C0 8 -0.8 8.8 -1.5 9.5Z" fill="#facc15" stroke="#854d0e" stroke-width="0.75"/>` +
    `<path d="M1.2 -10.2 C4.2 -6.5 4.8 -1.2 2.4 3.5 C1.6 1 0.8 -2.8 1.2 -10.2Z" fill="#fef08a"/>` +
    `<path d="M-2.2 10.6 C-0.8 4 0.3 -2.2 1.2 -9.4" fill="none" stroke="#1e293b" stroke-width="1" stroke-linecap="round"/>` +
    `</g>`,
);

const PERLICA_FEATHER_SLATE = svgDataUri(
  `<g transform="translate(12 12) rotate(18)">` +
    `<path d="M-1.5 9.5 C-5.8 3.5 -6.2 -4.8 1.2 -10.2 C5.6 -5.2 5.4 2.2 1.2 6.8 C0 8 -0.8 8.8 -1.5 9.5Z" fill="#334155" stroke="#facc15" stroke-width="0.8"/>` +
    `<path d="M-3.5 -3.5 C-2 -7.4 -0.4 -9.2 1.2 -10.2 C3.4 -7.8 4.4 -4.8 3.8 -2 C1.8 -3.2 -1.2 -3.6 -3.5 -3.5Z" fill="#fde047"/>` +
    `<path d="M-2.2 10.6 C-0.8 4 0.3 -2.2 1.2 -9.4" fill="none" stroke="#fef9c3" stroke-width="0.95" stroke-linecap="round"/>` +
    `</g>`,
);

// ── Frieren: Blue & white flowers (Blue-Moon Weed & white blossoms) ─────────
const FRIEREN_BLUE_FLOWER = svgDataUri(
  `<g transform="translate(12 12)">` +
    `<g fill="#60a5fa" stroke="#dbeafe" stroke-width="0.65">` +
    `<path d="M0 -1.2 C-2.6 -3.8 -2.6 -8 0 -10.4 C2.6 -8 2.6 -3.8 0 -1.2Z"/>` +
    `<path d="M0 -1.2 C-2.6 -3.8 -2.6 -8 0 -10.4 C2.6 -8 2.6 -3.8 0 -1.2Z" transform="rotate(72)"/>` +
    `<path d="M0 -1.2 C-2.6 -3.8 -2.6 -8 0 -10.4 C2.6 -8 2.6 -3.8 0 -1.2Z" transform="rotate(144)"/>` +
    `<path d="M0 -1.2 C-2.6 -3.8 -2.6 -8 0 -10.4 C2.6 -8 2.6 -3.8 0 -1.2Z" transform="rotate(216)"/>` +
    `<path d="M0 -1.2 C-2.6 -3.8 -2.6 -8 0 -10.4 C2.6 -8 2.6 -3.8 0 -1.2Z" transform="rotate(288)"/>` +
    `</g>` +
    `<circle r="2.3" fill="#eff6ff"/>` +
    `<circle r="1.2" fill="#fde047"/>` +
    `</g>`,
);

const FRIEREN_WHITE_FLOWER = svgDataUri(
  `<g transform="translate(12 12) rotate(22)">` +
    `<g fill="#ffffff" stroke="#93c5fd" stroke-width="0.7">` +
    `<path d="M0 -1.2 C-2.8 -3.6 -3 -7.8 0 -9.8 C3 -7.8 2.8 -3.6 0 -1.2Z"/>` +
    `<path d="M0 -1.2 C-2.8 -3.6 -3 -7.8 0 -9.8 C3 -7.8 2.8 -3.6 0 -1.2Z" transform="rotate(72)"/>` +
    `<path d="M0 -1.2 C-2.8 -3.6 -3 -7.8 0 -9.8 C3 -7.8 2.8 -3.6 0 -1.2Z" transform="rotate(144)"/>` +
    `<path d="M0 -1.2 C-2.8 -3.6 -3 -7.8 0 -9.8 C3 -7.8 2.8 -3.6 0 -1.2Z" transform="rotate(216)"/>` +
    `<path d="M0 -1.2 C-2.8 -3.6 -3 -7.8 0 -9.8 C3 -7.8 2.8 -3.6 0 -1.2Z" transform="rotate(288)"/>` +
    `</g>` +
    `<circle r="2.2" fill="#fde047" stroke="#f59e0b" stroke-width="0.5"/>` +
    `</g>`,
);

// ── Denia (WuWa): Ascension Flower (Dream of Stars) ─────────────────────────
const DENIA_DREAM_OF_STARS_A = svgDataUri(
  `<g transform="translate(12 12)">` +
    `<g fill="#f9a8d4" stroke="#fdf2f8" stroke-width="0.65">` +
    `<path d="M0 -1.5 L-2.6 -5.2 L0 -10.8 L2.6 -5.2 Z"/>` +
    `<path d="M0 -1.5 L-2.6 -5.2 L0 -10.8 L2.6 -5.2 Z" transform="rotate(72)"/>` +
    `<path d="M0 -1.5 L-2.6 -5.2 L0 -10.8 L2.6 -5.2 Z" transform="rotate(144)"/>` +
    `<path d="M0 -1.5 L-2.6 -5.2 L0 -10.8 L2.6 -5.2 Z" transform="rotate(216)"/>` +
    `<path d="M0 -1.5 L-2.6 -5.2 L0 -10.8 L2.6 -5.2 Z" transform="rotate(288)"/>` +
    `</g>` +
    `<path d="M0 -4.2 L1.1 -1.1 L4.2 0 L1.1 1.1 L0 4.2 L-1.1 1.1 L-4.2 0 L-1.1 -1.1 Z" fill="#fffbeb" stroke="#f472b6" stroke-width="0.45"/>` +
    `<circle cx="-7.5" cy="-7" r="0.85" fill="#fef08a"/>` +
    `<circle cx="7.8" cy="-6.2" r="0.7" fill="#ffffff"/>` +
    `</g>`,
);

const DENIA_DREAM_OF_STARS_B = svgDataUri(
  `<g transform="translate(12 12) rotate(36)">` +
    `<g fill="#fbcfe8" stroke="#ec4899" stroke-width="0.65">` +
    `<path d="M0 -1.2 C-2.4 -4.5 -2 -7.8 0 -10.2 C2 -7.8 2.4 -4.5 0 -1.2Z"/>` +
    `<path d="M0 -1.2 C-2.4 -4.5 -2 -7.8 0 -10.2 C2 -7.8 2.4 -4.5 0 -1.2Z" transform="rotate(72)"/>` +
    `<path d="M0 -1.2 C-2.4 -4.5 -2 -7.8 0 -10.2 C2 -7.8 2.4 -4.5 0 -1.2Z" transform="rotate(144)"/>` +
    `<path d="M0 -1.2 C-2.4 -4.5 -2 -7.8 0 -10.2 C2 -7.8 2.4 -4.5 0 -1.2Z" transform="rotate(216)"/>` +
    `<path d="M0 -1.2 C-2.4 -4.5 -2 -7.8 0 -10.2 C2 -7.8 2.4 -4.5 0 -1.2Z" transform="rotate(288)"/>` +
    `</g>` +
    `<circle r="2.1" fill="#fef08a"/>` +
    `<circle r="0.9" fill="#ffffff"/>` +
    `</g>`,
);

// ── Columbina: Lore Flower (Moon-Prayer Blossom) ────────────────────────────
const COLUMBINA_MOON_PRAYER_A = svgDataUri(
  `<g transform="translate(12 12)">` +
    `<g fill="#f5d0fe" stroke="#c026d3" stroke-width="0.65">` +
    `<path d="M0 -1.2 C-3.2 -4.2 -3 -8.2 0 -10.6 C3 -8.2 3.2 -4.2 0 -1.2Z"/>` +
    `<path d="M0 -1.2 C-3.2 -4.2 -3 -8.2 0 -10.6 C3 -8.2 3.2 -4.2 0 -1.2Z" transform="rotate(60)"/>` +
    `<path d="M0 -1.2 C-3.2 -4.2 -3 -8.2 0 -10.6 C3 -8.2 3.2 -4.2 0 -1.2Z" transform="rotate(120)"/>` +
    `<path d="M0 -1.2 C-3.2 -4.2 -3 -8.2 0 -10.6 C3 -8.2 3.2 -4.2 0 -1.2Z" transform="rotate(180)"/>` +
    `<path d="M0 -1.2 C-3.2 -4.2 -3 -8.2 0 -10.6 C3 -8.2 3.2 -4.2 0 -1.2Z" transform="rotate(240)"/>` +
    `<path d="M0 -1.2 C-3.2 -4.2 -3 -8.2 0 -10.6 C3 -8.2 3.2 -4.2 0 -1.2Z" transform="rotate(300)"/>` +
    `</g>` +
    `<path d="M1.2 -3.1 A3.3 3.3 0 1 0 1.2 3.1 A2.4 2.4 0 1 1 1.2 -3.1 Z" fill="#fef9c3"/>` +
    `</g>`,
);

const COLUMBINA_MOON_PRAYER_B = svgDataUri(
  `<g transform="translate(12 12) rotate(18)">` +
    `<g fill="#fae8ff" stroke="#d946ef" stroke-width="0.65">` +
    `<path d="M0 7 C-5 4 -7.5 -2 -5.2 -7.8 C-2.2 -5.5 -0.8 -2 0 1 C0.8 -2 2.2 -5.5 5.2 -7.8 C7.5 -2 5 4 0 7Z"/>` +
    `<path d="M0 5 C-2.8 -0.5 -2.6 -6.5 0 -10.2 C2.6 -6.5 2.8 -0.5 0 5Z" fill="#f0abfc"/>` +
    `</g>` +
    `<circle cx="0" cy="-2.2" r="1.8" fill="#ffffff"/>` +
    `<circle cx="0" cy="-2.2" r="0.9" fill="#fde047"/>` +
    `</g>`,
);

// ── Zibai: Jade crystals & Glaze Lily ───────────────────────────────────────
const ZIBAI_JADE_CRYSTAL = svgDataUri(
  `<g>` +
    `<polygon points="12,2.2 17.5,7.2 16,17.2 12,21.5 8,17.2 6.5,7.2" fill="#10b981" stroke="#a7f3d0" stroke-width="0.9" stroke-linejoin="round"/>` +
    `<polygon points="12,2.2 17.5,7.2 12,11.8 6.5,7.2" fill="#6ee7b7"/>` +
    `<polygon points="12,11.8 17.5,7.2 16,17.2 12,21.5" fill="#059669"/>` +
    `<polygon points="6.2,10.8 9.2,13.2 8.2,19.4 4.8,17.2" fill="#34d399" stroke="#d1fae5" stroke-width="0.65" stroke-linejoin="round"/>` +
    `<path d="M10.4 6.2 L12 4.4 L13.4 6.2" fill="none" stroke="#ffffff" stroke-width="0.85" stroke-linecap="round"/>` +
    `</g>`,
);

const ZIBAI_GLAZE_LILY = svgDataUri(
  `<g transform="translate(12 12)">` +
    `<g fill="#67e8f9" stroke="#cffafe" stroke-width="0.65">` +
    `<path d="M0 -1 C-3 -3.5 -3.4 -8 0 -10.4 C3.4 -8 3 -3.5 0 -1Z"/>` +
    `<path d="M0 -1 C-3 -3.5 -3.4 -8 0 -10.4 C3.4 -8 3 -3.5 0 -1Z" transform="rotate(60)"/>` +
    `<path d="M0 -1 C-3 -3.5 -3.4 -8 0 -10.4 C3.4 -8 3 -3.5 0 -1Z" transform="rotate(120)"/>` +
    `<path d="M0 -1 C-3 -3.5 -3.4 -8 0 -10.4 C3.4 -8 3 -3.5 0 -1Z" transform="rotate(180)"/>` +
    `<path d="M0 -1 C-3 -3.5 -3.4 -8 0 -10.4 C3.4 -8 3 -3.5 0 -1Z" transform="rotate(240)"/>` +
    `<path d="M0 -1 C-3 -3.5 -3.4 -8 0 -10.4 C3.4 -8 3 -3.5 0 -1Z" transform="rotate(300)"/>` +
    `</g>` +
    `<circle r="2.7" fill="#fef08a" stroke="#14b8a6" stroke-width="0.65"/>` +
    `<circle r="1.1" fill="#ffffff"/>` +
    `</g>`,
);

// ── Linnea: Lumi (fluffy cream puffball, faceted golden crystal hat, espresso mask with golden closed U eyes & floating cuffed mittens) ──
const LINNEA_LUMI_CLASSIC = svgDataUri(
  `<g>` +
    // Left & right floating cuffed mittens
    `<circle cx="2.7" cy="18.2" r="2.1" fill="#f6f2e2" stroke="#b8ae94" stroke-width="0.65"/>` +
    `<rect x="1.5" y="15.8" width="2.4" height="1.1" rx="0.4" fill="#fbbf24" stroke="#b45309" stroke-width="0.35"/>` +
    `<circle cx="21.3" cy="18.2" r="2.1" fill="#f6f2e2" stroke="#b8ae94" stroke-width="0.65"/>` +
    `<rect x="20.1" y="15.8" width="2.4" height="1.1" rx="0.4" fill="#fbbf24" stroke="#b45309" stroke-width="0.35"/>` +
    // Little dark side horn tips
    `<path d="M6.2 12.2 L4.2 11 L6.4 13.8 Z" fill="#44382c"/>` +
    `<path d="M17.8 12.2 L19.8 11 L17.6 13.8 Z" fill="#44382c"/>` +
    // Fluffy cream-white tufted body
    `<path d="M12 7.2 L16.2 8.2 L17.8 9.2 L17.5 11.8 L19.6 14.2 L18.2 16.6 L19.4 19.2 L16.5 20.6 L14.4 20 L12 21.4 L9.6 20 L7.5 20.6 L4.6 19.2 L5.8 16.6 L4.4 14.2 L6.5 11.8 L6.2 9.2 L7.8 8.2 Z" fill="#f6f2e2" stroke="#cfc6ad" stroke-width="0.7" stroke-linejoin="round"/>` +
    // Faceted amber-gold crystal cone hat & star tip
    `<path d="M12 1.2 L12.7 2.5 L14 2.8 L12.7 3.2 L12 4.2 L11.3 3.2 L10 2.8 L11.3 2.5 Z" fill="#fef08a"/>` +
    `<polygon points="12,3.1 15.6,8.4 8.4,8.4" fill="#fbbf24" stroke="#d97706" stroke-width="0.65" stroke-linejoin="round"/>` +
    `<polygon points="12,3.1 14.2,8.4 11.6,8.4" fill="#fde047"/>` +
    `<polygon points="8.4,8.4 12,7.3 15.6,8.4 14.6,9.2 12,8.6 9.4,9.2" fill="#f59e0b" stroke="#b45309" stroke-width="0.45" stroke-linejoin="round"/>` +
    // Dark espresso face mask
    `<path d="M7.6 14.8 C7.6 12.6 9.6 11.6 12 11.6 C14.4 11.6 16.4 12.6 16.4 14.8 C16.4 16.8 14.6 17.5 12 16.6 C9.4 17.5 7.6 16.8 7.6 14.8 Z" fill="#3b3026"/>` +
    // Cheek puffs
    `<circle cx="7.9" cy="15.7" r="1.25" fill="#b59352"/>` +
    `<circle cx="16.1" cy="15.7" r="1.25" fill="#b59352"/>` +
    // Golden closed U eyes
    `<path d="M9.1 13.8 C9.1 15.4 11 15.4 11 13.8" fill="none" stroke="#facc15" stroke-width="1.05" stroke-linecap="round"/>` +
    `<path d="M13 13.8 C13 15.4 14.9 15.4 14.9 13.8" fill="none" stroke="#facc15" stroke-width="1.05" stroke-linecap="round"/>` +
    // Tiny cute fang-smile
    `<path d="M10.5 16.9 L10.9 17.7 L11.3 16.8 M12.7 16.8 L13.1 17.7 L13.5 16.9" fill="#3b3026"/>` +
    // Forehead cream hair swirl
    `<path d="M12.2 10.6 C11.1 10.6 10.8 11.6 11.7 12.1 C12.7 12.5 13.6 11.6 13.2 10.5 C12.8 9.6 11.3 9.5 10.6 10.3" fill="none" stroke="#d8ceb4" stroke-width="0.75" stroke-linecap="round"/>` +
    `</g>`,
);

const LINNEA_LUMI_CHEER = svgDataUri(
  `<g transform="rotate(8 12 12)">` +
    // Raised cheering mittens
    `<circle cx="2.8" cy="14.2" r="2.1" fill="#f6f2e2" stroke="#b8ae94" stroke-width="0.65"/>` +
    `<rect x="1.7" y="15.8" width="2.2" height="1" rx="0.4" fill="#fbbf24"/>` +
    `<circle cx="21.2" cy="14.2" r="2.1" fill="#f6f2e2" stroke="#b8ae94" stroke-width="0.65"/>` +
    `<rect x="20.1" y="15.8" width="2.2" height="1" rx="0.4" fill="#fbbf24"/>` +
    // Fluffy cream-white tufted body
    `<path d="M12 7.2 L16.2 8.2 L17.8 9.2 L17.5 11.8 L19.4 14.2 L18.2 16.6 L19.2 19.2 L16.5 20.5 L14.4 19.9 L12 21.3 L9.6 19.9 L7.5 20.5 L4.8 19.2 L5.8 16.6 L4.6 14.2 L6.5 11.8 L6.2 9.2 L7.8 8.2 Z" fill="#f6f2e2" stroke="#cfc6ad" stroke-width="0.7" stroke-linejoin="round"/>` +
    // Golden crystal hat + sparkle
    `<polygon points="12,3.1 15.6,8.4 8.4,8.4" fill="#fbbf24" stroke="#d97706" stroke-width="0.65" stroke-linejoin="round"/>` +
    `<polygon points="12,3.1 14.2,8.4 11.6,8.4" fill="#fef08a"/>` +
    `<polygon points="8.4,8.4 12,7.3 15.6,8.4 14.6,9.2 12,8.6 9.4,9.2" fill="#f59e0b"/>` +
    // Espresso face mask
    `<path d="M7.6 14.8 C7.6 12.6 9.6 11.6 12 11.6 C14.4 11.6 16.4 12.6 16.4 14.8 C16.4 16.8 14.6 17.5 12 16.6 C9.4 17.5 7.6 16.8 7.6 14.8 Z" fill="#3b3026"/>` +
    `<circle cx="7.9" cy="15.7" r="1.25" fill="#b59352"/>` +
    `<circle cx="16.1" cy="15.7" r="1.25" fill="#b59352"/>` +
    // Happy curved ^ ^ golden eyes
    `<path d="M9 14.9 C9.4 13.5 10.6 13.5 11 14.9" fill="none" stroke="#fde047" stroke-width="1.05" stroke-linecap="round"/>` +
    `<path d="M13 14.9 C13.4 13.5 14.6 13.5 15 14.9" fill="none" stroke="#fde047" stroke-width="1.05" stroke-linecap="round"/>` +
    `<path d="M11.1 16.6 Q12 17.6 12.9 16.6" fill="none" stroke="#facc15" stroke-width="0.85" stroke-linecap="round"/>` +
    // Sparkle star beside hat
    `<path d="M18.8 4.4 L19.4 5.7 L20.7 6.2 L19.4 6.7 L18.8 8 L18.2 6.7 L16.9 6.2 L18.2 5.7 Z" fill="#fef08a"/>` +
    `</g>`,
);

// ── Kurumi: Zafkiel golden clockwork gear & crimson rose ────────────────────
const KURUMI_CLOCK_GEAR = svgDataUri(
  `<g transform="translate(12 12)">` +
    `<circle r="8.2" fill="#1f0a0f" stroke="#facc15" stroke-width="1.4"/>` +
    `<circle r="6" fill="none" stroke="#f59e0b" stroke-width="0.8" stroke-dasharray="1.8 1.5"/>` +
    `<path d="M0 -5.2 V0 L3.6 2.2" fill="none" stroke="#fde047" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<circle r="1.3" fill="#ef4444"/>` +
    `<path d="M0 -10 V-8 M0 8 V10 M-10 0 H-8 M8 0 H10" stroke="#facc15" stroke-width="1.4" stroke-linecap="round"/>` +
    `</g>`,
);

const KURUMI_CRIMSON_ROSE = svgDataUri(
  `<g transform="translate(12 12)">` +
    `<circle r="7.5" fill="#9f1239" stroke="#fda4af" stroke-width="0.6"/>` +
    `<path d="M0 -6.5 C4.5 -6.5 6.8 -2 5.2 2.4 C3.8 6 -1 6.8 -4.4 4.5 C-7 2.5 -6.8 -3 -3 -5.5 C-0.5 -7 3.5 -5 3.8 -1.5 C4 1.5 1 3.5 -1.8 2.4 C-3.6 1.5 -3.4 -1.4 -1.4 -2.2 C0.4 -2.8 1.8 -1.4 1.2 0.2" fill="#ef4444" stroke="#4c0519" stroke-width="0.85" stroke-linecap="round"/>` +
    `</g>`,
);

// ── Eula: Genshin Cryo symbol & falling snow/ice crystals ───────────────────
const EULA_CRYO_SYMBOL = svgDataUri(
  `<g transform="translate(12 12)">` +
    // Outer 6-pointed Cryo diamond petals (Genshin Cryo crest silhouette)
    `<g fill="#cffafe" stroke="#38bdf8" stroke-width="0.7" stroke-linejoin="round">` +
    `<polygon points="0,-10.5 2.4,-5.4 0,-3.2 -2.4,-5.4"/>` +
    `<polygon points="0,-10.5 2.4,-5.4 0,-3.2 -2.4,-5.4" transform="rotate(60)"/>` +
    `<polygon points="0,-10.5 2.4,-5.4 0,-3.2 -2.4,-5.4" transform="rotate(120)"/>` +
    `<polygon points="0,-10.5 2.4,-5.4 0,-3.2 -2.4,-5.4" transform="rotate(180)"/>` +
    `<polygon points="0,-10.5 2.4,-5.4 0,-3.2 -2.4,-5.4" transform="rotate(240)"/>` +
    `<polygon points="0,-10.5 2.4,-5.4 0,-3.2 -2.4,-5.4" transform="rotate(300)"/>` +
    `</g>` +
    // Inner frost hexagon & diamond core
    `<polygon points="0,-3.6 3.1,-1.8 3.1,1.8 0,3.6 -3.1,1.8 -3.1,-1.8" fill="#67e8f9" stroke="#ffffff" stroke-width="0.7"/>` +
    `<circle r="1.35" fill="#ffffff"/>` +
    `</g>`,
);

const EULA_SNOW_CRYSTAL = svgDataUri(
  `<g transform="translate(12 12)" stroke="#e0f2fe" stroke-width="1.25" stroke-linecap="round">` +
    `<path d="M0 -9.2 V9.2 M-8 -4.6 L8 4.6 M-8 4.6 L8 -4.6"/>` +
    `<path d="M-2 -7 L0 -5.2 L2 -7 M-2 7 L0 5.2 L2 7" fill="none" stroke="#67e8f9" stroke-width="1.05"/>` +
    `<path d="M-7 -2 L-4.8 -2.8 L-5.2 -5 M7 2 L4.8 2.8 L5.2 5" fill="none" stroke="#67e8f9" stroke-width="1.05"/>` +
    `<path d="M-7 2 L-4.8 2.8 L-5.2 5 M7 -2 L4.8 -2.8 L5.2 -5" fill="none" stroke="#67e8f9" stroke-width="1.05"/>` +
    `<circle r="1.8" fill="#ffffff" stroke="none"/>` +
    `<circle cx="-6.8" cy="-7.5" r="1.1" fill="#ffffff" stroke="none" opacity="0.9"/>` +
    `<circle cx="7.4" cy="7.2" r="0.9" fill="#bae6fd" stroke="none" opacity="0.9"/>` +
    `</g>`,
);

// ── Yoimiya: Naganohara firework sparks & sizzling golden sparklers ─────────
const YOIMIYA_FIREWORK_SPARK = svgDataUri(
  `<g transform="translate(12 12)">` +
    // Outer crimson-orange & golden firework burst rays
    `<g stroke-linecap="round">` +
    `<path d="M0 -3.2 V-9.8 M0 3.2 V9.8 M-3.2 0 H-9.8 M3.2 0 H9.8" stroke="#fb923c" stroke-width="1.45"/>` +
    `<path d="M-2.4 -2.4 L-7.2 -7.2 M2.4 -2.4 L7.2 -7.2 M-2.4 2.4 L-7.2 7.2 M2.4 2.4 L7.2 7.2" stroke="#fde047" stroke-width="1.2"/>` +
    `</g>` +
    // Hot glowing ember tips
    `<circle cx="0" cy="-9.8" r="1.15" fill="#fef08a"/>` +
    `<circle cx="0" cy="9.8" r="1.15" fill="#f97316"/>` +
    `<circle cx="-9.8" cy="0" r="1.15" fill="#fef08a"/>` +
    `<circle cx="9.8" cy="0" r="1.15" fill="#f97316"/>` +
    `<circle cx="-7.5" cy="-7.5" r="0.95" fill="#ef4444"/>` +
    `<circle cx="7.5" cy="-7.5" r="0.95" fill="#fb923c"/>` +
    `<circle cx="-7.5" cy="7.5" r="0.95" fill="#fb923c"/>` +
    `<circle cx="7.5" cy="7.5" r="0.95" fill="#ef4444"/>` +
    // White-hot golden spark core
    `<circle r="3.1" fill="#f97316" opacity="0.85"/>` +
    `<circle r="1.9" fill="#fef08a"/>` +
    `<circle r="1" fill="#ffffff"/>` +
    `</g>`,
);

const YOIMIYA_SPARKLER_STAR = svgDataUri(
  `<g transform="translate(12 12)">` +
    // Sharp 4-point sizzling spark flare
    `<path d="M0 -10.4 L1.8 -2.4 L10.2 0 L1.8 2.4 L0 10.4 L-1.8 2.4 L-10.2 0 L-1.8 -2.4 Z" fill="#fde047" stroke="#ea580c" stroke-width="0.65" stroke-linejoin="round"/>` +
    `<path d="M0 -6.4 L1.1 -1.4 L6.4 0 L1.1 1.4 L0 6.4 L-1.1 1.4 L-6.4 0 L-1.1 -1.4 Z" fill="#ffffff"/>` +
    // Dancing diagonal ember sparks
    `<circle cx="-6.6" cy="-6.2" r="1.25" fill="#fb923c"/>` +
    `<circle cx="6.8" cy="-5.8" r="1.05" fill="#fef08a"/>` +
    `<circle cx="-5.8" cy="6.8" r="0.95" fill="#ef4444"/>` +
    `<circle cx="6.4" cy="6.4" r="1.2" fill="#f97316"/>` +
    `</g>`,
);

// ── Shorekeeper: Luminous sapphire butterfly & Black Shores starlight ───────
const SHOREKEEPER_BUTTERFLY = svgDataUri(
  `<g transform="translate(12 12) rotate(-10)">` +
    // Upper glowing azure-sapphire butterfly wings
    `<path d="M0 -0.6 C-2.6 -5.8 -8.6 -8.8 -10.2 -4.2 C-11.2 -1.2 -7.4 1.6 -2.6 1.2 Z" fill="#38bdf8" stroke="#e0f2fe" stroke-width="0.65" stroke-linejoin="round"/>` +
    `<path d="M0 -0.6 C2.6 -5.8 8.6 -8.8 10.2 -4.2 C11.2 -1.2 7.4 1.6 2.6 1.2 Z" fill="#38bdf8" stroke="#e0f2fe" stroke-width="0.65" stroke-linejoin="round"/>` +
    // Lower trailing sapphire wings
    `<path d="M-0.4 0.8 C-4.8 1.4 -7.8 4.6 -5.8 7.6 C-3.8 9.2 -1.2 6.2 -0.2 2.4 Z" fill="#2563eb" stroke="#bae6fd" stroke-width="0.6" stroke-linejoin="round"/>` +
    `<path d="M0.4 0.8 C4.8 1.4 7.8 4.6 5.8 7.6 C3.8 9.2 1.2 6.2 0.2 2.4 Z" fill="#2563eb" stroke="#bae6fd" stroke-width="0.6" stroke-linejoin="round"/>` +
    // Signature soft golden-white inner wing shimmer
    `<ellipse cx="-4.6" cy="-2.6" rx="2.4" ry="1.35" transform="rotate(-18 -4.6 -2.6)" fill="#fef9c3" opacity="0.92"/>` +
    `<ellipse cx="4.6" cy="-2.6" rx="2.4" ry="1.35" transform="rotate(18 4.6 -2.6)" fill="#fef9c3" opacity="0.92"/>` +
    // Delicate luminous body & antennae
    `<ellipse cx="0" cy="0.5" rx="0.9" ry="3.2" fill="#e0f2fe"/>` +
    `<path d="M-0.4 -2.4 C-1.4 -4.5 -2.2 -5.2 -3 -5.6 M0.4 -2.4 C1.4 -4.5 2.2 -5.2 3 -5.6" fill="none" stroke="#bae6fd" stroke-width="0.6" stroke-linecap="round"/>` +
    `</g>`,
);

const SHOREKEEPER_STARLIGHT = svgDataUri(
  `<g transform="translate(12 12)">` +
    // Subtle celestial Stellarealm orbital halo
    `<ellipse cx="0" cy="0" rx="9.2" ry="4.4" transform="rotate(-24)" fill="none" stroke="#93c5fd" stroke-width="0.85" opacity="0.85"/>` +
    // 4-point luminous star emblem (Shorekeeper chest/Stellarealm star)
    `<path d="M0 -9.8 L2 -2.2 L9.8 0 L2 2.2 L0 9.8 L-2 2.2 L-9.8 0 L-2 -2.2 Z" fill="#7dd3fc" stroke="#ffffff" stroke-width="0.65" stroke-linejoin="round"/>` +
    `<path d="M0 -5.6 L1.2 -1.3 L5.6 0 L1.2 1.3 L0 5.6 L-1.2 1.3 L-5.6 0 L-1.2 -1.3 Z" fill="#ffffff"/>` +
    // Orbiting sapphire starlight motes
    `<circle cx="-7.2" cy="-5.2" r="1.05" fill="#fef08a"/>` +
    `<circle cx="7.4" cy="4.8" r="1.15" fill="#bae6fd"/>` +
    `</g>`,
);

// ── Phoebe: Radiant white dove & golden-azure Spectro prism halo ────────────
const PHOEBE_RADIANT_DOVE = svgDataUri(
  `<g transform="translate(12 12) rotate(-8)">` +
    // Sweeping back wing (luminous sky-blue tint)
    `<path d="M-1 0.5 C-3.2 -4.8 -8.2 -7.8 -10.2 -5.4 C-8.4 -2.2 -5.6 0.2 -2.4 1.6 Z" fill="#dbeafe" stroke="#60a5fa" stroke-width="0.65" stroke-linejoin="round"/>` +
    // Graceful white dove body & tail feathers
    `<path d="M-8.8 6.4 C-6.4 3.4 -3.6 1.6 -0.8 1.2 C2.8 0.6 5.6 -1.2 7.2 -3.4 C8.2 -2.4 8.6 -1 7.6 0.6 C5.8 3.2 2.2 4.8 -2.2 5.4 C-4.8 5.8 -6.8 6.8 -8.8 6.4 Z" fill="#ffffff" stroke="#93c5fd" stroke-width="0.7" stroke-linejoin="round"/>` +
    // Front raised wing (pure white with golden trim)
    `<path d="M-0.4 1.4 C0.4 -3.6 -1.6 -8.8 -5.4 -9.6 C-4.8 -5.4 -3.4 -1.6 -1.4 1.6 Z" fill="#ffffff" stroke="#fbbf24" stroke-width="0.65" stroke-linejoin="round"/>` +
    // Tiny golden beak & eye sparkle
    `<path d="M7.6 -2.2 L9.6 -1.6 L7.8 -0.8 Z" fill="#fbbf24"/>` +
    `<circle cx="6.2" cy="-1.6" r="0.65" fill="#2563eb"/>` +
    // Radiant golden halo motes
    `<circle cx="4.8" cy="-7.2" r="1" fill="#fde047"/>` +
    `<circle cx="8.6" cy="4.2" r="0.8" fill="#fef08a"/>` +
    `</g>`,
);

const PHOEBE_SPECTRO_HALO = svgDataUri(
  `<g transform="translate(12 12)">` +
    // Golden Order of the Deep ring halo
    `<circle r="7.8" fill="none" stroke="#fbbf24" stroke-width="0.95" opacity="0.9"/>` +
    `<circle r="5.4" fill="none" stroke="#60a5fa" stroke-width="0.7" stroke-dasharray="2.2 1.6"/>` +
    // Faceted 4-point Spectro prism star
    `<path d="M0 -10.4 L2.1 -2.1 L10.4 0 L2.1 2.1 L0 10.4 L-2.1 2.1 L-10.4 0 L-2.1 -2.1 Z" fill="#fef08a" stroke="#f59e0b" stroke-width="0.65" stroke-linejoin="round"/>` +
    `<path d="M0 -6 L1.2 -1.2 L6 0 L1.2 1.2 L0 6 L-1.2 1.2 L-6 0 L-1.2 -1.2 Z" fill="#ffffff"/>` +
    // Azure diagonal prism facets
    `<polygon points="-5.6,-5.6 -3,-4.2 -4.2,-3" fill="#60a5fa"/>` +
    `<polygon points="5.6,-5.6 4.2,-3 3,-4.2" fill="#60a5fa"/>` +
    `<polygon points="-5.6,5.6 -4.2,3 -3,4.2" fill="#60a5fa"/>` +
    `<polygon points="5.6,5.6 3,4.2 4.2,3" fill="#60a5fa"/>` +
    `</g>`,
);

// ── Si: Jade ink butterfly & Inksoul jade dragon ring ───────────────────────
const SI_INK_BUTTERFLY = svgDataUri(
  `<g transform="translate(12 12) rotate(-10)">` +
    // Upper celadon-emerald wings trimmed with dark calligraphy ink
    `<path d="M-0.4 -0.4 C-3.2 -6.8 -9.6 -8 -9.4 -2.4 C-9.2 1.2 -4.8 1.8 -0.6 0.8 Z" fill="#4ade80" stroke="#0f172a" stroke-width="0.7" stroke-linejoin="round"/>` +
    `<path d="M0.4 -0.4 C3.2 -6.8 9.6 -8 9.4 -2.4 C9.2 1.2 4.8 1.8 0.6 0.8 Z" fill="#4ade80" stroke="#0f172a" stroke-width="0.7" stroke-linejoin="round"/>` +
    // Lower sumi-ink & teal-jade trailing wings
    `<path d="M-0.4 0.8 C-4.8 1.4 -7.6 4.8 -5.4 7.6 C-3.4 9.2 -1.2 6.2 -0.2 2.4 Z" fill="#14532d" stroke="#86efac" stroke-width="0.65" stroke-linejoin="round"/>` +
    `<path d="M0.4 0.8 C4.8 1.4 7.6 4.8 5.4 7.6 C3.4 9.2 1.2 6.2 0.2 2.4 Z" fill="#14532d" stroke="#86efac" stroke-width="0.65" stroke-linejoin="round"/>` +
    // Luminous celadon inner wing highlights
    `<ellipse cx="-4.6" cy="-2.4" rx="2.3" ry="1.25" transform="rotate(-18 -4.6 -2.4)" fill="#dcfce7" opacity="0.92"/>` +
    `<ellipse cx="4.6" cy="-2.4" rx="2.3" ry="1.25" transform="rotate(18 4.6 -2.4)" fill="#dcfce7" opacity="0.92"/>` +
    // Ink body & golden-jade antennae
    `<ellipse cx="0" cy="0.6" rx="0.85" ry="3.1" fill="#0f172a"/>` +
    `<path d="M-0.4 -2.4 C-1.4 -4.5 -2.2 -5.2 -3 -5.6 M0.4 -2.4 C1.4 -4.5 2.2 -5.2 3 -5.6" fill="none" stroke="#fde047" stroke-width="0.65" stroke-linecap="round"/>` +
    `</g>`,
);

const SI_JADE_RING = svgDataUri(
  `<g transform="translate(12 12)">` +
    // Outer luminous celadon-jade ring (Si's signature tail halo)
    `<circle r="7.4" fill="none" stroke="#4ade80" stroke-width="2.3"/>` +
    `<circle r="7.4" fill="none" stroke="#dcfce7" stroke-width="0.7" opacity="0.85"/>` +
    // Four dark sumi-metal clasps around the jade ring
    `<rect x="-1.5" y="-9.6" width="3" height="3.2" rx="0.6" fill="#0f172a" stroke="#86efac" stroke-width="0.5"/>` +
    `<rect x="-1.5" y="6.4" width="3" height="3.2" rx="0.6" fill="#0f172a" stroke="#86efac" stroke-width="0.5"/>` +
    `<rect x="-9.6" y="-1.5" width="3.2" height="3" rx="0.6" fill="#0f172a" stroke="#86efac" stroke-width="0.5"/>` +
    `<rect x="6.4" y="-1.5" width="3.2" height="3" rx="0.6" fill="#0f172a" stroke="#86efac" stroke-width="0.5"/>` +
    // Inner glowing golden-jade ink droplet spark
    `<path d="M0 -3.8 C1.8 -1 2.6 0.6 2.6 2 C2.6 3.4 1.4 4.4 0 4.4 C-1.4 4.4 -2.6 3.4 -2.6 2 C-2.6 0.6 -1.8 -1 0 -3.8 Z" fill="#fef08a" stroke="#16a34a" stroke-width="0.65"/>` +
    `</g>`,
);

// ── Sigrika (WuWa): Starlight spirit & Solar rune star ──────────────────────
const SIGRIKA_SPIRIT_MOTE = svgDataUri(
  `<g transform="translate(12 12)">` +
    // Tilted golden-amber halo ring floating above the spirit
    `<ellipse cx="0" cy="-7.6" rx="5.2" ry="1.6" transform="rotate(-10 0 -7.6)" fill="none" stroke="#fde047" stroke-width="1"/>` +
    `<circle cx="0" cy="-7.6" r="0.9" fill="#ffffff"/>` +
    // Soft mint-cyan winged spirit silhouette
    `<path d="M-4.6 -1.4 C-6.2 -4.8 -4.4 -6.4 -2.4 -4.2 C-0.8 -5.4 0.8 -5.4 2.4 -4.2 C4.4 -6.4 6.2 -4.8 4.6 -1.4 C7.8 -1.2 9.8 -2.8 10.2 -0.6 C9.8 1.8 6.8 2.4 4.4 2 C3.8 5.2 2.4 7.8 0 8.6 C-2.4 7.8 -3.8 5.2 -4.4 2 C-6.8 2.4 -9.8 1.8 -10.2 -0.6 C-9.8 -2.8 -7.8 -1.2 -4.6 -1.4 Z" fill="#a7f3d0" stroke="#5eead4" stroke-width="0.7" stroke-linejoin="round"/>` +
    // Luminous mint-emerald single spirit eye
    `<circle cx="0" cy="0.2" r="2.7" fill="#ecfdf5" stroke="#14b8a6" stroke-width="0.65"/>` +
    `<circle cx="0" cy="0.2" r="1.45" fill="#34d399"/>` +
    `<circle cx="-0.6" cy="-0.4" r="0.55" fill="#ffffff"/>` +
    `</g>`,
);

const SIGRIKA_GOLDEN_RUNE = svgDataUri(
  `<g transform="translate(12 12)">` +
    // Lavender-gold outer geometric rune triangle & circle
    `<circle r="7.2" fill="none" stroke="#c084fc" stroke-width="0.85" stroke-dasharray="2.4 1.5"/>` +
    `<polygon points="0,-7.4 6.4,3.8 -6.4,3.8" fill="none" stroke="#f59e0b" stroke-width="0.85" stroke-linejoin="round" opacity="0.85"/>` +
    // Radiant golden 4-point solar star
    `<path d="M0 -10.4 L2.1 -2.1 L10.4 0 L2.1 2.1 L0 10.4 L-2.1 2.1 L-10.4 0 L-2.1 -2.1 Z" fill="#fbbf24" stroke="#f59e0b" stroke-width="0.65" stroke-linejoin="round"/>` +
    `<path d="M0 -5.8 L1.2 -1.2 L5.8 0 L1.2 1.2 L0 5.8 L-1.2 1.2 L-5.8 0 L-1.2 -1.2 Z" fill="#fffbeb"/>` +
    `</g>`,
);

// ── Hiyuki (WuWa): Frost sakura blossom & Glacio katana crystal ─────────────
const HIYUKI_FROST_SAKURA = svgDataUri(
  `<g transform="translate(12 12)">` +
    // Snow-white sakura petals edged with frosty ice-blue
    `<g fill="#f8fafc" stroke="#93c5fd" stroke-width="0.7" stroke-linejoin="round">` +
    `<path d="M0 -1.3 C-2.6 -4.6 -3.3 -9.2 -0.9 -10.3 L0 -8.6 L0.9 -10.3 C3.3 -9.2 2.6 -4.6 0 -1.3Z"/>` +
    `<path d="M0 -1.3 C-2.6 -4.6 -3.3 -9.2 -0.9 -10.3 L0 -8.6 L0.9 -10.3 C3.3 -9.2 2.6 -4.6 0 -1.3Z" transform="rotate(72)"/>` +
    `<path d="M0 -1.3 C-2.6 -4.6 -3.3 -9.2 -0.9 -10.3 L0 -8.6 L0.9 -10.3 C3.3 -9.2 2.6 -4.6 0 -1.3Z" transform="rotate(144)"/>` +
    `<path d="M0 -1.3 C-2.6 -4.6 -3.3 -9.2 -0.9 -10.3 L0 -8.6 L0.9 -10.3 C3.3 -9.2 2.6 -4.6 0 -1.3Z" transform="rotate(216)"/>` +
    `<path d="M0 -1.3 C-2.6 -4.6 -3.3 -9.2 -0.9 -10.3 L0 -8.6 L0.9 -10.3 C3.3 -9.2 2.6 -4.6 0 -1.3Z" transform="rotate(288)"/>` +
    `</g>` +
    // Crimson shrine core & silver sparkle
    `<circle r="2.5" fill="#f43f5e" stroke="#ffe4e6" stroke-width="0.65"/>` +
    `<circle r="1" fill="#ffffff"/>` +
    `</g>`,
);

const HIYUKI_GLACIO_CRYSTAL = svgDataUri(
  `<g transform="translate(12 12) rotate(12)">` +
    // Faceted Glacio frost-katana diamond shard
    `<polygon points="0,-10.6 3.6,-2.2 0,10.6 -3.6,-2.2" fill="#e0f2fe" stroke="#38bdf8" stroke-width="0.75" stroke-linejoin="round"/>` +
    `<polygon points="0,-10.6 3.6,-2.2 0,-0.4" fill="#ffffff"/>` +
    `<polygon points="0,-0.4 3.6,-2.2 0,10.6" fill="#7dd3fc"/>` +
    // Crimson shrine tsuba/ribbon cross-guard accent
    `<path d="M-5.8 -1.2 L0 -2.6 L5.8 -1.2 L4.4 0.8 L0 -0.2 L-4.4 0.8 Z" fill="#f43f5e" stroke="#fecdd3" stroke-width="0.55" stroke-linejoin="round"/>` +
    // Snowflakes / frost motes
    `<circle cx="-6.6" cy="-6.2" r="1.05" fill="#ffffff"/>` +
    `<circle cx="6.8" cy="5.4" r="0.95" fill="#bae6fd"/>` +
    `</g>`,
);

// ── Iroha (Cosmic Princess Kaguya!): Tsukuyomi crescent & Crimson fox diamond ─
const IROHA_TSUKUYOMI_MOON = svgDataUri(
  `<g transform="translate(12 12)">` +
    // Luminous mint-emerald crescent moon glowing against night indigo
    `<path d="M2.2 -9.4 A9.2 9.2 0 1 0 9.4 4.2 A7.2 7.2 0 1 1 2.2 -9.4 Z" fill="#5eead4" stroke="#ccfbf1" stroke-width="0.7" stroke-linejoin="round"/>` +
    // Floating Tsukuyomi firefly starlight sparkles
    `<path d="M5.6 -6.2 L6.4 -4.2 L8.4 -3.4 L6.4 -2.6 L5.6 -0.6 L4.8 -2.6 L2.8 -3.4 L4.8 -4.2 Z" fill="#fef08a"/>` +
    `<circle cx="7.4" cy="-7.6" r="1" fill="#ffffff"/>` +
    `<circle cx="-6.4" cy="-6.8" r="0.9" fill="#a7f3d0"/>` +
    `</g>`,
);

const IROHA_FOX_DIAMOND = svgDataUri(
  `<g transform="translate(12 12)">` +
    // Subtle indigo-violet spirit halo
    `<circle r="8.2" fill="none" stroke="#818cf8" stroke-width="0.75" stroke-dasharray="2.4 1.6" opacity="0.85"/>` +
    // Signature crimson forehead diamond jewel
    `<polygon points="0,-9.8 5.2,0 0,9.8 -5.2,0" fill="#f43f5e" stroke="#fecdd3" stroke-width="0.75" stroke-linejoin="round"/>` +
    `<polygon points="0,-9.8 5.2,0 0,-0.6" fill="#fb7185"/>` +
    `<polygon points="0,-5.4 2.4,0 0,5.4 -2.4,0" fill="#ffe4e6" opacity="0.9"/>` +
    // Mint-jade & golden fox-fire sparks flanking the diamond
    `<circle cx="-7.2" cy="-3.2" r="1.15" fill="#2dd4bf"/>` +
    `<circle cx="7.2" cy="3.2" r="1.15" fill="#fbbf24"/>` +
    `</g>`,
);

// ── Aemeath (WuWa): Hologram paper plane & Cyber wing halo ──────────────────
const AEMEATH_PAPER_PLANE = svgDataUri(
  `<g transform="translate(12 12) rotate(-14)">` +
    // Crisp sakura-white & cyan-edged folded paper airplane
    `<polygon points="10,-2.6 -9.6,-5.8 -3.2,0.8" fill="#fdf2f8" stroke="#f472b6" stroke-width="0.7" stroke-linejoin="round"/>` +
    `<polygon points="10,-2.6 -3.2,0.8 -1.2,7.4" fill="#fbcfe8" stroke="#ec4899" stroke-width="0.65" stroke-linejoin="round"/>` +
    `<polygon points="10,-2.6 -1.2,7.4 2.4,2.8" fill="#67e8f9" stroke="#22d3ee" stroke-width="0.6" stroke-linejoin="round"/>` +
    // Digital hologram glitch pixel & starlight trail
    `<rect x="-9.4" y="3.2" width="3.2" height="1.4" rx="0.4" fill="#38bdf8" opacity="0.9"/>` +
    `<circle cx="-6.8" cy="6.6" r="1" fill="#fde047"/>` +
    `</g>`,
);

const AEMEATH_CYBER_HALO = svgDataUri(
  `<g transform="translate(12 12)">` +
    // Luminous cyan cybernetic ring halo
    `<circle r="7.4" fill="none" stroke="#67e8f9" stroke-width="1.2"/>` +
    `<circle r="5.6" fill="none" stroke="#f9a8d4" stroke-width="0.65" stroke-dasharray="2.5 1.8"/>` +
    // Swept crystalline wing fins flanking the halo
    `<path d="M5.2 -5.2 C8.4 -7.8 10.6 -5.2 9.4 -1.6 C8.4 0.8 6.8 2 5.6 2.8 C7 0.2 6.8 -2.6 5.2 -5.2 Z" fill="#cffafe" stroke="#22d3ee" stroke-width="0.65" stroke-linejoin="round"/>` +
    `<path d="M-5.2 -5.2 C-8.4 -7.8 -10.6 -5.2 -9.4 -1.6 C-8.4 0.8 -6.8 2 -5.6 2.8 C-7 0.2 -6.8 -2.6 -5.2 -5.2 Z" fill="#cffafe" stroke="#22d3ee" stroke-width="0.65" stroke-linejoin="round"/>` +
    // Crown sakura 4-point star & golden idol sparkle center
    `<path d="M0 -10.4 L1.4 -7.8 L4 -6.4 L1.4 -5 L0 -2.4 L-1.4 -5 L-4 -6.4 L-1.4 -7.8 Z" fill="#f472b6" stroke="#fdf2f8" stroke-width="0.5"/>` +
    `<path d="M0 -2.2 L0.9 0 L3.1 0.9 L0.9 1.8 L0 4 L-0.9 1.8 L-3.1 0.9 L-0.9 0 Z" fill="#fde047"/>` +
    `</g>`,
);

// ── Mornye (WuWa): Astrolabe halo ring & Constellation prism ─────────────────
const MORNYE_ASTROLABE_RING = svgDataUri(
  `<g transform="translate(12 12)">` +
    // Luminous holographic astrolabe outer & tilted orbital rings
    `<circle r="8.4" fill="none" stroke="#a5b4fc" stroke-width="1.15"/>` +
    `<ellipse rx="8.6" ry="3.8" transform="rotate(-24)" fill="none" stroke="#93c5fd" stroke-width="0.85" opacity="0.9"/>` +
    `<circle r="5.2" fill="none" stroke="#e0e7ff" stroke-width="0.65" stroke-dasharray="2.2 1.6"/>` +
    // Cardinal star-bead nodes along the halo
    `<circle cx="0" cy="-8.4" r="1.25" fill="#e0f2fe" stroke="#60a5fa" stroke-width="0.45"/>` +
    `<circle cx="8.4" cy="0" r="1.15" fill="#f472b6"/>` +
    `<circle cx="0" cy="8.4" r="1.15" fill="#c7d2fe"/>` +
    `<circle cx="-8.4" cy="0" r="1.15" fill="#93c5fd"/>` +
    // Central observatory 4-point star core
    `<path d="M0 -4.2 L1.1 -1.1 L4.2 0 L1.1 1.1 L0 4.2 L-1.1 1.1 L-4.2 0 L-1.1 -1.1 Z" fill="#f8fafc" stroke="#818cf8" stroke-width="0.5"/>` +
    `</g>`,
);

const MORNYE_CONSTELLATION_PRISM = svgDataUri(
  `<g transform="translate(12 12)">` +
    // Subtle celestial constellation lines behind the prism
    `<path d="M-8.6 -4.4 L-3.2 -7.8 L6.2 -5.8 M-7.4 5.8 L3.6 7.6 L8.4 2.4" fill="none" stroke="#93c5fd" stroke-width="0.65" opacity="0.8"/>` +
    // Signature geometric triangle prism (echoing her hairclips & earrings)
    `<polygon points="0,-8.6 7.8,5.4 -7.8,5.4" fill="#e0e7ff" fill-opacity="0.32" stroke="#a5b4fc" stroke-width="1.1" stroke-linejoin="round"/>` +
    `<polygon points="0,-4.4 4,2.8 -4,2.8" fill="#c7d2fe" stroke="#6366f1" stroke-width="0.65" stroke-linejoin="round"/>` +
    // Rose-crimson eye glint diamond & starlight vertices
    `<polygon points="0,-1.8 1.5,0.6 0,2.6 -1.5,0.6" fill="#fb7185"/>` +
    `<circle cx="-8.6" cy="-4.4" r="1.1" fill="#e0f2fe"/>` +
    `<circle cx="6.2" cy="-5.8" r="1.2" fill="#93c5fd"/>` +
    `<circle cx="8.4" cy="2.4" r="1.05" fill="#f472b6"/>` +
    `</g>`,
);

// ── Cyrene (HSR): Crystal memory rose & Iridescent memory butterfly ──────────
const CYRENE_CRYSTAL_ROSE = svgDataUri(
  `<g transform="translate(12 12)">` +
    // Iridescent pastel feather plumes peeking behind her signature hairpin rose
    `<path d="M1.2 -3.6 C3.4 -8.2 6.8 -10.2 8.8 -9.6 C7.6 -6.8 5.8 -4.4 3.4 -2.2 Z" fill="#a5f3fc" stroke="#f0abfc" stroke-width="0.6" stroke-linejoin="round"/>` +
    `<path d="M-2.2 -4.2 C-1.4 -8.4 0.8 -10.4 3 -10.4 C2.6 -7.4 1.6 -5 0 -2.6 Z" fill="#f9a8d4" stroke="#e879f9" stroke-width="0.55" stroke-linejoin="round"/>` +
    // Layered lilac-orchid crystal rose petals
    `<path d="M0 -5.6 C3.4 -5.8 6.2 -3.4 6 -0.2 C5.8 3.2 3.2 5.8 -0.2 6 C-3.6 6.2 -6.2 3.4 -6.2 0 C-6.2 -3.4 -3.4 -5.4 0 -5.6 Z" fill="#ddd6fe" stroke="#a855f7" stroke-width="0.85"/>` +
    `<path d="M-0.4 -3.6 C2.2 -3.8 4.2 -1.8 4 0.6 C3.8 2.8 1.8 4.2 -0.4 4 C-2.8 3.8 -4.2 1.8 -4 -0.4 C-3.8 -2.4 -2.4 -3.4 -0.4 -3.6 Z" fill="#f5d0fe" stroke="#c084fc" stroke-width="0.7"/>` +
    `<path d="M-1.8 0.4 C-1.8 -1.4 0 -2.4 1.6 -1.4 C2.8 -0.6 2.4 1.6 0.6 2.2 C-0.8 2.6 -2 1.6 -1.8 0.4 Z" fill="#fdf4ff" stroke="#d946ef" stroke-width="0.65"/>` +
    // Diamond starlight glint echoing Cyrene's eyes
    `<polygon points="0,-1.4 1.1,0 0,1.4 -1.1,0" fill="#e879f9"/>` +
    `<circle cx="-6.8" cy="5.6" r="1" fill="#f9a8d4"/>` +
    `<circle cx="7.4" cy="3.8" r="0.95" fill="#bae6fd"/>` +
    `</g>`,
);

const CYRENE_MEMORY_BUTTERFLY = svgDataUri(
  `<g transform="translate(12 12) rotate(-14)">` +
    // Luminous iridescent upper wings (orchid-pink to crystal sky-cyan)
    `<path d="M-0.6 -0.8 C-3.2 -6.6 -9.4 -7.8 -10 -3.2 C-10.4 0 -6.4 2 -1.2 1.2 Z" fill="#f5d0fe" stroke="#e879f9" stroke-width="0.75" stroke-linejoin="round"/>` +
    `<path d="M0.6 -0.8 C3.2 -6.6 9.4 -7.8 10 -3.2 C10.4 0 6.4 2 1.2 1.2 Z" fill="#e0f2fe" stroke="#38bdf8" stroke-width="0.75" stroke-linejoin="round"/>` +
    // Lower scalloped crystal wings
    `<path d="M-1 1 C-5.4 1.6 -8.4 5 -6.2 7.4 C-4.2 9.4 -1.4 6.2 -0.6 2.4 Z" fill="#c4b5fd" stroke="#a855f7" stroke-width="0.7" stroke-linejoin="round"/>` +
    `<path d="M1 1 C5.4 1.6 8.4 5 6.2 7.4 C4.2 9.4 1.4 6.2 0.6 2.4 Z" fill="#fbcfe8" stroke="#ec4899" stroke-width="0.7" stroke-linejoin="round"/>` +
    // Wing starlight accents & slender crystalline body
    `<circle cx="-5.6" cy="-2.4" r="1.2" fill="#fdf4ff" opacity="0.9"/>` +
    `<circle cx="5.6" cy="-2.4" r="1.2" fill="#f0f9ff" opacity="0.9"/>` +
    `<rect x="-0.8" y="-3.2" width="1.6" height="6.8" rx="0.8" fill="#fae8ff" stroke="#c026d3" stroke-width="0.5"/>` +
    `<path d="M-0.4 -3.2 Q-2.2 -5.8 -3.4 -6.4 M0.4 -3.2 Q2.2 -5.8 3.4 -6.4" fill="none" stroke="#f0abfc" stroke-width="0.6" stroke-linecap="round"/>` +
    `</g>`,
);

// ── Skirk (Genshin): Abyssal void rift & Starlight frost blade ───────────────
const SKIRK_VOID_RIFT = svgDataUri(
  `<g transform="translate(12 12)">` +
    `<ellipse rx="8.6" ry="4.2" transform="rotate(-28)" fill="none" stroke="#8b5cf6" stroke-width="1.15"/>` +
    `<ellipse rx="6.2" ry="2.6" transform="rotate(-28)" fill="#1e1b4b" fill-opacity="0.72" stroke="#38bdf8" stroke-width="0.75"/>` +
    `<path d="M0 -7.2 L1.4 -1.4 L7.2 0 L1.4 1.4 L0 7.2 L-1.4 1.4 L-7.2 0 L-1.4 -1.4 Z" fill="#e0f2fe" stroke="#7c3aed" stroke-width="0.55"/>` +
    `<polygon points="0,-2.1 1.6,0 0,2.1 -1.6,0" fill="#f43f5e"/>` +
    `<circle cx="-6.8" cy="-5.2" r="1.05" fill="#c4b5fd"/>` +
    `<circle cx="7" cy="4.8" r="1" fill="#7dd3fc"/>` +
    `</g>`,
);

const SKIRK_FROST_BLADE = svgDataUri(
  `<g transform="translate(12 12) rotate(-35)">` +
    `<path d="M0 -10.2 L2.6 -1.4 L1.4 5.4 L0 9.6 L-1.4 5.4 L-2.6 -1.4 Z" fill="#dbeafe" stroke="#8b5cf6" stroke-width="0.75" stroke-linejoin="round"/>` +
    `<path d="M0 -8.4 L1 -1.2 L0 6.8 L-1 -1.2 Z" fill="#ffffff" opacity="0.88"/>` +
    `<path d="M-4.6 3.6 Q0 1.4 4.6 3.6" fill="none" stroke="#60a5fa" stroke-width="0.95" stroke-linecap="round"/>` +
    `<circle cx="0" cy="-1.2" r="1.15" fill="#38bdf8"/>` +
    `</g>`,
);

// ── Citlali (Genshin): Night-spirit halo & Dream pillow charm ────────────────
const CITLALI_NIGHT_HALO = svgDataUri(
  `<g transform="translate(12 12)">` +
    `<circle r="7.8" fill="none" stroke="#f0abfc" stroke-width="1.2"/>` +
    `<circle r="5.2" fill="none" stroke="#67e8f9" stroke-width="0.8" stroke-dasharray="3 1.8"/>` +
    `<path d="M0 -9.4 L1.4 -6.6 L-1.4 -6.6 Z" fill="#f9a8d4" stroke="#a855f7" stroke-width="0.45"/>` +
    `<path d="M7.6 -4.6 L10.2 -2.2 L6.8 -1.8 Z" fill="#a5f3fc"/>` +
    `<path d="M-7.6 -4.6 L-10.2 -2.2 L-6.8 -1.8 Z" fill="#a5f3fc"/>` +
    `<polygon points="0,-3.4 3.4,0 0,3.4 -3.4,0" fill="#e9d5ff" stroke="#9333ea" stroke-width="0.65"/>` +
    `<circle r="1.2" fill="#38bdf8"/>` +
    `</g>`,
);

const CITLALI_DREAM_CHARM = svgDataUri(
  `<g transform="translate(12 12) rotate(-10)">` +
    `<rect x="-6.6" y="-5.2" width="13.2" height="10.4" rx="3.8" fill="#f5d0fe" stroke="#a855f7" stroke-width="0.9"/>` +
    `<path d="M-6.6 -2.2 Q-8.4 -4.4 -6.2 -5.8 M6.6 -2.2 Q8.4 -4.4 6.2 -5.8" fill="none" stroke="#67e8f9" stroke-width="0.95" stroke-linecap="round"/>` +
    `<path d="M-3.6 -0.8 L-2 0.8 L-3.6 2.4 M3.6 -0.8 L2 0.8 L3.6 2.4" fill="none" stroke="#581c87" stroke-width="0.95" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<path d="M-5.8 3.2 L5.8 3.2" stroke="#60a5fa" stroke-width="0.9" stroke-dasharray="1.8 1.4"/>` +
    `<circle cx="0" cy="-7.6" r="1.05" fill="#bae6fd"/>` +
    `</g>`,
);

// ── Miyabi (ZZZ): Frost katana & Tailless fox-fire orb ───────────────────────
const MIYABI_FROST_KATANA = svgDataUri(
  `<g transform="translate(12 12) rotate(-38)">` +
    `<path d="M-0.9 -10.4 C0.8 -6.6 1.4 -2 1.2 4.2 L-0.8 4.2 C-0.5 -2 -1 -6.2 -0.9 -10.4 Z" fill="#cffafe" stroke="#06b6d4" stroke-width="0.7" stroke-linejoin="round"/>` +
    `<path d="M0 -8.8 L0.6 3.2" stroke="#ffffff" stroke-width="0.65" stroke-linecap="round" opacity="0.9"/>` +
    `<rect x="-3.4" y="4" width="6.8" height="1.5" rx="0.75" fill="#1e293b" stroke="#06b6d4" stroke-width="0.55"/>` +
    `<rect x="-1" y="5.5" width="2" height="4.4" rx="0.6" fill="#0f172a" stroke="#64748b" stroke-width="0.45"/>` +
    `<circle cx="0" cy="4.75" r="0.75" fill="#ef4444"/>` +
    `</g>`,
);

const MIYABI_FOXFIRE_ORB = svgDataUri(
  `<g transform="translate(12 12)">` +
    `<path d="M0 -9.2 C2.8 -6 5.6 -3 5.6 1.2 C5.6 5.1 3.1 7.8 0 7.8 C-3.1 7.8 -5.6 5.1 -5.6 1.2 C-5.6 -2.2 -3.4 -4.8 -1.8 -6.6 C-1.4 -4.8 -0.6 -3.8 0.2 -3.2 C-0.4 -5.4 -0.4 -7.4 0 -9.2 Z" fill="#22d3ee" fill-opacity="0.88" stroke="#0891b2" stroke-width="0.7" stroke-linejoin="round"/>` +
    `<path d="M0 -4 C1.8 -2 3.1 0 3.1 2.2 C3.1 4.4 1.7 5.8 0 5.8 C-1.7 5.8 -3.1 4.4 -3.1 2.2 C-3.1 0 -1.6 -2 0 -4 Z" fill="#ecfeff" opacity="0.92"/>` +
    `<circle cx="-1.3" cy="2" r="0.8" fill="#ef4444"/>` +
    `<circle cx="1.3" cy="2" r="0.8" fill="#ef4444"/>` +
    `</g>`,
);

function makePairSpec(
  characterId: CompanionCharacterId,
  first: Omit<CompanionOrbitMotif, "id">,
  second: Omit<CompanionOrbitMotif, "id">,
): CompanionOrbitSpec {
  return {
    characterId,
    useGhostAsset: false,
    motifs: [
      { id: `${characterId}-motif-0`, ...first },
      { id: `${characterId}-motif-1`, ...second },
      { id: `${characterId}-motif-2`, ...first },
      { id: `${characterId}-motif-3`, ...second },
    ],
  };
}

function makeGhostSpec(characterId: CompanionCharacterId): CompanionOrbitSpec {
  return {
    characterId,
    useGhostAsset: true,
    motifs: [
      { id: `${characterId}-ghost-0`, label: "Hu Tao ghost", src: GHOST_FALLBACK_SVG },
      { id: `${characterId}-ghost-1`, label: "Hu Tao ghost", src: GHOST_FALLBACK_SVG },
      { id: `${characterId}-ghost-2`, label: "Hu Tao ghost", src: GHOST_FALLBACK_SVG },
      { id: `${characterId}-ghost-3`, label: "Hu Tao ghost", src: GHOST_FALLBACK_SVG },
    ],
  };
}

export const COMPANION_ORBIT_SPECS: Readonly<
  Record<CompanionCharacterId, CompanionOrbitSpec>
> = {
  off: makeGhostSpec("off"),
  hutao: makeGhostSpec("hutao"),
  yaemiko: makePairSpec(
    "yaemiko",
    {
      label: "Pink sakura blossom",
      src: SAKURA_PINK,
      sizeBoost: 3,
      glowColor: "rgba(244, 114, 182, 0.72)",
    },
    {
      label: "White sakura blossom",
      src: SAKURA_WHITE,
      sizeBoost: 3,
      glowColor: "rgba(255, 241, 248, 0.72)",
    },
  ),
  lily: makePairSpec(
    "lily",
    {
      label: "White lily blossom",
      src: WHITE_LILY_BLOOM,
      sizeBoost: 3,
      glowColor: "rgba(248, 250, 252, 0.78)",
    },
    {
      label: "White lily trumpet",
      src: WHITE_LILY_TRUMPET,
      sizeBoost: 3,
      glowColor: "rgba(226, 232, 240, 0.72)",
    },
  ),
  robin: makePairSpec(
    "robin",
    {
      label: "White feather",
      src: ROBIN_WHITE_FEATHER,
      sizeBoost: 3,
      glowColor: "rgba(224, 231, 255, 0.75)",
    },
    {
      label: "Musical notes",
      src: ROBIN_MUSIC_NOTE,
      sizeBoost: 3,
      glowColor: "rgba(253, 224, 71, 0.7)",
    },
  ),
  yangyang: makePairSpec(
    "yangyang",
    {
      label: "Wintry bell",
      src: YANGYANG_WINTRY_BELL,
      sizeBoost: 3,
      glowColor: "rgba(125, 211, 252, 0.72)",
    },
    {
      label: "Cloud perch",
      src: YANGYANG_CLOUD_PERCH,
      sizeBoost: 4,
      glowColor: "rgba(186, 230, 253, 0.72)",
    },
  ),
  phrolova: makePairSpec(
    "phrolova",
    {
      label: "Red spider lily",
      src: RED_SPIDER_LILY_A,
      sizeBoost: 4,
      glowColor: "rgba(244, 63, 94, 0.78)",
    },
    {
      label: "Crimson spider lily",
      src: RED_SPIDER_LILY_B,
      sizeBoost: 4,
      glowColor: "rgba(239, 68, 68, 0.72)",
    },
  ),
  furina: makePairSpec(
    "furina",
    {
      label: "Blue Hydro bubble",
      src: FURINA_BUBBLE_BIG,
      sizeBoost: 3,
      glowColor: "rgba(56, 189, 248, 0.78)",
    },
    {
      label: "Shimmering blue bubbles",
      src: FURINA_BUBBLE_PAIR,
      sizeBoost: 3,
      glowColor: "rgba(96, 165, 250, 0.75)",
    },
  ),
  sandrone: makePairSpec(
    "sandrone",
    {
      label: "Porcelain teacup",
      src: SANDRONE_TEACUP,
      sizeBoost: 4,
      glowColor: "rgba(251, 191, 36, 0.7)",
    },
    {
      label: "Clockwork gear",
      src: SANDRONE_GEAR,
      sizeBoost: 3,
      glowColor: "rgba(245, 158, 11, 0.74)",
    },
  ),
  perlica: makePairSpec(
    "perlica",
    {
      label: "Golden Perlica feather",
      src: PERLICA_FEATHER_GOLD,
      sizeBoost: 3,
      glowColor: "rgba(250, 204, 21, 0.78)",
    },
    {
      label: "Amber-slate Perlica feather",
      src: PERLICA_FEATHER_SLATE,
      sizeBoost: 3,
      glowColor: "rgba(253, 224, 71, 0.68)",
    },
  ),
  frieren: makePairSpec(
    "frieren",
    {
      label: "Blue flower",
      src: FRIEREN_BLUE_FLOWER,
      sizeBoost: 3,
      glowColor: "rgba(96, 165, 250, 0.78)",
    },
    {
      label: "White flower",
      src: FRIEREN_WHITE_FLOWER,
      sizeBoost: 3,
      glowColor: "rgba(224, 242, 254, 0.75)",
    },
  ),
  denia: makePairSpec(
    "denia",
    {
      label: "Dream of Stars flower",
      src: DENIA_DREAM_OF_STARS_A,
      sizeBoost: 4,
      glowColor: "rgba(244, 114, 182, 0.78)",
    },
    {
      label: "Ascension star blossom",
      src: DENIA_DREAM_OF_STARS_B,
      sizeBoost: 3,
      glowColor: "rgba(249, 168, 212, 0.75)",
    },
  ),
  columbina: makePairSpec(
    "columbina",
    {
      label: "Moon-Prayer Blossom",
      src: COLUMBINA_MOON_PRAYER_A,
      sizeBoost: 4,
      glowColor: "rgba(232, 121, 249, 0.78)",
    },
    {
      label: "Moonlit lore flower",
      src: COLUMBINA_MOON_PRAYER_B,
      sizeBoost: 3,
      glowColor: "rgba(240, 171, 252, 0.75)",
    },
  ),
  zibai: makePairSpec(
    "zibai",
    {
      label: "Jade crystal",
      src: ZIBAI_JADE_CRYSTAL,
      sizeBoost: 3,
      glowColor: "rgba(52, 211, 153, 0.78)",
    },
    {
      label: "Glaze Lily",
      src: ZIBAI_GLAZE_LILY,
      sizeBoost: 4,
      glowColor: "rgba(103, 232, 249, 0.78)",
    },
  ),
  linnea: makePairSpec(
    "linnea",
    {
      label: "Lumi",
      src: LINNEA_LUMI_CLASSIC,
      sizeBoost: 5,
      glowColor: "rgba(251, 191, 36, 0.72)",
    },
    {
      label: "Lumi sparkling",
      src: LINNEA_LUMI_CHEER,
      sizeBoost: 5,
      glowColor: "rgba(253, 224, 71, 0.75)",
    },
  ),
  kurumi: makePairSpec(
    "kurumi",
    {
      label: "Zafkiel clockwork",
      src: KURUMI_CLOCK_GEAR,
      sizeBoost: 3,
      glowColor: "rgba(250, 204, 21, 0.72)",
    },
    {
      label: "Crimson rose",
      src: KURUMI_CRIMSON_ROSE,
      sizeBoost: 3,
      glowColor: "rgba(244, 63, 94, 0.78)",
    },
  ),
  eula: makePairSpec(
    "eula",
    {
      label: "Cryo symbol",
      src: EULA_CRYO_SYMBOL,
      sizeBoost: 4,
      glowColor: "rgba(103, 232, 249, 0.85)",
    },
    {
      label: "Snow crystal",
      src: EULA_SNOW_CRYSTAL,
      sizeBoost: 3,
      glowColor: "rgba(224, 242, 254, 0.82)",
    },
  ),
  yoimiya: makePairSpec(
    "yoimiya",
    {
      label: "Firework spark",
      src: YOIMIYA_FIREWORK_SPARK,
      sizeBoost: 4,
      glowColor: "rgba(251, 146, 60, 0.88)",
    },
    {
      label: "Golden sparkler",
      src: YOIMIYA_SPARKLER_STAR,
      sizeBoost: 4,
      glowColor: "rgba(253, 224, 71, 0.86)",
    },
  ),
  shorekeeper: makePairSpec(
    "shorekeeper",
    {
      label: "Luminous blue butterfly",
      src: SHOREKEEPER_BUTTERFLY,
      sizeBoost: 4,
      glowColor: "rgba(96, 165, 250, 0.88)",
    },
    {
      label: "Stellarealm starlight",
      src: SHOREKEEPER_STARLIGHT,
      sizeBoost: 4,
      glowColor: "rgba(125, 211, 252, 0.86)",
    },
  ),
  phoebe: makePairSpec(
    "phoebe",
    {
      label: "Radiant white dove",
      src: PHOEBE_RADIANT_DOVE,
      sizeBoost: 4,
      glowColor: "rgba(251, 191, 36, 0.86)",
    },
    {
      label: "Spectro prism halo",
      src: PHOEBE_SPECTRO_HALO,
      sizeBoost: 4,
      glowColor: "rgba(96, 165, 250, 0.84)",
    },
  ),
  si: makePairSpec(
    "si",
    {
      label: "Jade ink butterfly",
      src: SI_INK_BUTTERFLY,
      sizeBoost: 4,
      glowColor: "rgba(74, 222, 128, 0.86)",
    },
    {
      label: "Inksoul jade ring",
      src: SI_JADE_RING,
      sizeBoost: 4,
      glowColor: "rgba(134, 239, 172, 0.84)",
    },
  ),
  sigrika: makePairSpec(
    "sigrika",
    {
      label: "Starlight spirit",
      src: SIGRIKA_SPIRIT_MOTE,
      sizeBoost: 4,
      glowColor: "rgba(94, 234, 212, 0.86)",
    },
    {
      label: "Solar rune star",
      src: SIGRIKA_GOLDEN_RUNE,
      sizeBoost: 4,
      glowColor: "rgba(245, 158, 11, 0.88)",
    },
  ),
  hiyuki: makePairSpec(
    "hiyuki",
    {
      label: "Frost sakura blossom",
      src: HIYUKI_FROST_SAKURA,
      sizeBoost: 4,
      glowColor: "rgba(244, 63, 94, 0.82)",
    },
    {
      label: "Glacio frost crystal",
      src: HIYUKI_GLACIO_CRYSTAL,
      sizeBoost: 4,
      glowColor: "rgba(125, 211, 252, 0.86)",
    },
  ),
  iroha: makePairSpec(
    "iroha",
    {
      label: "Tsukuyomi crescent moon",
      src: IROHA_TSUKUYOMI_MOON,
      sizeBoost: 4,
      glowColor: "rgba(45, 212, 191, 0.86)",
    },
    {
      label: "Crimson fox diamond",
      src: IROHA_FOX_DIAMOND,
      sizeBoost: 4,
      glowColor: "rgba(244, 63, 94, 0.82)",
    },
  ),
  aemeath: makePairSpec(
    "aemeath",
    {
      label: "Hologram paper plane",
      src: AEMEATH_PAPER_PLANE,
      sizeBoost: 4,
      glowColor: "rgba(236, 72, 153, 0.86)",
    },
    {
      label: "Cyber wing halo",
      src: AEMEATH_CYBER_HALO,
      sizeBoost: 4,
      glowColor: "rgba(103, 232, 249, 0.88)",
    },
  ),
  mornye: makePairSpec(
    "mornye",
    {
      label: "Astrolabe halo ring",
      src: MORNYE_ASTROLABE_RING,
      sizeBoost: 4,
      glowColor: "rgba(165, 180, 252, 0.88)",
    },
    {
      label: "Constellation prism",
      src: MORNYE_CONSTELLATION_PRISM,
      sizeBoost: 4,
      glowColor: "rgba(147, 197, 253, 0.86)",
    },
  ),
  cyrene: makePairSpec(
    "cyrene",
    {
      label: "Crystal memory rose",
      src: CYRENE_CRYSTAL_ROSE,
      sizeBoost: 4,
      glowColor: "rgba(232, 121, 249, 0.88)",
    },
    {
      label: "Iridescent memory butterfly",
      src: CYRENE_MEMORY_BUTTERFLY,
      sizeBoost: 4,
      glowColor: "rgba(165, 243, 252, 0.86)",
    },
  ),
  skirk: makePairSpec(
    "skirk",
    {
      label: "Abyssal void rift",
      src: SKIRK_VOID_RIFT,
      sizeBoost: 4,
      glowColor: "rgba(139, 92, 246, 0.88)",
    },
    {
      label: "Starlight frost blade",
      src: SKIRK_FROST_BLADE,
      sizeBoost: 4,
      glowColor: "rgba(125, 211, 252, 0.86)",
    },
  ),
  citlali: makePairSpec(
    "citlali",
    {
      label: "Night-spirit halo",
      src: CITLALI_NIGHT_HALO,
      sizeBoost: 4,
      glowColor: "rgba(240, 171, 252, 0.88)",
    },
    {
      label: "Dream pillow charm",
      src: CITLALI_DREAM_CHARM,
      sizeBoost: 4,
      glowColor: "rgba(103, 232, 249, 0.86)",
    },
  ),
  miyabi: makePairSpec(
    "miyabi",
    {
      label: "Frost katana blade",
      src: MIYABI_FROST_KATANA,
      sizeBoost: 4,
      glowColor: "rgba(6, 182, 212, 0.88)",
    },
    {
      label: "Tailless fox-fire orb",
      src: MIYABI_FOXFIRE_ORB,
      sizeBoost: 4,
      glowColor: "rgba(34, 211, 238, 0.86)",
    },
  ),
};

export function getCompanionOrbitSpec(
  characterId: CompanionCharacterId,
): CompanionOrbitSpec {
  return COMPANION_ORBIT_SPECS[characterId] ?? COMPANION_ORBIT_SPECS.hutao;
}
