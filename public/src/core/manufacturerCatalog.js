/**
 * Curated paraglider manufacturer & model maintenance intervals based on published
 * manufacturer manuals and service guidelines. Pilots can override any value.
 */

import { getDefaultIntervals } from './metrics.js';

/**
 * Brand-level defaults and model-specific overrides.
 * Each rule provides:
 *   trimHours, trimMonths, checkHours, checkMonths, source, note
 */
const BRAND_PROFILES = {
  advance: {
    displayName: 'ADVANCE',
    source: 'advance.swiss',
    standard: {
      trimHours: 75,
      trimMonths: 12,
      checkHours: 150,
      checkMonths: 24,
      note: 'ADVANCE standard: 24 mo or 150 h / 150 flights.',
    },
    lightweight: {
      trimHours: 50,
      trimMonths: 12,
      checkHours: 100,
      checkMonths: 24,
      note: 'ADVANCE light/ULS (PI, Theta ULS, Xi, Omega ULS): 24 mo or 100 h.',
    },
    lightModelRe: /\b(pi|theta|xi|omega|uls|dls|light|lite)\b/i,
  },
  airdesign: {
    displayName: 'AirDesign',
    source: 'ad-gliders.com',
    standard: {
      trimHours: 50,
      trimMonths: 12,
      checkHours: 150,
      checkMonths: 24,
      note: 'AirDesign FAQ: trim check at 30-50 h, full check every 150 h or 24 mo.',
    },
    lightweight: {
      trimHours: 40,
      trimMonths: 12,
      checkHours: 120,
      checkMonths: 24,
      note: 'AirDesign Superlight / 2-liner (Volt, Hero, Soar, SuSi): trim at 30-50 h, full check 120-150 h / 24 mo.',
    },
    lightModelRe: /\b(volt|hero|soar|susi|ufo|sl|superlight|light)\b/i,
  },
  ozone: {
    displayName: 'OZONE',
    source: 'flyozone.com',
    standard: {
      trimHours: 80,
      trimMonths: 18,
      checkHours: 150,
      checkMonths: 24,
      note: 'Ozone standard EN-A/B: trim check ~80 h, full check 150 h or 24 mo.',
    },
    lightweight: {
      trimHours: 60,
      trimMonths: 12,
      checkHours: 100,
      checkMonths: 24,
      note: 'Ozone lightweight / EN-C (Swift, Alpina, Geo, Lyght, Ultralite): trim ~60 h, full check 100 h / 24 mo.',
    },
    twoLiner: {
      trimHours: 50,
      trimMonths: 12,
      checkHours: 100,
      checkMonths: 24,
      note: 'Ozone 2-liner / comp (Photon, Zeno, Zeolite, Enzo, Submarine): trim every 50 h / 12 mo, full check 100 h / 24 mo.',
    },
    lightModelRe: /\b(swift|alpina|geo|lyght|ultralite|xxlite|lm|lite|light)\b/i,
    twoLinerRe: /\b(photon|zeno|zeolite|enzo|mantra|delta)\b/i,
  },
  skywalk: {
    displayName: 'SKYWALK',
    source: 'skywalk.info',
    standard: {
      trimHours: 75,
      trimMonths: 18,
      checkHours: 150,
      checkMonths: 24,
      note: 'Skywalk standard: 2-year inspection (24 mo / 150 h) + Easy-Trim-Check.',
    },
    lightweight: {
      trimHours: 60,
      trimMonths: 12,
      checkHours: 100,
      checkMonths: 24,
      note: 'Skywalk lightweight / XC (Arak Air, Cumeo, Mint, X-Alps, Masala): trim ~60 h, full check 100 h / 24 mo.',
    },
    lightModelRe: /\b(air|cumeo|mint|x-?alps|masala|spirit|light|lite)\b/i,
  },
  nova: {
    displayName: 'NOVA',
    source: 'nova.eu',
    standard: {
      trimHours: 50,
      trimMonths: 12,
      checkHours: 100,
      checkMonths: 24,
      note: 'NOVA: Trim Tuning (NTT) after 20-50 h / 12 mo; Full Service every 100 h or 24 mo.',
    },
    lightweight: {
      trimHours: 40,
      trimMonths: 12,
      checkHours: 100,
      checkMonths: 24,
      note: 'NOVA Light / 2-liner (Xenon, Codock, Mentor Light, Bantam, Doubleskin): NTT 20-40 h, Full Service 100 h / 24 mo.',
    },
    lightModelRe: /\b(xenon|codock|bantam|doubleskin|light|lite)\b/i,
  },
  niviuk: {
    displayName: 'NIVIUK',
    source: 'niviuk.com',
    standard: {
      trimHours: 50,
      trimMonths: 12,
      checkHours: 100,
      checkMonths: 24,
      note: 'Niviuk official guide: first trim check ~30-50 h, full periodic check every 100 h or 24 mo.',
    },
    lightweight: {
      trimHours: 40,
      trimMonths: 12,
      checkHours: 100,
      checkMonths: 24,
      note: 'Niviuk P-series / 2-liner (Artik R, Peak, Klimber, Kode P, Ikuma P): trim ~40 h, full check 100 h / 24 mo.',
    },
    lightModelRe: /\b(artik\s*r|peak|icepeak|klimber|kode|\bp\b|plume|light)\b/i,
  },
  gin: {
    displayName: 'GIN',
    source: 'gingliders.com',
    standard: {
      trimHours: 75,
      trimMonths: 18,
      checkHours: 150,
      checkMonths: 24,
      note: 'GIN standard: periodic check every 150 h or 24 mo.',
    },
    lightweight: {
      trimHours: 50,
      trimMonths: 12,
      checkHours: 100,
      checkMonths: 24,
      note: 'GIN XC / lightweight (Camino, Bonanza, Leopard, Boomerang, Explorer, Yeti): trim 50 h, check 100 h / 24 mo.',
    },
    lightModelRe: /\b(camino|bonanza|leopard|boomerang|explorer|yeti|step|light|lite)\b/i,
  },
  bgd: {
    displayName: 'BGD',
    source: 'flybgd.com',
    standard: {
      trimHours: 75,
      trimMonths: 18,
      checkHours: 150,
      checkMonths: 24,
      note: 'BGD manual: full inspection every 150 h or 24 mo.',
    },
    lightweight: {
      trimHours: 50,
      trimMonths: 12,
      checkHours: 100,
      checkMonths: 24,
      note: 'BGD XC / lightweight (Diva, Lynx, Base Lite, Cure, Echo): trim 50 h, check 100 h / 24 mo.',
    },
    lightModelRe: /\b(diva|lynx|cure|echo|lite|light)\b/i,
  },
  swing: {
    displayName: 'SWING',
    source: 'swing.de',
    standard: {
      trimHours: 75,
      trimMonths: 18,
      checkHours: 150,
      checkMonths: 24,
      note: 'SWING official: periodic inspection every 150 h or 24 mo (includes trim optimization).',
    },
    lightweight: {
      trimHours: 50,
      trimMonths: 12,
      checkHours: 100,
      checkMonths: 12,
      note: 'SWING high-performance / light / comp (Libra, Stellar, Nyos, Sphera): 100 h or 12 mo check.',
    },
    lightModelRe: /\b(libra|stellar|sphera|nyos|rs\s*lite|lite|light)\b/i,
  },
  up: {
    displayName: 'UP',
    source: 'up-paragliders.com',
    standard: {
      trimHours: 75,
      trimMonths: 18,
      checkHours: 150,
      checkMonths: 24,
      note: 'UP standard (Dena, Makalu, Mana, Kibo, Summit): full check every 150 h or 24 mo.',
    },
    lightweight: {
      trimHours: 50,
      trimMonths: 12,
      checkHours: 100,
      checkMonths: 24,
      note: 'UP XC / lightweight (Trango, Meru, Kangri, Torre, Guru): trim 50 h, check 100 h / 24 mo.',
    },
    lightModelRe: /\b(trango|meru|kangri|torre|guru|x-?light|light|lite)\b/i,
  },
  phi: {
    displayName: 'PHI',
    source: 'phi-air.com',
    standard: {
      trimHours: 80,
      trimMonths: 18,
      checkHours: 150,
      checkMonths: 24,
      note: 'PHI official: 2-year full check (24 mo / 150 h); line strength check at 200 h / 24 mo.',
    },
    lightweight: {
      trimHours: 60,
      trimMonths: 12,
      checkHours: 120,
      checkMonths: 24,
      note: 'PHI light / XC (Maestro, Allegro, Scala, Beat Light, Sola UL): 24 mo / 120 h check.',
    },
    lightModelRe: /\b(maestro|allegro|scala|sola|light|ul|x-?alps)\b/i,
  },
  supair: {
    displayName: 'SUPAIR',
    source: 'supair.com',
    standard: {
      trimHours: 75,
      trimMonths: 18,
      checkHours: 150,
      checkMonths: 24,
      note: 'Supair standard (Birdy, Leaf, Step, Sora): check every 150 h or 24 mo.',
    },
    lightweight: {
      trimHours: 50,
      trimMonths: 12,
      checkHours: 100,
      checkMonths: 24,
      note: 'Supair XC / light (Savage, Wild, Leaf Light, Step Light): trim 50 h, check 100 h / 24 mo.',
    },
    lightModelRe: /\b(savage|wild|light|lite)\b/i,
  },
  macpara: {
    displayName: 'MAC PARA',
    source: 'macpara.com',
    standard: {
      trimHours: 75,
      trimMonths: 18,
      checkHours: 150,
      checkMonths: 24,
      note: 'MAC Para standard: full check every 150 h or 24 mo.',
    },
    lightweight: {
      trimHours: 50,
      trimMonths: 12,
      checkHours: 100,
      checkMonths: 24,
      note: 'MAC Para XC / light (VerVe, Elan, Magus, Aravis): trim 50 h, check 100 h / 24 mo.',
    },
    lightModelRe: /\b(verve|elan|magus|aravis|light|lite)\b/i,
  },
  flow: {
    displayName: 'FLOW',
    source: 'flowparagliders.com.au',
    standard: {
      trimHours: 75,
      trimMonths: 18,
      checkHours: 150,
      checkMonths: 24,
      note: 'Flow standard: full check every 150 h or 24 mo.',
    },
    lightweight: {
      trimHours: 50,
      trimMonths: 12,
      checkHours: 100,
      checkMonths: 24,
      note: 'Flow XC / 2-liner (Fusion, XCRacer, Spectra, Freedom): trim 50 h, check 100 h / 24 mo.',
    },
    lightModelRe: /\b(fusion|xcracer|spectra|cosmos|light|lite)\b/i,
  },
  dudek: {
    displayName: 'DUDEK',
    source: 'dudek.eu',
    standard: {
      trimHours: 75,
      trimMonths: 18,
      checkHours: 150,
      checkMonths: 24,
      note: 'Dudek standard: periodic check every 150 h or 24 mo.',
    },
    lightweight: {
      trimHours: 50,
      trimMonths: 12,
      checkHours: 100,
      checkMonths: 24,
      note: 'Dudek light / XC (Run&Fly, V-King, Coden): trim 50 h, check 100 h / 24 mo.',
    },
    lightModelRe: /\b(run\s*&?\s*fly|v-?king|coden|light|lite)\b/i,
  },
  tripleseven: {
    displayName: 'TRIPLE SEVEN',
    source: '777gliders.com',
    standard: {
      trimHours: 75,
      trimMonths: 18,
      checkHours: 150,
      checkMonths: 24,
      note: 'Triple Seven standard (Knight, Rook, Pawn): check every 150 h or 24 mo.',
    },
    lightweight: {
      trimHours: 50,
      trimMonths: 12,
      checkHours: 100,
      checkMonths: 24,
      note: 'Triple Seven XC / 2-liner (Queen, King, Gambits, Q-Light): trim 50 h, check 100 h / 24 mo.',
    },
    lightModelRe: /\b(queen|king|q-?light|r-?light|k-?light|light|lite)\b/i,
  },
};

