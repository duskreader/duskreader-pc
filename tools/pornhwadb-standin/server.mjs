// A stand-in for the PornhwaDB API, with a small made-up catalogue, for developing and testing Duskreader
// without the real website. Plain Node (v18 or newer), no dependencies. It answers in the shapes PornhwaDB's API
// reference (v1.4.0) documents for the few endpoints Duskreader uses.
//
// Copyright (C) Contributors to the Duskreader project
//
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Usage: node server.mjs   (see README.md for the options)

import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { installPcFeatures, pcFeatureApiRoute, pcFeatureKeyOk, pcFeatureStandinRoute } from './pc-features-routes.mjs'; // Duskreader pc-features

const PORT = Number(process.env.PORT ?? 4580);
const HOST = process.env.HOST ?? '127.0.0.1';
const API_KEY = 'standin-test-key';
const MODES = ['normal', 'offline', 'ratelimit'];
// The ad and the other website on the gallery page are made up. Browsers resolve every name below localhost to this PC.
const AD_HOST = 'ads.localhost';
const OTHER_HOST = 'elsewhere.localhost';
/** The ids of the series with a gallery. */
const GALLERIES = new Set([101]);
/** The hosts and paths asked for apart from the API, so that a test can see what a browser loaded. */
const pageRequests = [];
let mode = MODES.includes(process.env.STANDIN_MODE) ? process.env.STANDIN_MODE : 'normal';
const RETRY_AFTER = Math.max(1, Number(process.env.STANDIN_RETRY_AFTER ?? 10));
// The real API gives pages of at most 100; a smaller value makes the app read several pages of scenes.
const MAX_PAGE_SIZE = Math.min(100, Math.max(1, Number(process.env.STANDIN_MAX_PAGE_SIZE ?? 100)));
// The details include at most this many scenes, like the real API, which points to the chapters endpoint for the rest.
const DETAIL_SCENE_LIMIT = 6;
const RATE_LIMIT = 100;

// --- Made-up catalogue ---------------------------------------------------------------------------------------------

const character = (id, name, role, description, hasImage = true) => ({ id, name, role, description, hasImage });
const scene = (id, chapterStart, chapterEnd, description, tags, characterIds) => ({
  id,
  chapterStart,
  chapterEnd,
  description,
  tags,
  characterIds,
});

