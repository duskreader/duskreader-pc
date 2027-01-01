// Feature 12 of the Duskreader pc-features branch: the made-up user's reading progress on the PornhwaDB stand-in, for
// uploading the library and sending the chapters read. Loaded by pc-features-routes.mjs before feature 9's
// opinion-routes.mjs, whose library it shares: it answers the whole /me/tracking list (paged), /me/tracking?ids= and
// PUT /me/tracking/{id}, keeping the chapter, and limits changes like PornhwaDB (30 a minute). Ratings and
// favourites stay with opinion-routes.mjs. Made-up data only.
//
// Copyright (C) Contributors to the Duskreader project
//
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { KEYS, libraryItems } from './opinion-routes.mjs';

const CATALOGUE = 'catalogue:read';
const LIBRARY_READ = 'library:read';
const LIBRARY_WRITE = 'library:write';
const FULL_SCOPES = [CATALOGUE, LIBRARY_READ, LIBRARY_WRITE];
const STATUSES = ['reading', 'completed', 'dropped', 'plan_to_read', 'on_hold', 're_reading'];

const DEFAULT_WRITES = 30;
const DEFAULT_WINDOW_MS = 60_000;

let SERIES = [];

// Changes allowed per window; /__standin/tracking/write-limit/2?window=3 allows 2 every 3 seconds, for tests
let writeLimit = DEFAULT_WRITES;
let windowMs = DEFAULT_WINDOW_MS;
let writeTimes = [];
/** Series whose next change answers 500, to test a change that fails: /__standin/tracking/fail/101 */
const failing = new Set();

function resetLimits() {
  writeLimit = DEFAULT_WRITES;
  windowMs = DEFAULT_WINDOW_MS;
  writeTimes = [];
  failing.clear();
}

export function install(helpers) {
  SERIES = helpers.SERIES;
}

/**
 * /__standin/tracking/write-limit/{n}?window={seconds}, /__standin/tracking/fail/{id}, /__standin/tracking/reset, and
 * GET /__standin/tracking, which lists the made-up library so tests can check what was uploaded.
 */
export function standin(path, res, helpers) {
  if (path === '/__standin/tracking/reset') {
    resetLimits();
    helpers.send(res, 200, { writeLimit, windowSeconds: windowMs / 1000 });
    return true;
  }
  if (path === '/__standin/tracking') {
    helpers.send(res, 200, { items: Object.fromEntries(libraryItems()) });
    return true;
  }
  // The window comes in the path too (/write-limit/2/3), as standin() only gets the path
  const limit = path.match(/^\/__standin\/tracking\/write-limit\/(\d+)(?:\/(\d+))?$/);
  if (limit) {
    writeLimit = Math.max(1, Number(limit[1]));
    windowMs = Math.max(1, Number(limit[2] ?? 60)) * 1000;
    writeTimes = [];
    helpers.send(res, 200, { writeLimit, windowSeconds: windowMs / 1000 });
    return true;
  }
  const fail = path.match(/^\/__standin\/tracking\/fail\/(\d+)$/);
  if (fail) {
    failing.add(Number(fail[1]));
    helpers.send(res, 200, { failing: [...failing] });
    return true;
  }
  return false;
}

export function route(req, res, ctx, helpers) {
  const item = ctx.path.match(/^\/api\/v1\/me\/tracking\/(\d+)$/);
  if (ctx.path === '/api/v1/me/tracking' && req.method === 'GET') {
    sendList(req, res, ctx, helpers);
    return true;
  }
  if (item && req.method === 'PUT') {
    // The body is read first; the answer follows once it is in
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => change(req, res, ctx, helpers, Number(item[1]), Buffer.concat(chunks).toString('utf8')));
    return true;
  }
  return false;
}

const scopesOf = (req) => KEYS[req.headers['x-api-key']]?.scopes ?? FULL_SCOPES;

function missingScope(res, ctx, helpers, scope) {
  helpers.sendError(
    res,
    ctx.requestId,
    403,
    'INSUFFICIENT_SCOPE',
    `This API key needs the ${scope} permission`,
    { details: { requiredScope: scope } },
    ctx.limits,
  );
}

function itemJson(id) {
  const stored = libraryItems().get(id);
  return {
    pornhwa: { id, title: SERIES.find((s) => s.id === id)?.title ?? null },
    status: stored.status,
    currentChapter: stored.currentChapter ?? null,
    isPrivate: stored.isPrivate,
    startedAt: null,
  };
}

/** GET /api/v1/me/tracking?page=…&limit=… (the whole library, by series id) or ?ids=1,2. */
function sendList(req, res, ctx, helpers) {
  if (!scopesOf(req).includes(LIBRARY_READ)) return missingScope(res, ctx, helpers, LIBRARY_READ);
  const params = helpers.pageParams(ctx.url, 20);
  if (!params) return ctx.invalid();
  const idsParam = ctx.url.searchParams.get('ids');
  const ids = idsParam === null ? null : idsParam.split(',').map(Number);
  const all = [...libraryItems().keys()].filter((id) => ids === null || ids.includes(id)).sort((a, b) => a - b);
  const start = (params.page - 1) * params.limit;
  return helpers.sendApi(
    res,
    ctx.requestId,
    200,
    {
      data: all.slice(start, start + params.limit).map(itemJson),
      pagination: helpers.pagination('/api/v1/me/tracking', params.page, params.limit, all.length),
    },
    ctx.limits,
  );
}

/** PUT /api/v1/me/tracking/{id} with { status, currentChapter, isPrivate }. */
function change(req, res, ctx, helpers, id, body) {
  const { requestId, limits } = ctx;
  if (!scopesOf(req).includes(LIBRARY_WRITE)) return missingScope(res, ctx, helpers, LIBRARY_WRITE);
  if (!SERIES.some((s) => s.id === id)) {
    return helpers.sendError(res, requestId, 404, 'NOT_FOUND', 'Pornhwa not found', {}, limits);
  }

  const now = Date.now();
  writeTimes = writeTimes.filter((time) => now - time < windowMs);
  if (writeTimes.length >= writeLimit) {
    const retryAfter = Math.max(1, Math.ceil((writeTimes[0] + windowMs - now) / 1000));
    return helpers.sendError(
      res,
      requestId,
      429,
      'RATE_LIMITED',
      'Too many library changes (stand-in)',
      { retryAfter },
      { ...limits, 'Retry-After': String(retryAfter) },
    );
  }
  writeTimes.push(now);

  if (failing.delete(id)) {
    return helpers.sendError(res, requestId, 500, 'INTERNAL_ERROR', 'Something went wrong (stand-in)', {}, limits);
  }

  let json;
  try {
    json = JSON.parse(body || '{}');
  } catch {
    return ctx.invalid();
  }
  const chapter = json.currentChapter;
  const chapterOk = chapter === null || chapter === undefined || (Number.isInteger(chapter) && chapter >= 0);
  if (!STATUSES.includes(json.status) || typeof json.isPrivate !== 'boolean' || !chapterOk) return ctx.invalid();
  libraryItems().set(id, { status: json.status, isPrivate: json.isPrivate, currentChapter: chapter ?? null });
  console.log(`  library: ${id} is now ${json.status} at chapter ${chapter ?? '-'}${json.isPrivate ? ', private' : ''}`);
  return helpers.sendApi(res, requestId, 200, { data: itemJson(id) }, limits);
}
