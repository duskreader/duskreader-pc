// Feature 9 of the Duskreader pc-features branch: reviews and the made-up user's library (reading status, rating,
// favourite) on the PornhwaDB stand-in. Made-up data only. Loaded by pc-features-routes.mjs.
//
// Copyright (C) Contributors to the Duskreader project
//
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

const CATALOGUE = 'catalogue:read';
const LIBRARY_READ = 'library:read';
const LIBRARY_WRITE = 'library:write';

/** The stand-in's own key (standin-test-key) has every permission. */
const FULL_ACCOUNT = { scopes: [CATALOGUE, LIBRARY_READ, LIBRARY_WRITE], canRate: true };

/** Keys made with fewer permissions, and one of an account too new to rate. Every key here is made up. */
export const KEYS = {
  'standin-catalogue-key': { scopes: [CATALOGUE], canRate: true },
  'standin-read-only-key': { scopes: [CATALOGUE, LIBRARY_READ], canRate: true },
  'standin-new-account-key': { scopes: [CATALOGUE, LIBRARY_READ, LIBRARY_WRITE], canRate: false },
};

let SERIES = [];

export function install(helpers) {
  SERIES = helpers.SERIES;
}

const REVIEW_TEXTS = [
  'The clock repairs are drawn with so much care.',
  'Slow at first, but the storm chapters are worth it.',
  'I keep rereading the festival part.',
  'Lovely town, lovely people, a little too short.',
  'The umbrella running joke never gets old.',
];

/** Made-up reviews, the newest first: 25 for Moonlit Workshop, so the app has to ask for a second page, 2 for Harbor Lights. */
function reviewsOf(series) {
  const count = series.id === 101 ? 25 : series.id === 102 ? 2 : 0;
  return Array.from({ length: count }, (_, i) => {
    const n = count - i;
    const date = new Date(Date.UTC(2026, 0, 1 + n, 9, 30)).toISOString();
    return {
      id: series.id * 100 + n,
      reviewText: `${REVIEW_TEXTS[n % REVIEW_TEXTS.length]} (made-up review ${n})`,
      isEdited: false,
      userDisplayName: n % 6 === 0 ? null : `Reader ${n}`,
      userRating: n % 4 === 0 ? null : ((n % 10) + 1) / 2,
      createdAt: date,
      updatedAt: date,
    };
  });
}

/** The made-up user's library on the stand-in. Harbor Lights is in it at first, rated 4 and a favourite. */
let library;
let moderateRatings = false;

function resetLibrary() {
  library = {
    items: new Map([[102, { status: 'reading', isPrivate: false }]]),
    ratings: new Map([[102, 4]]),
    pendingRatings: new Map(),
    favorites: new Set([102]),
  };
  moderateRatings = false;
}
resetLibrary();

/** Feature 12 (tracking-routes.mjs) shares the library's reading statuses; a reset replaces the map, so it's asked for each time. */
export const libraryItems = () => library.items;

const LIBRARY_STATUSES = ['reading', 'completed', 'dropped', 'plan_to_read', 'on_hold', 're_reading'];

/**
 * /__standin/reset puts the made-up library back as it was at the start; /__standin/moderation/on makes new ratings
 * wait for a moderator, /__standin/moderation/off accepts them at once.
 */
export function standin(path, res, helpers) {
  if (path === '/__standin/reset') {
    resetLibrary();
    helpers.send(res, 200, { reset: true });
    return true;
  }
  const moderationMatch = path.match(/^\/__standin\/moderation\/(on|off)$/);
  if (moderationMatch) {
    moderateRatings = moderationMatch[1] === 'on';
    helpers.send(res, 200, { moderateRatings });
    return true;
  }
  return false;
}

export function route(req, res, ctx, helpers) {
  const reviews = ctx.path.match(/^\/api\/v1\/pornhwa\/([\w-]+)\/reviews$/);
  if (reviews) {
    sendReviews(res, ctx, helpers, reviews[1]);
    return true;
  }
  if (ctx.path === '/api/v1/me/tracking' || ctx.path.startsWith('/api/v1/me/tracking/')) {
    // The body is read first; the answer follows once it is in
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => handleLibrary(req, res, ctx, helpers, Buffer.concat(chunks).toString('utf8')));
    return true;
  }
  return false;
}