export function normalizeBrandKey(manufacturer = '', model = '') {
  const combined = `${manufacturer} ${model}`.toLowerCase().trim();
  const m = String(manufacturer || '').toLowerCase().trim();
  const test = (re) => re.test(m) || re.test(combined);

  if (test(/\bair\s*design\b|\bad\s+volt\b|\bad\s+hero\b/)) return 'airdesign';
  if (test(/\bozone\b/)) return 'ozone';
  if (test(/\badvance\b/)) return 'advance';
  if (test(/\bskywalk\b/)) return 'skywalk';
  if (test(/\bnova\b/)) return 'nova';
  if (test(/\bniviuk\b/)) return 'niviuk';
  if (test(/\bgin\b|\bgin\s*gliders\b/)) return 'gin';
  if (test(/\bbgd\b|\bbruce\s*goldsmith\b/)) return 'bgd';
  if (test(/\bswing\b/)) return 'swing';
  if (test(/\bup\b|\bup\s*international\b|\bup\s*paragliders\b/)) return 'up';
  if (test(/\bphi\b|\bphi-?air\b/)) return 'phi';
  if (test(/\bsup\s*air\b/)) return 'supair';
  if (test(/\bmac\s*para\b/)) return 'macpara';
  if (test(/\bflow\b/)) return 'flow';
  if (test(/\bdudek\b/)) return 'dudek';
  if (test(/\btriple\s*seven\b|\b777\b/)) return 'tripleseven';
  return null;
}

