import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HASH_PREFIX,
  buildBookmarkletHref,
  buildBookmarkletSource,
  decodeBookmarkletHash,
  encodeBookmarkletPayload,
} from '../public/src/services/bookmarklet.js';

test('encodeBookmarkletPayload and decodeBookmarkletHash round-trip flights including Unicode sites', () => {
  const flights = [
    {
      id: 'xc:/2026/world/en/flights/detail:d542east/18.11.2026/11:20',
      date: '2026-11-18T11:20:00.000Z',
      gliderName: 'OZONE Photon',
      faiClass: 'EN-C',
      durationSec: 12300,
      distanceKm: 74.35,
      points: 118.96,
      routeType: 'FAI triangle',
      takeoff: 'St. Hilaire du Touvet — Dent de Crolles',
      country: 'FR',
      url: '/2026/world/en/flights/detail:d542east/18.11.2026/11:20',
    },
    {
      id: 'xc:/2026/world/en/flights/detail:d542east/04.10.2026/13:05',
      date: '2026-10-04T13:05:00.000Z',
      gliderName: 'ADVANCE PI 3',
      faiClass: 'EN-B',
      durationSec: 0,
      distanceKm: 41.2,
      points: 41.2,
      routeType: 'Free flight',
      takeoff: 'Chelan Butte',
      country: 'US',
      url: '/2026/world/en/flights/detail:d542east/04.10.2026/13:05',
    },
  ];

  const hash = encodeBookmarkletPayload({
    pilot: 'd542east',
    season: 2027,
    flights,
  });
  assert.ok(hash.startsWith(HASH_PREFIX));

  const decoded = decodeBookmarkletHash(hash);
  assert.equal(decoded.pilot, 'd542east');
  assert.equal(decoded.season, 2027);
  assert.equal(decoded.flights.length, 2);

  assert.equal(decoded.flights[0].gliderName, 'OZONE Photon');
  assert.equal(decoded.flights[0].durationSec, 12300);
  assert.equal(decoded.flights[0].durationMissing, false);
  assert.equal(decoded.flights[0].takeoff, 'St. Hilaire du Touvet — Dent de Crolles');
  assert.equal(
    decoded.flights[0].url,
    'https://www.xcontest.org/2026/world/en/flights/detail:d542east/18.11.2026/11:20'
  );
  assert.equal(decoded.flights[0].source, 'xcontest_bookmarklet');

  assert.equal(decoded.flights[1].durationSec, 0);
  assert.equal(decoded.flights[1].durationMissing, true);
});

test('decodeBookmarkletHash returns null for unrelated hashes and throws on malformed import payload', () => {
  assert.equal(decodeBookmarkletHash(''), null);
  assert.equal(decodeBookmarkletHash('#section-top'), null);
  assert.throws(() => decodeBookmarkletHash(`${HASH_PREFIX}not-valid-base64-json`));
});

test('buildBookmarkletSource and buildBookmarkletHref produce valid JavaScript targeting dashboardUrl', () => {
  const target = 'https://paraglider-hours-tracker.example.workers.dev/';
  const src = buildBookmarkletSource(target);
  const href = buildBookmarkletHref(target);

  assert.ok(href.startsWith('javascript:'));
  assert.ok(src.includes(JSON.stringify(target)));

  // Compile check: Function constructor parses the generated JS without SyntaxError
  assert.doesNotThrow(() => new Function(src));
});