/** GET /api/v1/pornhwa/{id or slug}/reviews?page=…&limit=…: needs only the catalogue permission. */
function sendReviews(res, ctx, helpers, idOrSlug) {
  const found = SERIES.find((s) => s.slug === idOrSlug || String(s.id) === idOrSlug);
  if (!found) return ctx.notFound();
  const headers = { ...ctx.limits };
  if (found.slug !== idOrSlug) headers['Content-Location'] = `/api/v1/pornhwa/${found.slug}/reviews`;
  const params = helpers.pageParams(ctx.url, 20);
  if (!params) return ctx.invalid();
  const all = reviewsOf(found);
  const start = (params.page - 1) * params.limit;
  return helpers.sendApi(
    res,
    ctx.requestId,
    200,
    {
      data: all.slice(start, start + params.limit),
      pagination: helpers.pagination(`/api/v1/pornhwa/${found.slug}/reviews`, params.page, params.limit, all.length),
    },
    headers,
  );
}

/** GET /me/tracking?ids=, PUT /me/tracking/{id}, GET/PATCH/DELETE …/rating, GET/PUT/DELETE …/favorite. */
function handleLibrary(req, res, ctx, helpers, body) {
  const { requestId, limits, url, invalid } = ctx;
  const account = KEYS[req.headers['x-api-key']] ?? FULL_ACCOUNT;
  const isWrite = req.method !== 'GET';
  const scope = isWrite ? LIBRARY_WRITE : LIBRARY_READ;
  if (!account.scopes.includes(scope)) {
    return helpers.sendError(
      res,
      requestId,
      403,
      'INSUFFICIENT_SCOPE',
      `This API key needs the ${scope} permission`,
      { details: { requiredScope: scope } },
      limits,
    );
  }
  const ok = (data, status = 200) => helpers.sendApi(res, requestId, status, { data }, limits);
  const noContent = () => {
    res.writeHead(204, { 'X-Request-ID': requestId, ...limits });
    res.end();
  };
  const error = (status, code, message) => helpers.sendError(res, requestId, status, code, message, {}, limits);
  const notAllowedMethod = () => error(405, 'METHOD_NOT_ALLOWED', 'Method not allowed');
  let json = {};
  if (body) {
    try {
      json = JSON.parse(body);
    } catch {
      return invalid();
    }
  }
  const itemJson = (id) => ({
    pornhwa: { id, title: SERIES.find((s) => s.id === id)?.title },
    currentChapter: null,
    ...library.items.get(id),
  });

  if (url.pathname === '/api/v1/me/tracking') {
    if (isWrite) return notAllowedMethod();
    const ids = (url.searchParams.get('ids') ?? '')
      .split(',')
      .map(Number)
      .filter((id) => library.items.has(id));
    return helpers.sendApi(
      res,
      requestId,
      200,
      { data: ids.map(itemJson), pagination: helpers.pagination('/api/v1/me/tracking', 1, 100, ids.length) },
      limits,
    );
  }

  const item = url.pathname.match(/^\/api\/v1\/me\/tracking\/(\d+)(\/rating|\/favorite)?$/);
  if (!item) return error(404, 'NOT_FOUND', 'Not found');
  const id = Number(item[1]);
  if (!SERIES.some((s) => s.id === id)) return error(404, 'NOT_FOUND', 'Pornhwa not found');

  if (!item[2]) {
    if (req.method !== 'PUT') return notAllowedMethod();
    if (!LIBRARY_STATUSES.includes(json.status) || typeof json.isPrivate !== 'boolean') return invalid();
    library.items.set(id, { status: json.status, isPrivate: json.isPrivate });
    return ok(itemJson(id));
  }

  if (item[2] === '/rating') {
    if (req.method === 'GET') {
      return ok({ rating: library.ratings.get(id) ?? null, pendingRating: library.pendingRatings.get(id) ?? null });
    }
    if (req.method === 'DELETE') {
      library.ratings.delete(id);
      library.pendingRatings.delete(id);
      return noContent();
    }
    if (req.method !== 'PATCH') return notAllowedMethod();
    if (!account.canRate) return error(403, 'FORBIDDEN', 'New accounts can rate after a day (stand-in)');
    if (!library.items.has(id)) return error(404, 'NOT_FOUND', 'Not in your library');
    const value = json.rating;
    if (typeof value !== 'number' || value < 0.5 || value > 5 || (value * 2) % 1 !== 0) return invalid();
    if (moderateRatings) library.pendingRatings.set(id, value);
    else library.ratings.set(id, value);
    return ok({ rating: value, moderationStatus: moderateRatings ? 'pending' : 'accepted' });
  }

  // …/favorite
  if (req.method === 'GET') return ok({ favorited: library.favorites.has(id) });
  if (req.method === 'PUT') {
    library.favorites.add(id);
    return ok({ favorited: true });
  }
  if (req.method === 'DELETE') {
    // the real API rejects a body here
    if (body) return invalid();
    library.favorites.delete(id);
    return noContent();
  }
  return notAllowedMethod();
}