/**
 * Resolve recommended trim & full-check intervals for a specific wing.
 * Matches brand + model first, then falls back cleanly to EN-class defaults.
 */
export function lookupManufacturerSpec(manufacturer = '', model = '', faiClass = '') {
  const brandKey = normalizeBrandKey(manufacturer, model);
  const classNorm = String(faiClass || '').toUpperCase().trim();
  const isHighPerfClass =
    classNorm.includes('CCC') || classNorm.includes('D') || classNorm.includes('C');

  if (brandKey && BRAND_PROFILES[brandKey]) {
    const profile = BRAND_PROFILES[brandKey];
    const modelText = String(model || '').trim();

    let picked = profile.standard;
    let tier = 'standard';

    if (profile.twoLiner && profile.twoLinerRe?.test(modelText)) {
      picked = profile.twoLiner;
      tier = '2-liner / performance';
    } else if (profile.lightweight && (profile.lightModelRe?.test(modelText) || isHighPerfClass)) {
      picked = profile.lightweight;
      tier = profile.lightModelRe?.test(modelText) ? 'light / XC model' : `${classNorm || 'XC'} class`;
    }

    // For EN-D / CCC competition wings, tighten trim if brand standard is looser
    let { trimHours, trimMonths, checkHours, checkMonths } = picked;
    if (classNorm.includes('CCC')) {
      trimHours = Math.min(trimHours, 30);
      trimMonths = Math.min(trimMonths, 6);
      checkHours = Math.min(checkHours, 80);
      checkMonths = Math.min(checkMonths, 12);
    } else if (classNorm.includes('D')) {
      trimHours = Math.min(trimHours, 40);
      trimMonths = Math.min(trimMonths, 12);
      checkHours = Math.min(checkHours, 100);
      checkMonths = Math.min(checkMonths, 18);
    }

    return {
      matched: true,
      brandKey,
      brandName: profile.displayName,
      tier,
      source: profile.source,
      note: picked.note,
      trimHours,
      trimMonths,
      checkHours,
      checkMonths,
    };
  }

  const fallback = getDefaultIntervals(faiClass);
  return {
    matched: false,
    brandKey: null,
    brandName: manufacturer || 'Generic',
    tier: faiClass || 'Default',
    source: 'EN-class standard',
    note: `General ${faiClass || 'paraglider'} baseline (${fallback.trimHours}h/${fallback.trimMonths}mo trim, ${fallback.checkHours}h/${fallback.checkMonths}mo check).`,
    ...fallback,
  };
}