const SERIES = [
  {
    id: 101,
    slug: 'moonlit-workshop',
    title: 'Moonlit Workshop',
    alternativeTitles: ['The Workshop at Moonrise'],
    authors: ['Lena Brook'],
    artists: ['Owen Hart'],
    characters: [
      character(1001, 'Mira Vale', 'Main', 'A carpenter who restores old clocks in the workshop.'),
      character(
        1002,
        'Tobin Ash',
        'Main',
        'A travelling bookbinder who arrives in town during the first storm of the year. He rents the room above ' +
          'the workshop, keeps a notebook of every town he has passed through, and slowly becomes part of the ' +
          'small community around the square. He is patient, curious and a little forgetful, and he is always ' +
          'losing his umbrella. Over the seasons he learns the names of every clock in the workshop and the ' +
          'stories of the people who brought them in for repair.',
      ),
      character(1003, 'Elda Finch', 'Supporting', 'The baker next door, who knows everyone in town.', false),
      character(1004, 'Rowan Pike', 'Supporting', 'A young apprentice who wants to build a clock tower.'),
      character(1005, 'Sable Quinn', null, null),
    ],
    // Deliberately not in chapter order: the server sorts them. There are more than the details include, so the
    // rest come from the chapters endpoint. Chapter numbers are whole numbers in the API reference; 7.5 checks that
    // decimals are still read.
    scenes: [
      scene(2003, 7.5, null, 'A short interlude by the window', ['rain'], [1004]),
      scene(2001, 1, null, 'A quiet talk in the library', ['drama', 'rain'], [1001, 1002]),
      scene(2002, 3, 5, 'The storm over the workshop', ['storm', 'drama'], [1001, 1002, 1003]),
      scene(2004, 8, null, 'Letters found in a drawer', ['mystery'], [1001, 1005]),
      scene(2005, 10, null, 'The clock tower festival', ['festival', 'comedy'], [1002, 1003, 1004]),
      scene(2006, 12, null, 'An early morning walk', ['slice of life'], [1001]),
      scene(2007, 14, null, 'Repairing the town hall clock', ['work'], [1001, 1004]),
      scene(2008, 15, 16, 'A picnic by the river', ['picnic', 'comedy'], [1002, 1003]),
      scene(2009, 18, null, 'The lost umbrella is found', ['comedy'], [1002]),
      scene(2010, 20, null, 'Lanterns for the winter market', ['festival'], [1001, 1002, 1003, 1004]),
    ],
  },
  {
    id: 102,
    slug: 'harbor-lights',
    title: 'Harbor Lights',
    alternativeTitles: ['Lights on the Harbor'],
    authors: ['Cora Wells'],
    artists: ['Cora Wells'],
    characters: [
      character(1101, 'Ned Harlow', 'Main', 'A lighthouse keeper who paints the ships that pass.'),
      character(1102, 'Iris Dune', 'Main', 'A sailor who returns home after ten years at sea.'),
    ],
    scenes: [
      scene(2101, 2, null, 'Meeting at the pier', ['reunion'], [1101, 1102]),
      scene(2102, 5, 6, 'The lamp goes out', ['storm', 'drama'], [1101]),
    ],
  },
  {
    id: 103,
    slug: 'quiet-garden',
    title: 'Quiet Garden',
    alternativeTitles: [],
    authors: ['Hana Moss'],
    artists: [],
    characters: [
      character(1201, 'Juniper Hale', 'Main', 'A gardener who grows flowers for the town market.'),
      character(1202, 'Milo Reed', 'Supporting', 'A neighbour who keeps bees.'),
    ],
    scenes: [],
  },
  {
    id: 104,
    slug: 'paper-cranes',
    title: 'Paper Cranes',
    alternativeTitles: [],
    authors: ['Iva Long'],
    artists: ['Iva Long'],
    characters: [],
    scenes: [
      scene(2301, 1, null, 'A thousand cranes for the school fair', ['school'], []),
      scene(2302, 4, null, 'The cranes fly away in the wind', ['wind', 'drama'], []),
    ],
  },
  {
    id: 105,
    slug: 'twin-rivers',
    title: 'Twin Rivers',
    alternativeTitles: [],
    authors: ['Ada Stone'],
    artists: [],
    characters: [character(1501, 'Perrin Lake', 'Main', 'A ferry pilot on the eastern river.')],
    scenes: [scene(2501, 1, null, 'Crossing at dawn', ['river'], [1501])],
  },
  {
    id: 106,
    slug: 'twin-rivers-1',
    title: 'Twin Rivers',
    alternativeTitles: [],
    authors: ['Ben Marsh'],
    artists: ['Tess Marsh'],
    characters: [character(1601, 'Willa Ford', 'Main', 'A fisher who maps the western river.')],
    scenes: [scene(2601, 2, null, 'The map is finished', ['river', 'adventure'], [1601])],
  },
  {
    id: 107,
    slug: 'lantern-street',
    title: 'Lantern Street',
    alternativeTitles: [],
    authors: ['Rio Vance'],
    artists: [],
    characters: [],
    scenes: [],
  },
];

/** A gallery page: a tall header with an ad, then plain colours in place of images. */
function galleryPage(series) {
  const adOrigin = `http://${AD_HOST}:${PORT}`;
  return `<!doctype html><title>${escapeXml(series.title)} gallery (stand-in)</title>
<body style="margin:0;font-family:sans-serif">
<main>
  <div style="height:2000px;background:#ccc">${escapeXml(series.title)} header <img src="${adOrigin}/ad.svg" alt="ad"></div>
  <a href="/pornhwa/${series.id}/${series.slug}/gallery" style="display:block;height:40px;background:#0000ff;color:#fff">Images</a>
  <a href="http://${OTHER_HOST}:${PORT}/other-website" style="display:block;height:200px;background:#00aa00">An ad to click</a>
  <div style="height:3000px;background:#aa0000"></div>
</main>
<script src="${adOrigin}/ad.js"></script>`;
}

// --- Helpers -------------------------------------------------------------------------------------------------------

