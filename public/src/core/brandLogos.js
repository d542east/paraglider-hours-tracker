/**
 * Real manufacturer logos for paragliding brands.
 * Uses official manufacturer / XContest partner logo assets with a clean
 * monogram SVG fallback when offline or for unlisted makes.
 */

import { normalizeBrandKey } from './manufacturerCatalog.js';

const BRAND_LOGOS = {
  airdesign: {
    name: 'AirDesign',
    accent: '#FACC15',
    logoUrl: 'https://ad-gliders.com/wp-content/uploads/2023/01/logo-airdesign.png',
    fallbackUrl: 'https://s.xcontest.app/img/logos/airdesign_banner-xcontest.jpg',
  },
  ozone: {
    name: 'OZONE',
    accent: '#F97316',
    logoUrl: 'https://images.seeklogo.com/logo-png/27/1/ozone-paragliders-logo-png_seeklogo-277664.png',
    fallbackUrl: 'https://s.xcontest.app/img/logos/ozone-banner.gif',
  },
  advance: {
    name: 'ADVANCE',
    accent: '#EF4444',
    logoUrl: 'https://images.seeklogo.com/logo-png/0/1/advance-paragliders-and-kites-logo-png_seeklogo-3632.png',
    fallbackUrl: 'https://s.xcontest.app/img/logos/logo_ADV_xcontest_1.jpg',
  },
  skywalk: {
    name: 'SKYWALK',
    accent: '#38BDF8',
    logoUrl: 'https://s.xcontest.app/img/logos/skywalk2022.gif',
    fallbackUrl: null,
  },
  nova: {
    name: 'NOVA',
    accent: '#22C55E',
    logoUrl: 'https://images.seeklogo.com/logo-png/34/1/nova-performance-paragliders-logo-png_seeklogo-344830.png',
    fallbackUrl: 'https://s.xcontest.app/img/logos/nova2022.gif',
  },
  niviuk: {
    name: 'NIVIUK',
    accent: '#E2E8F0',
    logoUrl: 'https://images.seeklogo.com/logo-png/53/1/niviuk-logo-png_seeklogo-535752.png',
    fallbackUrl: 'https://s.xcontest.app/img/logos/NIVIUK-banner.png',
  },
  gin: {
    name: 'GIN',
    accent: '#F59E0B',
    logoUrl: 'https://s.xcontest.app/img/logos/gin.gif',
    fallbackUrl: null,
  },
  bgd: {
    name: 'BGD',
    accent: '#EC4899',
    logoUrl: 'https://s.xcontest.app/img/logos/bgd-banner1.png',
    fallbackUrl: null,
  },
  swing: {
    name: 'SWING',
    accent: '#F97316',
    logoUrl: 'https://s.xcontest.app/img/logos/swing2022.gif',
    fallbackUrl: null,
  },
  supair: {
    name: 'SUPAIR',
    accent: '#38BDF8',
    logoUrl: 'https://s.xcontest.app/img/logos/supair150.png',
    fallbackUrl: null,
  },
  macpara: {
    name: 'MAC PARA',
    accent: '#EF4444',
    logoUrl: 'https://s.xcontest.app/img/logos/macpara_banner.jpg',
    fallbackUrl: null,
  },
  phi: {
    name: 'PHI',
    accent: '#F59E0B',
    logoUrl: 'https://phi-air.com/wp-content/uploads/2022/01/Phi_logo_pos_orange-1-300x277.png',
    fallbackUrl: null,
  },
  dudek: {
    name: 'DUDEK',
    accent: '#F59E0B',
    logoUrl: 'https://images.seeklogo.com/logo-png/35/1/dudek-paragliders-logo-png_seeklogo-350166.png',
    fallbackUrl: null,
  },
  sky: {
    name: 'SKY',
    accent: '#38BDF8',
    logoUrl: 'https://s.xcontest.app/img/logos/sky-banner.png',
    fallbackUrl: null,
  },
  davinci: {
    name: 'DaVinci',
    accent: '#F97316',
    logoUrl: 'https://s.xcontest.app/img/logos/davinci-banner.png',
    fallbackUrl: null,
  },
  up: {
    name: 'UP',
    accent: '#38BDF8',
    logoUrl: 'https://www.google.com/s2/favicons?domain=up-paragliders.com&sz=128',
    fallbackUrl: null,
  },
  flow: {
    name: 'FLOW',
    accent: '#38BDF8',
    logoUrl: 'https://www.google.com/s2/favicons?domain=flowparagliders.com.au&sz=128',
    fallbackUrl: null,
  },
  tripleseven: {
    name: '777',
    accent: '#22C55E',
    logoUrl: 'https://www.google.com/s2/favicons?domain=777gliders.com&sz=128',
    fallbackUrl: null,
  },
};

function resolveExtraBrandKey(manufacturer = '', model = '') {
  const hay = `${manufacturer} ${model}`.toLowerCase();
  if (/\bdavinci\b/.test(hay)) return 'davinci';
  if (/\bsky\s+paragliders\b|^sky\b/.test(hay.trim()) && !/\bskywalk\b/.test(hay)) return 'sky';
  return null;
}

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
 * Returns { brandKey, brandName, accent, logoUrl, fallbackUrl, fallbackSvg } for a glider or reserve.
 */
export function getGliderEmblem(manufacturer = '', model = '') {
  const brandKey = normalizeBrandKey(manufacturer, model) || resolveExtraBrandKey(manufacturer, model);
  const meta = brandKey ? BRAND_LOGOS[brandKey] : null;
  const fallbackSvg = buildFallbackSvg(manufacturer || meta?.name || 'PG');

  return {
    brandKey,
    brandName: meta?.name || String(manufacturer || '').trim() || 'Wing',
    accent: meta?.accent || '#F97316',
    logoUrl: meta?.logoUrl || null,
    fallbackUrl: meta?.fallbackUrl || null,
    fallbackSvg,
  };
}
