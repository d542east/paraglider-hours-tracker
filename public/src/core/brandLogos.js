/**
 * Vector SVG brand emblems and model badges for paraglider manufacturers.
 * Designed specifically for dark aviation UI surfaces with crisp contrast,
 * zero external image dependencies, and clean fallbacks for any brand.
 */

import { normalizeBrandKey } from './manufacturerCatalog.js';

const BRAND_META = {
  airdesign: {
    name: 'AirDesign',
    accent: '#FACC15',
    // Inspired by AirDesign's aerodynamic AD wing arc emblem
    svg: `<svg viewBox="0 0 44 44" fill="none" aria-hidden="true">
      <path d="M5 25 C8 14, 17 11, 21.5 11 L21.5 16.5 C16.5 16.5, 12.5 18.5, 10.5 22 L21.5 22 L21.5 27.5 L11.5 27.5 L9.5 30.5 L5 30.5 Z" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>
      <path d="M23.5 11 C31 11, 38.5 14.5, 38.5 21.5 C38.5 27.5, 33 30.5, 25 30.5 L23.5 30.5 L23.5 25.5 L26 25.5 C31 25.5, 33.5 23.8, 33.5 21.2 C33.5 18.2, 30 16.2, 23.5 16.2 Z" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>
      <text x="22" y="39" text-anchor="middle" fill="currentColor" font-size="5.6" font-weight="800" letter-spacing="0.8" font-family="Inter,sans-serif">AIRDESIGN</text>
    </svg>`,
  },
  ozone: {
    name: 'OZONE',
    accent: '#F97316',
    svg: `<svg viewBox="0 0 44 44" fill="none" aria-hidden="true">
      <circle cx="22" cy="19" r="10.5" stroke="currentColor" stroke-width="2.4"/>
      <path d="M15.5 21.5 C19 14.5, 26 14.5, 29.5 19.5" stroke="#F97316" stroke-width="2.2" stroke-linecap="round"/>
      <text x="22" y="38.5" text-anchor="middle" fill="currentColor" font-size="6.4" font-weight="800" letter-spacing="1.4" font-family="Inter,sans-serif">OZONE</text>
    </svg>`,
  },
  advance: {
    name: 'ADVANCE',
    accent: '#EF4444',
    svg: `<svg viewBox="0 0 44 44" fill="none" aria-hidden="true">
      <path d="M9 28 L22 9 L35 28 L29.2 28 L22 17.5 L14.8 28 Z" fill="currentColor"/>
      <path d="M17 25.5 L27 25.5" stroke="#EF4444" stroke-width="2.6" stroke-linecap="round"/>
      <text x="22" y="38.5" text-anchor="middle" fill="currentColor" font-size="5.8" font-weight="800" letter-spacing="1.1" font-family="Inter,sans-serif">ADVANCE</text>
    </svg>`,
  },
  skywalk: {
    name: 'SKYWALK',
    accent: '#38BDF8',
    svg: `<svg viewBox="0 0 44 44" fill="none" aria-hidden="true">
      <path d="M6 23 C12 13, 21 11, 29 14 C33 15.5, 36.5 17.5, 39 20 C33 18.5, 25 18.5, 17 21.5 C12.5 23.2, 9 25, 6 23 Z" fill="currentColor"/>
      <path d="M11 26.5 C18 22.5, 28 21.5, 36 24.5" stroke="#38BDF8" stroke-width="2.2" stroke-linecap="round"/>
      <text x="22" y="38.5" text-anchor="middle" fill="currentColor" font-size="5.8" font-weight="800" letter-spacing="0.9" font-family="Inter,sans-serif">SKYWALK</text>
    </svg>`,
  },
  nova: {
    name: 'NOVA',
    accent: '#22C55E',
    svg: `<svg viewBox="0 0 44 44" fill="none" aria-hidden="true">
      <path d="M10 28 L10 11 L24 25 L24 11" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="32.5" cy="14" r="3.4" fill="#22C55E"/>
      <text x="22" y="38.5" text-anchor="middle" fill="currentColor" font-size="6.4" font-weight="800" letter-spacing="1.6" font-family="Inter,sans-serif">NOVA</text>
    </svg>`,
  },
  niviuk: {
    name: 'NIVIUK',
    accent: '#E2E8F0',
    svg: `<svg viewBox="0 0 44 44" fill="none" aria-hidden="true">
      <path d="M7 26 L16 11 L24 21 L32 11 L37 26" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M12 26 L32 26" stroke="#F97316" stroke-width="2" stroke-linecap="round"/>
      <text x="22" y="38.5" text-anchor="middle" fill="currentColor" font-size="6.2" font-weight="800" letter-spacing="1.2" font-family="Inter,sans-serif">NIVIUK</text>
    </svg>`,
  },
  gin: {
    name: 'GIN',
    accent: '#F59E0B',
    svg: `<svg viewBox="0 0 44 44" fill="none" aria-hidden="true">
      <path d="M29 14.5 C26.5 11.8, 22 10.8, 18 12.2 C13.5 13.8, 11 18, 12 22.5 C13 26.8, 17 29.5, 22 29.2 C26.8 29, 30.5 26, 30.8 21.5 L22.5 21.5" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="32" cy="14" r="2.2" fill="#F59E0B"/>
      <text x="22" y="38.5" text-anchor="middle" fill="currentColor" font-size="6.6" font-weight="800" letter-spacing="2" font-family="Inter,sans-serif">GIN</text>
    </svg>`,
  },
  bgd: {
    name: 'BGD',
    accent: '#EC4899',
    svg: `<svg viewBox="0 0 44 44" fill="none" aria-hidden="true">
      <rect x="8" y="10" width="9" height="8" rx="1.5" fill="#F97316"/>
      <rect x="18.5" y="10" width="9" height="8" rx="1.5" fill="#38BDF8"/>
      <rect x="29" y="10" width="7" height="8" rx="1.5" fill="#22C55E"/>
      <rect x="8" y="19.5" width="13" height="7.5" rx="1.5" fill="currentColor"/>
      <rect x="22.5" y="19.5" width="13.5" height="7.5" rx="1.5" fill="#FACC15"/>
      <text x="22" y="38.5" text-anchor="middle" fill="currentColor" font-size="6.6" font-weight="800" letter-spacing="1.8" font-family="Inter,sans-serif">BGD</text>
    </svg>`,
  },
  swing: {
    name: 'SWING',
    accent: '#F97316',
    svg: `<svg viewBox="0 0 44 44" fill="none" aria-hidden="true">
      <path d="M31 14 C27 11, 16 11.5, 15 16 C14 20, 29 19.5, 29 24.5 C29 28.5, 18 29.5, 13 26.5" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/>
      <path d="M9 19 C15 16.5, 29 16.5, 35 19" stroke="#F97316" stroke-width="1.6" stroke-linecap="round" opacity="0.85"/>
      <text x="22" y="38.5" text-anchor="middle" fill="currentColor" font-size="6.2" font-weight="800" letter-spacing="1.3" font-family="Inter,sans-serif">SWING</text>
    </svg>`,
  },
  up: {
    name: 'UP',
    accent: '#38BDF8',
    svg: `<svg viewBox="0 0 44 44" fill="none" aria-hidden="true">
      <path d="M11 11 L11 22 C11 26.2, 14 28.5, 18 28.5 C22 28.5, 24.5 26.2, 24.5 22 L24.5 11" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/>
      <path d="M27.5 28.5 L27.5 11.5 L33 11.5 C36 11.5, 37.5 13.3, 37.5 15.8 C37.5 18.3, 36 20, 33 20 L27.5 20" stroke="#38BDF8" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
      <text x="22" y="38.5" text-anchor="middle" fill="currentColor" font-size="6.2" font-weight="800" letter-spacing="1.5" font-family="Inter,sans-serif">UP PG</text>
    </svg>`,
  },
  phi: {
    name: 'PHI',
    accent: '#F59E0B',
    svg: `<svg viewBox="0 0 44 44" fill="none" aria-hidden="true">
      <circle cx="22" cy="19.5" r="7.5" stroke="currentColor" stroke-width="2.5"/>
      <path d="M22 8.5 L22 30.5" stroke="#F59E0B" stroke-width="2.6" stroke-linecap="round"/>
      <text x="22" y="38.5" text-anchor="middle" fill="currentColor" font-size="6.6" font-weight="800" letter-spacing="2" font-family="Inter,sans-serif">PHI</text>
    </svg>`,
  },
  supair: {
    name: 'SUPAIR',
    accent: '#38BDF8',
    svg: `<svg viewBox="0 0 44 44" fill="none" aria-hidden="true">
      <path d="M7 22 C13 13.5, 31 13.5, 37 22 C31 19.5, 13 19.5, 7 22 Z" fill="currentColor"/>
      <path d="M13 25.5 L31 25.5" stroke="#38BDF8" stroke-width="2.2" stroke-linecap="round"/>
      <text x="22" y="38.5" text-anchor="middle" fill="currentColor" font-size="6" font-weight="800" letter-spacing="1.2" font-family="Inter,sans-serif">SUPAIR</text>
    </svg>`,
  },
  macpara: {
    name: 'MAC PARA',
    accent: '#EF4444',
    svg: `<svg viewBox="0 0 44 44" fill="none" aria-hidden="true">
      <path d="M8 27 L12 12 L22 22 L32 12 L36 27" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="22" cy="12" r="2.2" fill="#EF4444"/>
      <text x="22" y="38.5" text-anchor="middle" fill="currentColor" font-size="5.6" font-weight="800" letter-spacing="0.8" font-family="Inter,sans-serif">MAC PARA</text>
    </svg>`,
  },
  flow: {
    name: 'FLOW',
    accent: '#38BDF8',
    svg: `<svg viewBox="0 0 44 44" fill="none" aria-hidden="true">
      <path d="M8 17 C15 11, 25 11, 36 16" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
      <path d="M10 23 C17 18, 27 18, 34 22" stroke="#38BDF8" stroke-width="2.2" stroke-linecap="round"/>
      <path d="M14 28 C20 25, 27 25, 31 27" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" opacity="0.7"/>
      <text x="22" y="38.5" text-anchor="middle" fill="currentColor" font-size="6.4" font-weight="800" letter-spacing="1.5" font-family="Inter,sans-serif">FLOW</text>
    </svg>`,
  },
  dudek: {
    name: 'DUDEK',
    accent: '#F59E0B',
    svg: `<svg viewBox="0 0 44 44" fill="none" aria-hidden="true">
      <path d="M12 11 L23 11 C29.5 11, 33 14.5, 33 19.5 C33 24.5, 29.5 28, 23 28 L12 28 Z" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"/>
      <path d="M17 16 L24 19.5 L17 23" stroke="#F59E0B" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
      <text x="22" y="38.5" text-anchor="middle" fill="currentColor" font-size="6.2" font-weight="800" letter-spacing="1.2" font-family="Inter,sans-serif">DUDEK</text>
    </svg>`,
  },
  tripleseven: {
    name: '777',
    accent: '#22C55E',
    svg: `<svg viewBox="0 0 44 44" fill="none" aria-hidden="true">
      <path d="M8 13 L17 13 L12 27" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M18 13 L27 13 L22 27" stroke="#22C55E" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M28 13 L37 13 L32 27" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      <text x="22" y="38.5" text-anchor="middle" fill="currentColor" font-size="5.6" font-weight="800" letter-spacing="0.9" font-family="Inter,sans-serif">TRIPLE 7</text>
    </svg>`,
  },
};