const COLOURS = ['#5c6bc0', '#26a69a', '#ef6c00', '#8d6e63', '#7e57c2', '#42a5f5', '#66bb6a', '#ec407a'];

const initials = (text) =>
  text
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join('');

const escapeXml = (text) => text.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

function portraitSvg(name, id) {
  const colour = COLOURS[id % COLOURS.length];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400" viewBox="0 0 300 400">
<rect width="300" height="400" fill="#eceff1"/>
<circle cx="150" cy="180" r="120" fill="${colour}"/>
<text x="150" y="205" font-family="sans-serif" font-size="80" fill="#fff" text-anchor="middle">${escapeXml(initials(name))}</text>
<text x="150" y="360" font-family="sans-serif" font-size="24" fill="#37474f" text-anchor="middle">${escapeXml(name)}</text>
</svg>`;
}

function coverSvg(title, id) {
  const colour = COLOURS[id % COLOURS.length];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="420" viewBox="0 0 300 420">
<rect width="300" height="420" fill="${colour}"/>
<rect x="20" y="20" width="260" height="380" fill="none" stroke="#fff" stroke-width="4"/>
<text x="150" y="200" font-family="sans-serif" font-size="90" fill="#fff" text-anchor="middle">${escapeXml(initials(title))}</text>
<text x="150" y="300" font-family="sans-serif" font-size="22" fill="#fff" text-anchor="middle">${escapeXml(title)}</text>
</svg>`;
}

function send(res, status, body, headers = {}) {
  const isText = typeof body === 'string';
  res.writeHead(status, {
    'Content-Type': isText ? 'text/plain; charset=utf-8' : 'application/json',
    ...headers,
  });
  res.end(isText ? body : JSON.stringify(body));
}

// Rate limit counters per fixed one-minute window, like the real API's X-RateLimit-* headers.
let windowStart = 0;
let windowCount = 0;

function rateLimitHeaders() {
  const minute = Math.floor(Date.now() / 60000) * 60000;
  if (minute !== windowStart) {
    windowStart = minute;
    windowCount = 0;
  }
  windowCount += 1;
  return {
    'X-RateLimit-Limit': String(RATE_LIMIT),
    'X-RateLimit-Remaining': String(Math.max(0, RATE_LIMIT - windowCount)),
    'X-RateLimit-Reset': String((windowStart + 60000) / 1000),
  };
}

/** An API answer: JSON with the request's id in the body and in X-Request-ID. */
function sendApi(res, requestId, status, body, headers = {}) {
  send(res, status, { ...body, requestId }, { 'X-Request-ID': requestId, ...headers });
}

function sendError(res, requestId, status, code, error, extra = {}, headers = {}) {
  sendApi(res, requestId, status, { error, code, ...extra }, headers);
}

function pick(object, fields) {
  if (!fields) return object;
  const wanted = new Set(['id', ...fields.split(',').map((f) => f.trim())]);
  return Object.fromEntries(Object.entries(object).filter(([key]) => wanted.has(key)));
}

function characterJson(c, origin) {
  return {
    id: c.id,
    name: c.name,
    image: c.hasImage ? `${origin}/images/characters/${c.id}.svg` : null,
    role: c.role,
    tags: [],
    alternativeNames: [],
    description: c.description,
  };
}

function sceneJson(series, s, origin) {
  return {
    id: s.id,
    chapterStart: s.chapterStart,
    chapterEnd: s.chapterEnd,
    description: s.description,
    tags: s.tags,
    characters: s.characterIds
      .map((id) => series.characters.find((c) => c.id === id))
      .filter(Boolean)
      .map((c) => characterJson(c, origin)),
  };
}

function seriesJson(series, origin, fields, includes = new Set()) {
  const json = {
    id: series.id,
    slug: series.slug,
    title: series.title,
    alternativeTitles: series.alternativeTitles,
    coverImage: `${origin}/images/covers/${series.id}.svg`,
    authors: series.authors,
    artists: series.artists,
    chapterCount: series.scenes.length,
  };
  const picked = pick(json, fields);
  if (includes.has('characters')) picked.characters = series.characters.map((c) => characterJson(c, origin));
  if (includes.has('chapters')) {
    const included = series.scenes.slice(0, DETAIL_SCENE_LIMIT);
    picked.chapters = included.map((s) => sceneJson(series, s, origin));
    picked.chaptersPagination = {
      total: series.scenes.length,
      included: included.length,
      note: `Use /api/v1/pornhwa/${series.slug}/chapters for the rest`,
    };
  }
  return picked;
}

