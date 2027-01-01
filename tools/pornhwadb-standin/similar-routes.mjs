// Feature 8 of the Duskreader pc-features branch: similar series on the PornhwaDB stand-in. Made-up data only.
// Loaded by pc-features-routes.mjs.
//
// Copyright (C) Contributors to the Duskreader project
//
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

let SERIES = [];

/** Not in the browser test's library, so it is a similar series that opens a search. */
const CLOCKTOWER_LANES = {
  id: 108,
  slug: 'clocktower-lanes',
  title: 'Clocktower Lanes',
  alternativeTitles: [],
  authors: ['Nia Cole'],
  artists: ['Owen Hart'],
  characters: [],
  scenes: [
    { id: 2801, chapterStart: 1, chapterEnd: null, description: 'Stalls go up for the fair', tags: ['festival', 'work'], characterIds: [] },
    { id: 2802, chapterStart: 2, chapterEnd: null, description: 'A race through the lanes', tags: ['comedy'], characterIds: [] },
  ],
};

export function install(helpers) {
  SERIES = helpers.SERIES;
  if (!SERIES.some((s) => s.id === CLOCKTOWER_LANES.id)) SERIES.push(CLOCKTOWER_LANES);
}

/** The tags of all of a series' scenes. */
const tagsOf = (series) => new Set(series.scenes.flatMap((s) => s.tags));

/**
 * Similar series, worked out from the made-up catalogue: shared tags, a shared author or artist. The series itself is
 * listed first, as PornhwaDB can do, so the app must leave it out.
 */
function similarTo(series, limit) {
  const tags = tagsOf(series);
  const others = SERIES.filter((other) => other.id !== series.id)
    .map((other) => {
      const sharedTags = [...tagsOf(other)].filter((tag) => tags.has(tag)).length;
      const hasSharedAuthor = other.authors.some((a) => series.authors.includes(a));
      const hasSharedArtist = other.artists.some((a) => series.artists.includes(a));
      const matchScore = sharedTags + (hasSharedAuthor ? 3 : 0) + (hasSharedArtist ? 2 : 0);
      return { other, sharedTags, hasSharedAuthor, hasSharedArtist, matchScore };
    })
    .filter((item) => item.matchScore > 0)
    .sort((a, b) => b.matchScore - a.matchScore || a.other.id - b.other.id);
  const self = {
    other: series,
    sharedTags: tags.size,
    hasSharedAuthor: true,
    hasSharedArtist: series.artists.length > 0,
    matchScore: 99,
  };
  return [self, ...others].slice(0, limit).map(({ other, matchScore: _score, ...shared }) => ({
    id: other.id,
    title: other.title,
    coverImage: `/images/covers/${other.id}.svg`,
    authors: other.authors,
    artists: other.artists,
    ...shared,
  }));
}

/** GET /api/v1/pornhwa/{id or slug}/similar?limit=… */
export function route(req, res, ctx, helpers) {
  const match = ctx.path.match(/^\/api\/v1\/pornhwa\/([\w-]+)\/similar$/);
  if (!match) return false;
  const found = SERIES.find((s) => s.slug === match[1] || String(s.id) === match[1]);
  if (!found) {
    ctx.notFound();
    return true;
  }
  const headers = { ...ctx.limits };
  if (found.slug !== match[1]) headers['Content-Location'] = `/api/v1/pornhwa/${found.slug}/similar`;
  const limit = Number(ctx.url.searchParams.get('limit') ?? 10);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    ctx.invalid();
    return true;
  }
  helpers.sendApi(res, ctx.requestId, 200, { data: similarTo(found, limit) }, headers);
  return true;
}