/**
 * Model-specific emblem overrides (e.g. AirDesign Volt lightning emblem).
 */
const MODEL_BADGES = [
  {
    match: /\bvolt\b/i,
    brand: 'airdesign',
    label: 'VOLT',
    accent: '#FACC15',
    svg: `<svg viewBox="0 0 44 44" fill="none" aria-hidden="true">
      <circle cx="22" cy="22" r="13.5" stroke="currentColor" stroke-width="1.8" stroke-dasharray="16 5 18 5" opacity="0.65"/>
      <path d="M25.5 7 L14.5 23 L22 23 L18.5 37 L30.5 19.5 L23 19.5 Z" fill="#FACC15"/>
      <path d="M9 14 L12 19 M35 14 L32 19" stroke="#FACC15" stroke-width="1.6" stroke-linecap="round" opacity="0.8"/>
    </svg>`,
  },
  {
    match: /\bphoton\b/i,
    brand: 'ozone',
    label: 'PHOTON',
    accent: '#F97316',
    svg: `<svg viewBox="0 0 44 44" fill="none" aria-hidden="true">
      <circle cx="22" cy="22" r="7" stroke="#F97316" stroke-width="2.2"/>
      <circle cx="22" cy="22" r="2.6" fill="#F97316"/>
      <path d="M22 6 L22 11 M22 33 L22 38 M6 22 L11 22 M33 22 L38 22 M11 11 L14.5 14.5 M29.5 29.5 L33 33 M33 11 L29.5 14.5 M14.5 29.5 L11 33" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
    </svg>`,
  },
  {
    match: /\bpi\b/i,
    brand: 'advance',
    label: 'PI',
    accent: '#EF4444',
    svg: `<svg viewBox="0 0 44 44" fill="none" aria-hidden="true">
      <path d="M11 14 L33 14" stroke="#EF4444" stroke-width="2.8" stroke-linecap="round"/>
      <path d="M17 14 L16 31 M27 14 L27.5 28.5 C27.7 30.5, 29.2 31.2, 31 30.8" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/>
    </svg>`,
  },
  {
    match: /\barak\b/i,
    brand: 'skywalk',
    label: 'ARAK',
    accent: '#38BDF8',
    svg: `<svg viewBox="0 0 44 44" fill="none" aria-hidden="true">
      <path d="M7 29 L17 13 L23 22 L28 15 L37 29" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M11 33 L33 33" stroke="#38BDF8" stroke-width="2.2" stroke-linecap="round"/>
    </svg>`,
  },
];

