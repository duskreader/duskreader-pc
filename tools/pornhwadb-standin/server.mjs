// A stand-in for the PornhwaDB API, with a small made-up catalogue, for developing and testing Duskreader
// without the real website. Plain Node (v18 or newer), no dependencies.
//
// Copyright (C) Contributors to the Duskreader project
//
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Usage: node server.mjs   (see README.md for the options)

import { createServer } from 'node:http';

const PORT = Number(process.env.PORT ?? 4580);
const HOST = process.env.HOST ?? '127.0.0.1';
const API_KEY = 'standin-test-key';
const MODES = ['normal', 'offline', 'ratelimit'];
let mode = MODES.includes(process.env.STANDIN_MODE) ? process.env.STANDIN_MODE : 'normal';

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
      character(1005, 'Sable Quinn', 'Minor', null),
    ],
    // Deliberately not in chapter order: the server sorts them.
    scenes: [
      scene(2003, 7.5, null, 'A short interlude by the window', ['rain'], [1004]),
      scene(2001, 1, null, 'A quiet talk in the library', ['drama', 'rain'], [1001, 1002]),
      scene(2002, 3, 5, 'The storm over the workshop', ['storm', 'drama'], [1001, 1002, 1003]),
      scene(2004, 8, null, 'Letters found in a drawer', ['mystery'], [1001, 1005]),
      scene(2005, 10, null, 'The clock tower festival', ['festival', 'comedy'], [1002, 1003, 1004]),
      scene(2006, 12, null, 'An early morning walk', ['slice of life'], [1001]),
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

function pick(object, fields) {
  if (!fields) return object;
  const wanted = new Set(['id', ...fields.split(',').map((f) => f.trim())]);
  return Object.fromEntries(Object.entries(object).filter(([key]) => wanted.has(key)));
}

function seriesJson(series, origin, fields, includes) {
  const json = {
    id: series.id,
    slug: series.slug,
    title: series.title,
    alternativeTitles: series.alternativeTitles,
    coverImage: `${origin}/images/covers/${series.id}.svg`,
    authors: series.authors,
    artists: series.artists,
  };
  const picked = pick(json, fields);
  const include = new Set((includes ?? '').split(',').map((i) => i.trim()));
  if (include.has('characters')) {
    picked.characters = series.characters.map((c) => ({
      id: c.id,
      name: c.name,
      image: c.hasImage ? `${origin}/images/characters/${c.id}.svg` : null,
      role: c.role,
      description: c.description,
    }));
  }
  if (include.has('chapters')) {
    picked.chapters = series.scenes.map((s) => ({
      id: s.id,
      chapterStart: s.chapterStart,
      chapterEnd: s.chapterEnd,
      description: s.description,
      tags: s.tags,
      characters: s.characterIds.map((id) => ({ id })),
    }));
  }
  return picked;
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
  const keyOk = req.headers['x-api-key'] === API_KEY;
  // The key itself is never printed
  console.log(`${new Date().toISOString()} ${req.method} ${path}${url.search} key=${keyOk ? 'ok' : 'missing-or-wrong'} mode=${mode}`);

  // Switch the mode while running: /__standin/mode/offline, /__standin/mode/ratelimit or /__standin/mode/normal
  const modeMatch = path.match(/^\/__standin\/mode\/(\w+)$/);
  if (modeMatch) {
    if (!MODES.includes(modeMatch[1])) return send(res, 400, { error: `mode must be one of ${MODES.join(', ')}` });
    mode = modeMatch[1];
    return send(res, 200, { mode });
  }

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

  const page = path.match(/^\/pornhwa\/(\d+)(\/[\w-]*)?$/);
  if (page) {
    const found = SERIES.find((s) => s.id === Number(page[1]));
    if (!found) return send(res, 404, 'Not found');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(
      `<!doctype html><title>${escapeXml(found.title)} (stand-in)</title>` +
        `<h1>${escapeXml(found.title)}</h1><p>This is the PornhwaDB stand-in server, not the real website.</p>`,
    );
  }

  if (!path.startsWith('/api/v1/')) return send(res, 404, { error: 'Not found' });
  if (mode === 'offline') return send(res, 503, { error: 'Service unavailable (stand-in offline mode)' });
  if (mode === 'ratelimit') return send(res, 429, { error: 'Too many requests (stand-in)' }, { 'Retry-After': '30' });
  if (!keyOk) return send(res, 401, { error: 'Invalid or missing API key' });

  if (path === '/api/v1/me/tracking') return send(res, 200, { data: [] });

  if (path === '/api/v1/pornhwa') {
    const search = url.searchParams.get('search');
    const limit = Number(url.searchParams.get('limit') ?? 20);
    const fields = url.searchParams.get('fields');
    const found = SERIES.filter((s) => !search || matchesSearch(s, search)).slice(0, limit);
    return send(res, 200, { data: found.map((s) => seriesJson(s, origin, fields, null)) });
  }

  const detail = path.match(/^\/api\/v1\/pornhwa\/(\d+)$/);
  if (detail) {
    const found = SERIES.find((s) => s.id === Number(detail[1]));
    if (!found) return send(res, 404, { error: 'Not found' });
    const data = seriesJson(found, origin, url.searchParams.get('fields'), url.searchParams.get('includes'));
    return send(res, 200, { data });
  }

  return send(res, 404, { error: 'Not found' });
});

server.listen(PORT, HOST, () => {
  console.log(`PornhwaDB stand-in listening on http://${HOST}:${PORT} (mode: ${mode})`);
  console.log(`Use the API key "${API_KEY}". Made-up data only.`);
});