test('generated bookmarklet parses a realistic XContest My Flights DOM and emits decodable import URL', () => {
  const target = 'https://wings.example.com/';
  const src = buildBookmarkletSource(target);

  // Build minimal mock DOM matching XContest My Flights table structure
  const makeCell = ({ text = '', className = '', attrs = {}, children = [] }) => ({
    textContent: text,
    className,
    getAttribute: (k) => attrs[k] ?? null,
    querySelector: (sel) => {
      if (sel === '[title]') return children.find((c) => c.attrs?.title) || null;
      if (sel === '[title],[alt]') return children.find((c) => c.attrs?.title || c.attrs?.alt) || null;
      if (sel.includes('flights-search')) return children.find((c) => c.attrs?.href?.includes('flights-search')) || null;
      if (sel.includes('.single')) return children.find((c) => c.className?.includes('single')) || null;
      return null;
    },
  });

  const linkEl = { getAttribute: (k) => (k === 'href' ? '/2026/world/en/flights/detail:d542east/18.11.2026/11:20' : null) };
  const rowCells = [
    makeCell({ text: '1' }),
    makeCell({ text: '18.11.2026 11:20' }),
    makeCell({
      text: 'Tiger Mountain [US]',
      className: 'launch',
      children: [{ attrs: { href: '/world/en/flights-search/?filter[point]=1', title: 'US' }, getAttribute(k) { return this.attrs[k]; } }],
    }),
    makeCell({ text: 'FAI triangle', className: 'fl-fai' }),
    makeCell({ text: '74.3 km' }),
    makeCell({ text: '118.88 p.' }),
    makeCell({
      text: 'Photon',
      className: 'cat-B',
      children: [{ className: 'single', attrs: { title: 'OZONE Photon' }, getAttribute(k) { return this.attrs[k]; } }],
    }),
    makeCell({ text: '3:25', className: 'dur' }),
    makeCell({ text: 'detail' }),
  ];

  const tr = {
    innerHTML: '<td class="fl-fai">FAI triangle</td>',
    querySelector: (sel) => (sel.includes('flights/detail:') ? linkEl : null),
    querySelectorAll: (sel) => (sel === 'td' ? rowCells : []),
  };

  const thTexts = ['#', 'Start time', 'Launch', 'Route', 'Length', 'Points', 'Glider', 'Duration', 'Info'];
  const table = {
    querySelector: (sel) => (sel === 'tbody tr' ? tr : null),
    querySelectorAll: (sel) => {
      if (sel === 'thead th') return thTexts.map((t) => ({ textContent: t }));
      if (sel === 'tbody tr') return [tr];
      return [];
    },
  };

  let openedUrl = null;
  const mockDocument = {
    querySelector: (sel) => {
      if (sel.includes('XClist')) return table;
      if (sel === '#login strong') return { textContent: ' d542east ' };
      return null;
    },
    querySelectorAll: () => [],
    getElementById: () => null,
  };
  const mockLocation = {
    hostname: 'www.xcontest.org',
    pathname: '/2026/world/en/my-flights/',
  };
  const mockWindow = {
    open: (url) => {
      openedUrl = url;
      return {};
    },
  };

  const runner = new Function('document', 'location', 'window', 'alert', src);
  runner(mockDocument, mockLocation, mockWindow, (msg) => {
    throw new Error(`Unexpected alert: ${msg}`);
  });

  assert.ok(openedUrl && openedUrl.startsWith(`${target}${HASH_PREFIX}`));
  const hash = openedUrl.slice(target.length);
  const decoded = decodeBookmarkletHash(hash);

  assert.equal(decoded.pilot, 'd542east');
  assert.equal(decoded.season, 2026);
  assert.equal(decoded.flights.length, 1);
  assert.equal(decoded.flights[0].gliderName, 'OZONE Photon');
  assert.equal(decoded.flights[0].faiClass, 'EN-C');
  assert.equal(decoded.flights[0].durationSec, 3 * 3600 + 25 * 60);
  assert.equal(decoded.flights[0].distanceKm, 74.3);
  assert.equal(decoded.flights[0].takeoff, 'Tiger Mountain');
  assert.equal(decoded.flights[0].country, 'US');
});

test('generated bookmarklet parses XContest spaced-colon airtime ("0 : 49 h" -> 49 min, NOT 49 hours) and EN class letter', () => {
  const target = 'https://wings.example.com/';
  const src = buildBookmarkletSource(target);

  const makeCell = ({ text = '', className = '', attrs = {}, children = [] }) => ({
    textContent: text,
    className,
    getAttribute: (k) => attrs[k] ?? null,
    querySelector: (sel) => {
      if (sel === '[title]') return children.find((c) => c.attrs?.title) || null;
      if (sel === '.cic') return children.find((c) => c.className?.includes('cic')) || null;
      if (sel.includes('a.lau')) return children.find((c) => c.className?.includes('lau')) || null;
      if (sel === '[title],[alt]') return children.find((c) => c.attrs?.title || c.attrs?.alt) || null;
      return null;
    },
  });

  const makeRow = (href, durText, gliderTitle, enLetter, launchFull) => {
    const linkEl = { getAttribute: (k) => (k === 'href' ? href : null) };
    const cells = [
      makeCell({ text: '1', attrs: { title: 'FLID:4078292' } }),
      makeCell({ text: '10.08.23 12:38=UTC+03:00' }),
      makeCell({
        text: `RO ${launchFull.slice(0, 6)}...`,
        children: [
          { className: 'cic flag_ro', textContent: 'RO', attrs: { title: 'Romania' }, getAttribute(k) { return this.attrs[k]; } },
          { className: 'lau', textContent: `${launchFull.slice(0, 6)}...`, attrs: { title: launchFull }, getAttribute(k) { return this.attrs[k]; } },
        ],
      }),
      makeCell({ text: 'FT' }),
      makeCell({ text: '6.92 km', className: 'km' }),
      makeCell({ text: '11.08 p.', className: 'pts' }),
      makeCell({ text: durText, className: 'dur' }),
      makeCell({
        text: enLetter,
        className: 'cat-B',
        children: [{ className: 'sponsor advance', attrs: { title: gliderTitle }, getAttribute(k) { return this.attrs[k]; } }],
      }),
      makeCell({ text: 'detail' }),
    ];
    return {
      innerHTML: '<div class="disc-ft" title="FAI triangle"></div>',
      querySelector: (sel) => (sel.includes('flights/detail:') ? linkEl : null),
      querySelectorAll: (sel) => (sel === 'td' ? cells : []),
    };
  };

  const rows = [
    makeRow('/2023/world/en/flights/detail:d542east/27.08.2023/18:10', ' 0 : 49 h', 'UP Dena', 'A', 'Tiger Mountain Launch'),
    makeRow('/2024/world/en/flights/detail:d542east/13.09.2024/12:00', ' 6 : 42 h', 'ADVANCE Omega XAlps 3', 'D', 'Spinoasa mosor'),
  ];
  const thTexts = ['№', 'start time', 'launch', 'route', 'length', 'points', 'airtime', 'glider', 'info'];
  const table = {
    querySelector: (sel) => (sel === 'tbody tr' ? rows[0] : null),
    querySelectorAll: (sel) => (sel === 'thead th' ? thTexts.map((t) => ({ textContent: t })) : rows),
  };

  let openedUrl = null;
  const runner = new Function('document', 'location', 'window', 'alert', src);
  runner(
    {
      querySelector: (sel) => (sel.includes('XClist') ? table : sel === '#login strong' ? { textContent: 'd542east' } : null),
      querySelectorAll: () => [],
      getElementById: () => null,
    },
    { hostname: 'www.xcontest.org', pathname: '/2024/world/en/my-flights/' },
    { open: (url) => { openedUrl = url; return {}; } },
    (msg) => { throw new Error(`Unexpected alert: ${msg}`); }
  );

  const decoded = decodeBookmarkletHash(openedUrl.slice(target.length));
  assert.equal(decoded.flights.length, 2);
  // 0 : 49 h MUST be 49 minutes (2940 sec), NOT 49 hours (176400 sec)
  assert.equal(decoded.flights[0].durationSec, 49 * 60);
  assert.equal(decoded.flights[0].gliderName, 'UP Dena');
  assert.equal(decoded.flights[0].faiClass, 'EN-A');
  assert.equal(decoded.flights[0].takeoff, 'Tiger Mountain Launch');
  assert.equal(decoded.flights[0].country, 'RO');

  // 6 : 42 h MUST be 6h 42m (24120 sec)
  assert.equal(decoded.flights[1].durationSec, 6 * 3600 + 42 * 60);
  assert.equal(decoded.flights[1].faiClass, 'EN-D');
});