function buildFallbackSvg(manufacturer = '') {
  const letters = String(manufacturer || 'PG')
    .replace(/[^A-Za-z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const mono =
    letters.length >= 2
      ? `${letters[0][0]}${letters[1][0]}`.toUpperCase()
      : (letters[0] || 'PG').slice(0, 3).toUpperCase();
  return `<svg viewBox="0 0 44 44" fill="none" aria-hidden="true">
    <path d="M7 22 C13 12.5, 31 12.5, 37 22 C31 19, 13 19, 7 22 Z" fill="currentColor" opacity="0.9"/>
    <path d="M15 21 L22 30 L29 21" stroke="#F97316" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
    <text x="22" y="39" text-anchor="middle" fill="currentColor" font-size="6.4" font-weight="800" letter-spacing="1.2" font-family="Inter,sans-serif">${mono}</text>
  </svg>`;
}

/**
 * Returns { brandSvg, modelBadgeSvg, brandName, accent } for a glider.
 */
export function getGliderEmblem(manufacturer = '', model = '') {
  const brandKey = normalizeBrandKey(manufacturer, model);
  const brandMeta = brandKey ? BRAND_META[brandKey] : null;
  const modelText = String(model || '').trim();

  const modelBadge =
    MODEL_BADGES.find((b) => b.match.test(modelText) && (!b.brand || !brandKey || b.brand === brandKey)) ||
    null;

  return {
    brandKey,
    brandName: brandMeta?.name || String(manufacturer || '').trim() || 'Wing',
    accent: modelBadge?.accent || brandMeta?.accent || '#F97316',
    brandSvg: brandMeta ? brandMeta.svg : buildFallbackSvg(manufacturer),
    modelBadgeSvg: modelBadge ? modelBadge.svg : null,
    modelBadgeLabel: modelBadge ? modelBadge.label : null,
  };
}