/** The pagination object of list answers. */
function pagination(path, page, limit, total) {
  const totalPages = Math.ceil(total / limit);
  const pageUrl = (p) => `${path}?page=${p}&limit=${limit}`;
  return {
    page,
    limit,
    total,
    totalPages,
    hasMore: page < totalPages,
    nextUrl: page < totalPages ? pageUrl(page + 1) : null,
    prevUrl: page > 1 ? pageUrl(page - 1) : null,
    firstUrl: pageUrl(1),
    lastUrl: pageUrl(Math.max(1, totalPages)),
    truncated: false,
  };
}

/** Reads page and limit, or returns null when they are outside what the API accepts. */
function pageParams(url, defaultLimit) {
  const page = Number(url.searchParams.get('page') ?? 1);
  const limit = Number(url.searchParams.get('limit') ?? defaultLimit);
  if (!Number.isInteger(page) || page < 1 || page > 1000) return null;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) return null;
  return { page, limit: Math.min(limit, MAX_PAGE_SIZE) };
}

/** The includes[] values, or the comma-separated includes alias. Null when one isn't supported. */
function includesOf(url) {
  const values = [
    ...url.searchParams.getAll('includes[]'),
    ...url.searchParams.getAll('includes').flatMap((v) => v.split(',')),
  ].map((v) => v.trim());
  if (values.some((v) => v !== 'characters' && v !== 'chapters')) return null;
  return new Set(values);
}

function matchesSearch(series, search) {
  const phrase = search.toLowerCase();
  return [series.title, ...series.alternativeTitles].some((title) => title.toLowerCase().includes(phrase));
}

// --- Server --------------------------------------------------------------------------------------------------------