test('generated bookmarklet uses official XContest Export JSON link first for exact airtime to the second', async () => {
  const target = 'https://wings.example.com/';
  const src = buildBookmarkletSource(target);

  const mockPayload = {
    items: [
      {
        id: 4140653,
        league: {
          flight: { link: 'https://www.xcontest.org/2023/world/en/flights/detail:d542east/27.08.2023/19:31' },
          route: { type: 'FAI_TRIANGLE', distance: 6.299, duration: 'PT01H34M50S', points: 10.08 },
        },
        takeoff: { name: 'Raptor Ridge', countryIso: 'US' },
        glider: { nameCompact: 'UP Dena', classFAI: 3, subclass: 'A' },
        pointStart: { time: '2023-08-27T19:31:13Z' },
        pointEnd: { time: '2023-08-27T21:33:28Z' },
        stats: { duration: 'PT02H02M15S' },
      },
    ],
  };

  let createdLinkHref = null;
  const mockActionContainer = {
    innerHTML: '',
    appendChild(el) {
      if (el.href) createdLinkHref = el.href;
    },
  };
  const mockMsgEl = { textContent: '' };
  const mockBox = {
    id: '',
    style: { cssText: '' },
    innerHTML: '',
    remove() {},
    querySelector(sel) {
      if (sel === '#pht-msg') return mockMsgEl;
      if (sel === '#pht-actions') return mockActionContainer;
      if (sel === '#pht-close') return {};
      return null;
    },
  };
  const jsonAnchor = {
    href: 'https://www.xcontest.org/2023/world/en/my-flights/?export=json',
    textContent: 'JSON',
    getAttribute: (k) => (k === 'href' ? '?export=json' : null),
  };

  const mockDocument = {
    body: { appendChild() {} },
    getElementById: () => null,
    createElement: (tag) => (tag === 'a' ? { href: '', style: {} } : mockBox),
    querySelector: (sel) => (sel === '#login strong' ? { textContent: 'd542east' } : null),
    querySelectorAll: (sel) => (sel.includes('a[href]') ? [jsonAnchor] : []),
  };

  const mockFetch = async () => ({
    ok: true,
    status: 200,
    json: async () => mockPayload,
  });

  const runner = new Function('document', 'location', 'window', 'alert', 'fetch', src);
  runner(
    mockDocument,
    { hostname: 'www.xcontest.org', pathname: '/2023/world/en/my-flights/' },
    { open: () => null },
    (msg) => { throw new Error(`Unexpected alert: ${msg}`); },
    mockFetch
  );

  // Flush microtasks for async fetch promise chain
  await new Promise((r) => setTimeout(r, 20));

  assert.ok(createdLinkHref && createdLinkHref.startsWith(`${target}${HASH_PREFIX}`));
  const decoded = decodeBookmarkletHash(createdLinkHref.slice(target.length));
  assert.equal(decoded.flights.length, 1);
  assert.equal(decoded.flights[0].gliderName, 'UP Dena');
  assert.equal(decoded.flights[0].faiClass, 'EN-A');
  assert.equal(decoded.flights[0].durationSec, 2 * 3600 + 2 * 60 + 15);
  assert.equal(decoded.flights[0].takeoff, 'Raptor Ridge');
});
