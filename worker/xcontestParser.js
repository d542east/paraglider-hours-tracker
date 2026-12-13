/**
 * Pure HTML & text parser for public XContest pilot pages:
 *   - https://www.xcontest.org/world/en/pilots/detail:<username>
 *   - https://www.xcontest.org/<season>/world/en/pilots/detail:<username>
 *
 * Runs cleanly inside Cloudflare Workers (zero DOM/Node dependencies)
 * and is unit-tested in Node.js.
 */

export function decodeHtmlEntities(str = '') {
  return String(str)
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

export function stripTags(html = '') {
  return decodeHtmlEntities(String(html).replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

export function getCurrentXContestSeason(now = new Date()) {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + 1;
  return month >= 10 ? year + 1 : year;
}

/**
 * Parse a duration token like "4:55", "11:39:30", "3 h 46 min", or "PT2H15M" into seconds.
 */
export function parseDurationText(text = '') {
  const str = String(text || '').trim();
  if (!str) return 0;

  // ISO-8601 e.g. PT4H55M
  const iso = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?/i.exec(str);
  if (iso && (iso[1] || iso[2] || iso[3])) {
    return Math.round(Number(iso[1] || 0) * 3600 + Number(iso[2] || 0) * 60 + Number(iso[3] || 0));
  }

  // HH:MM:SS
  const hms = /\b(\d{1,2}):(\d{2}):(\d{2})\b/.exec(str);
  if (hms) {
    return Number(hms[1]) * 3600 + Number(hms[2]) * 60 + Number(hms[3]);
  }

  // H:MM (with optional trailing "h" or standalone in duration column)
  const hm = /\b(\d{1,2}):(\d{2})\b/.exec(str);
  if (hm) {
    return Number(hm[1]) * 3600 + Number(hm[2]) * 60;
  }

  // "3 h 46 min"
  const verbose = /(\d+)\s*h(?:ours?)?\s*(?:(\d+)\s*m(?:in)?)?/i.exec(str);
  if (verbose) {
    return Number(verbose[1]) * 3600 + Number(verbose[2] || 0) * 60;
  }

  return 0;
}

/**
 * Parse XContest's DD.MM.YYYY (or DD.MM.YY) + optional HH:MM into ISO UTC string.
 */
export function parseXContestDateTime(dateStr, timeStr = '12:00') {
  const dm = /(\d{1,2})\.(\d{1,2})\.(\d{2,4})/.exec(String(dateStr || ''));
  if (!dm) return null;
  const day = Number(dm[1]);
  const month = Number(dm[2]);
  let year = Number(dm[3]);
  if (year < 100) year += 2000;

  const tm = /(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(String(timeStr || ''));
  const hh = tm ? Number(tm[1]) : 12;
  const mm = tm ? Number(tm[2]) : 0;
  const ss = tm && tm[3] ? Number(tm[3]) : 0;

  const d = new Date(Date.UTC(year, month - 1, day, hh, mm, ss));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function mapCategoryClassToFai(rawClassAttr = '') {
  const cls = String(rawClassAttr);
  if (/\bcat-T\b/i.test(cls)) return 'Tandem';
  if (/\bcat-C\b/i.test(cls)) return 'EN-D';
  if (/\bcat-B\b/i.test(cls)) return 'EN-C';
  if (/\bcat-A\b/i.test(cls)) return 'EN-B';
  return '';
}

function detectRouteType(rowHtml) {
  if (/closed\s+fai|fai-closed|fl-c-fai/i.test(rowHtml)) return 'Closed FAI triangle';
  if (/fai\s+triangle|fl-fai/i.test(rowHtml)) return 'FAI triangle';
  if (/flat\s+triangle|free\s+triangle|fl-tri/i.test(rowHtml)) return 'Free triangle';
  return 'Free flight';
}

/**
 * Extract pilot profile display name & country from an XContest pilot detail HTML page.
 */
export function parsePilotHeader(html, fallbackUsername) {
  const h1Match = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  const rawHeading = h1Match ? stripTags(h1Match[1]) : fallbackUsername;
  // Often formatted like "Pilot: Jason Davis [US]" or "Jason Davis"
  const cleanName = rawHeading
    .replace(/^pilot(?:\s+detail)?\s*[:\-]\s*/i, '')
    .replace(/\s*\[[A-Z]{2}\]\s*$/, '')
    .trim();
  const countryMatch = /\[([A-Z]{2})\]/.exec(rawHeading);
  return {
    username: fallbackUsername,
    displayName: cleanName || fallbackUsername,
    country: countryMatch ? countryMatch[1] : '',
  };
}

/**
 * Extract airtime duration in seconds from an individual XContest flight detail page HTML.
 */
export function parseFlightDetailDuration(html) {
  // Look for labeled duration / airtime rows (e.g. "Airtime: 4:55 h", "Duration: 03:46:50", "⌛ 11:39:30 h")
  const labeled =
    /(?:airtime|duration|flight\s*time|doba\s*letu)[^<\d]{0,40}(?:<[^>]+>\s*)*(\d{1,2}:\d{2}(?::\d{2})?)/i.exec(
      html
    );
  if (labeled) return parseDurationText(labeled[1]);

  const hourglass = /(?:\u231B|&#8987;)\s*(\d{1,2}:\d{2}(?::\d{2})?)/i.exec(html);
  if (hourglass) return parseDurationText(hourglass[1]);

  return 0;
}

/**
 * Parse all flight rows from an XContest pilot detail / flights HTML page.
 * Returns `{ flights, hasNextPage, nextStartOffset }`.
 */
export function parseXContestFlightsHtml(html, { username, season }) {
  const tableMatch =
    /<table[^>]*class="[^"]*\bflights\b[^"]*"[^>]*>([\s\S]*?)<\/table>/i.exec(html) ||
    /<table[^>]*id="[^"]*flights[^"]*"[^>]*>([\s\S]*?)<\/table>/i.exec(html);

  if (!tableMatch) {
    return { flights: [], hasNextPage: false, nextStartOffset: null };
  }

  const tableHtml = tableMatch[1];

  // Inspect header cells if present so we can map column indices accurately
  const headerCells = [];
  const theadMatch = /<thead[^>]*>([\s\S]*?)<\/thead>/i.exec(tableHtml);
  if (theadMatch) {
    const thRegex = /<th[^>]*>([\s\S]*?)<\/th>/gi;
    let m;
    while ((m = thRegex.exec(theadMatch[1])) !== null) {
      headerCells.push(stripTags(m[1]).toLowerCase());
    }
  }

  const findColIdx = (patterns) =>
    headerCells.findIndex((h) => patterns.some((p) => h.includes(p)));

  const durationColIdx = findColIdx(['duration', 'airtime', 'time', 'length']);
  const takeoffColIdx = findColIdx(['launch', 'takeoff', 'start', 'site']);
  const distanceColIdx = findColIdx(['length', 'dist', 'km']);
  const pointsColIdx = findColIdx(['points', 'pts', 'score']);

  const tbodyHtml = (/<tbody[^>]*>([\s\S]*?)<\/tbody>/i.exec(tableHtml) || [, tableHtml])[1];
  const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;

  const flights = [];
  let rowMatch;
  let rowIndex = 0;

  while ((rowMatch = trRegex.exec(tbodyHtml)) !== null) {
    const rowHtml = rowMatch[1];
    if (/<th\b/i.test(rowHtml)) continue;

    const cells = [];
    const tdRegex = /<td([^>]*)>([\s\S]*?)<\/td>/gi;
    let tdMatch;
    while ((tdMatch = tdRegex.exec(rowHtml)) !== null) {
      cells.push({ attrs: tdMatch[1] || '', html: tdMatch[2] || '', text: stripTags(tdMatch[2] || '') });
    }
    if (cells.length < 4) continue;

    // Find flight detail URL: /flights/detail:<user>/<DD.MM.YYYY>/<HH:MM>
    const detailLinkMatch = /href="([^"]*\/flights\/detail:[^"]+)"/i.exec(rowHtml);
    const detailHref = detailLinkMatch ? decodeHtmlEntities(detailLinkMatch[1]) : null;
    const detailUrl = detailHref
      ? detailHref.startsWith('http')
        ? detailHref
        : `https://www.xcontest.org${detailHref.startsWith('/') ? '' : '/'}${detailHref}`
      : null;

    // Extract date & start time from detail link first (most reliable), fallback to cell text
    let dateIso = null;
    if (detailHref) {
      const linkDate = /\/detail:[^/]+\/(\d{1,2}\.\d{1,2}\.\d{2,4})\/(\d{1,2}:\d{2})/i.exec(detailHref);
      if (linkDate) {
        dateIso = parseXContestDateTime(linkDate[1], linkDate[2]);
      }
    }
    if (!dateIso) {
      for (const c of cells) {
        const dt = /(\d{1,2}\.\d{1,2}\.\d{2,4})/.exec(c.text);
        if (dt) {
          const tm = /(\d{1,2}:\d{2})/.exec(c.text);
          dateIso = parseXContestDateTime(dt[1], tm ? tm[1] : '12:00');
          if (dateIso) break;
        }
      }
    }
    if (!dateIso) continue;

    // Glider cell: look for cat-A / cat-B / cat-C / cat-T or glider title attribute
    let gliderName = '';
    let faiClass = '';
    const gliderCell =
      cells.find((c) => /\bcat-[ABCT]\b/i.test(c.attrs)) ||
      cells.find((c) => /class="[^"]*\b(?:single|tandem|sponsor|glider)\b/i.test(c.html));

    if (gliderCell) {
      faiClass = mapCategoryClassToFai(gliderCell.attrs);
      const titleAttr = /title="([^"]+)"/i.exec(gliderCell.html) || /title="([^"]+)"/i.exec(gliderCell.attrs);
      gliderName = decodeHtmlEntities(titleAttr ? titleAttr[1] : gliderCell.text).trim();
    }
    if (!gliderName) {
      gliderName = 'Unknown Glider';
    }

    // Takeoff & country
    let takeoff = 'Unknown Launch';
    let country = '';
    const launchCell =
      cells.find((c) => /class="[^"]*\blaunch\b/i.test(c.attrs) || /\/flights-search\/\?filter\[point\]/i.test(c.html)) ||
      (takeoffColIdx !== -1 ? cells[takeoffColIdx] : null);

    if (launchCell) {
      const isoMatch = /\b(?:title|alt)="([A-Z]{2})"/i.exec(launchCell.html) || /\[([A-Z]{2})\]/.exec(launchCell.text);
      if (isoMatch) country = isoMatch[1].toUpperCase();
      takeoff = launchCell.text.replace(/\[[A-Z]{2}\]/g, '').trim() || 'Unknown Launch';
    }

    // Distance (km) and points
    let distanceKm = 0;
    let points = 0;
    for (let i = 0; i < cells.length; i += 1) {
      const txt = cells[i].text;
      const kmMatch = /(\d+(?:[.,]\d+)?)\s*km\b/i.exec(txt);
      if (kmMatch && !distanceKm) {
        distanceKm = Number(kmMatch[1].replace(',', '.')) || 0;
      }
      const ptsMatch = /(\d+(?:[.,]\d+)?)\s*p\.?$/i.exec(txt);
      if (ptsMatch && !points) {
        points = Number(ptsMatch[1].replace(',', '.')) || 0;
      }
    }
    if (!distanceKm && distanceColIdx !== -1 && cells[distanceColIdx]) {
      const num = /(\d+(?:[.,]\d+)?)/.exec(cells[distanceColIdx].text);
      if (num) distanceKm = Number(num[1].replace(',', '.')) || 0;
    }
    if (!points && pointsColIdx !== -1 && cells[pointsColIdx]) {
      const num = /(\d+(?:[.,]\d+)?)/.exec(cells[pointsColIdx].text);
      if (num) points = Number(num[1].replace(',', '.')) || 0;
    }

    // Duration / airtime (avoid confusing takeoff HH:MM with duration)
    let durationSec = 0;
    const explicitDurCell =
      cells.find((c) => /class="[^"]*\b(?:dur|duration|airtime)\b/i.test(c.attrs)) ||
      (durationColIdx !== -1 && !headerCells[durationColIdx].includes('start')
        ? cells[durationColIdx]
        : null);

    if (explicitDurCell) {
      durationSec = parseDurationText(explicitDurCell.text);
    }
    if (!durationSec) {
      // Look for an explicit HH:MM:SS or "Xh Ym" token anywhere in the row
      for (const c of cells) {
        if (/\b\d{1,2}:\d{2}:\d{2}\b/.test(c.text) || /\b\d{1,2}:\d{2}\s*h\b/i.test(c.text)) {
          durationSec = parseDurationText(c.text);
          if (durationSec) break;
        }
      }
    }

    const id = detailHref
      ? `xc:${detailHref.replace(/^https?:\/\/[^/]+/, '')}`
      : `xc:${season}:${username}:${dateIso}:${rowIndex}`;

    flights.push({
      id,
      date: dateIso,
      season: Number(season),
      gliderName,
      faiClass,
      durationSec,
      durationMissing: durationSec === 0,
      distanceKm: Math.round(distanceKm * 100) / 100,
      points: Math.round(points * 100) / 100,
      routeType: detectRouteType(rowHtml),
      takeoff,
      country,
      url: detailUrl,
      source: 'xcontest_public_sync',
    });

    rowIndex += 1;
  }

  // Detect XContest pagination link: flights[start]=100 (or pilot_flights[start]=100)
  const nextMatch = /(?:pilot_flights|flights)\[start\]=(\d+)/gi;
  let maxOffset = null;
  let nm;
  while ((nm = nextMatch.exec(html)) !== null) {
    const val = Number(nm[1]);
    if (Number.isFinite(val) && val > 0 && (maxOffset === null || val > maxOffset)) {
      maxOffset = val;
    }
  }

  return {
    flights,
    hasNextPage: flights.length >= 100 && maxOffset !== null,
    nextStartOffset: maxOffset,
  };
}