const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://standin');
  const origin = `http://${req.headers.host ?? `${HOST}:${PORT}`}`;
  const path = url.pathname;
  const keyOk = pcFeatureKeyOk(req.headers['x-api-key'], API_KEY); // Duskreader pc-features: more made-up keys
  // The key itself is never printed
  console.log(`${new Date().toISOString()} ${req.method} ${path}${url.search} key=${keyOk ? 'ok' : 'missing-or-wrong'} mode=${mode}`);
  if (pcFeatureStandinRoute(path, res)) return; // Duskreader pc-features

  // Switch the mode while running: /__standin/mode/offline, /__standin/mode/ratelimit or /__standin/mode/normal
  const modeMatch = path.match(/^\/__standin\/mode\/(\w+)$/);
  if (modeMatch) {
    if (!MODES.includes(modeMatch[1])) return send(res, 400, { error: `mode must be one of ${MODES.join(', ')}` });
    mode = modeMatch[1];
    return send(res, 200, { mode });
  }

  if (path === '/__standin/page-requests') return send(res, 200, pageRequests);
  if (!path.startsWith('/api/')) pageRequests.push(`${(req.headers.host ?? '').split(':')[0]}${path}`);

  // A list of ad hosts in the format of EasyList
  if (path === '/easylist.txt') return send(res, 200, `! made up\n||${AD_HOST}^\n`);

  const image = path.match(/^\/images\/(characters|covers)\/(\d+)\.svg$/);
  if (image) {
    const id = Number(image[2]);
    let svg;
    if (image[1] === 'characters') {
      const found = SERIES.flatMap((s) => s.characters).find((c) => c.id === id && c.hasImage);
      if (found) svg = portraitSvg(found.name, id);
    } else {
      const found = SERIES.find((s) => s.id === id);
      if (found) svg = coverSvg(found.title, id);
    }
    if (!svg) return send(res, 404, 'Not found');
    return send(res, 200, svg, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'max-age=3600' });
  }

  const page = path.match(/^\/pornhwa\/(\d+)(\/[\w-]*)?(\/gallery)?$/);
  if (page) {
    const found = SERIES.find((s) => s.id === Number(page[1]));
    if (!found) return send(res, 404, 'Not found');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    if (path.endsWith('/gallery') && GALLERIES.has(found.id)) return res.end(galleryPage(found));
    return res.end(
      `<!doctype html><title>${escapeXml(found.title)} (stand-in)</title>` +
        `<h1>${escapeXml(found.title)}</h1><p>This is the PornhwaDB stand-in server, not the real website.</p>`,
    );
  }

  if (!path.startsWith('/api/v1/')) return send(res, 404, 'Not found');
  const requestId = randomUUID();
  if (mode === 'offline') {
    return sendError(res, requestId, 503, 'INTERNAL_ERROR', 'Service unavailable (stand-in offline mode)');
  }
  if (mode === 'ratelimit') {
    return sendError(
      res,
      requestId,
      429,
      'RATE_LIMITED',
      'Rate limit exceeded (stand-in)',
      { retryAfter: RETRY_AFTER },
      { 'Retry-After': String(RETRY_AFTER), 'X-RateLimit-Limit': String(RATE_LIMIT), 'X-RateLimit-Remaining': '0' },
    );
  }
  if (!req.headers['x-api-key']) {
    return sendError(res, requestId, 401, 'MISSING_API_KEY', 'API key required. Provide it via the X-API-Key header.');
  }
  if (!keyOk) return sendError(res, requestId, 401, 'INVALID_API_KEY', 'Invalid API key');
  const limits = rateLimitHeaders();
  const invalid = () => sendError(res, requestId, 400, 'VALIDATION_ERROR', 'Invalid request parameters', {}, limits);
  const notFound = () => sendError(res, requestId, 404, 'NOT_FOUND', 'Pornhwa not found', {}, limits);
  if (pcFeatureApiRoute(req, res, { url, path, origin, requestId, limits, invalid, notFound })) return; // Duskreader pc-features

  if (path === '/api/v1/pornhwa') {
    const params = pageParams(url, 20);
    const search = url.searchParams.get('search');
    if (!params || (search && search.length > 200)) return invalid();
    const fields = url.searchParams.get('fields');
    const onlyGalleries = url.searchParams.get('hasGallery') === 'true';
    const found = SERIES.filter(
      (s) => (!search || matchesSearch(s, search)) && (!onlyGalleries || GALLERIES.has(s.id)),
    );
    const start = (params.page - 1) * params.limit;
    return sendApi(
      res,
      requestId,
      200,
      {
        data: found.slice(start, start + params.limit).map((s) => seriesJson(s, origin, fields)),
        pagination: pagination(path, params.page, params.limit, found.length),
      },
      limits,
    );
  }

  // A series is found by its slug or its numeric id; an id answers with its canonical path in Content-Location.
  const seriesPath = path.match(/^\/api\/v1\/pornhwa\/([\w-]+)(\/chapters)?$/);
  if (seriesPath) {
    const found = SERIES.find((s) => s.slug === seriesPath[1] || String(s.id) === seriesPath[1]);
    if (!found) return notFound();
    const headers = { ...limits };
    if (found.slug !== seriesPath[1]) {
      headers['Content-Location'] = `/api/v1/pornhwa/${found.slug}${seriesPath[2] ?? ''}`;
    }

    if (seriesPath[2]) {
      const params = pageParams(url, 50);
      if (!params) return invalid();
      const start = (params.page - 1) * params.limit;
      return sendApi(
        res,
        requestId,
        200,
        {
          data: found.scenes.slice(start, start + params.limit).map((s) => sceneJson(found, s, origin)),
          pagination: pagination(`/api/v1/pornhwa/${found.slug}/chapters`, params.page, params.limit, found.scenes.length),
        },
        headers,
      );
    }

    const includes = includesOf(url);
    if (!includes) return invalid();
    const data = seriesJson(found, origin, url.searchParams.get('fields'), includes);
    return sendApi(res, requestId, 200, { data }, headers);
  }

  return sendError(res, requestId, 404, 'NOT_FOUND', 'Not found', {}, limits);
});

installPcFeatures({ SERIES, send, sendApi, sendError, pageParams, pagination }); // Duskreader pc-features

server.listen(PORT, HOST, () => {
  console.log(`PornhwaDB stand-in listening on http://${HOST}:${PORT} (mode: ${mode})`);
  console.log(`Use the API key "${API_KEY}". Made-up data only.`);
});
