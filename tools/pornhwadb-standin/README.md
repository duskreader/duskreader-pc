# PornhwaDB stand-in server

A small stand-in for the PornhwaDB API with a made-up catalogue, so Duskreader for PC can be developed and tested
without the real website and without a real API key. All names, descriptions and pictures are invented and harmless;
the pictures are generated coloured shapes with initials.

It needs only [Node.js](https://nodejs.org/) 18 or newer and has no dependencies.

## Run it

```sh
node tools/pornhwadb-standin/server.mjs
```

Then start the server with the stand-in as its PornhwaDB address:

```sh
java -Dduskreader.pornhwadb.baseUrl=http://localhost:4580 -jar Suwayomi-Server.jar
```

(or set the environment variable `DUSKREADER_PORNHWADB_BASE_URL=http://localhost:4580`), and save the API key
**`standin-test-key`** in Settings → PornhwaDB. It has every permission. Three more made-up keys test ratings and
favourites (feature 9):

| Key | Permissions |
| --- | --- |
| `standin-test-key` | Catalogue: read, Library: read, Library: write |
| `standin-catalogue-key` | Catalogue: read only, so ratings and favourites answer 403 `INSUFFICIENT_SCOPE` |
| `standin-read-only-key` | Catalogue: read and Library: read, so changes answer 403 `INSUFFICIENT_SCOPE` |
| `standin-new-account-key` | All three, but rating answers 403 `FORBIDDEN`, like an account that is less than a day old |

Any other key is rejected with 401.

## Options

| Environment variable | Default | What it does |
| --- | --- | --- |
| `PORT` | `4580` | Port to listen on |
| `HOST` | `127.0.0.1` | Address to listen on |
| `STANDIN_MODE` | `normal` | `offline` answers every API request with 503, `ratelimit` with 429 and `Retry-After`, `rejected` with 401 (as if the saved key was deleted on the website) |
| `STANDIN_RETRY_AFTER` | `10` | Seconds given in `Retry-After` in `ratelimit` mode. Duskreader sends no requests to PornhwaDB for that long, also after switching back to `normal` |
| `STANDIN_MAX_PAGE_SIZE` | `100` | The largest page the stand-in gives. Set it to `3`, for example, to make Duskreader read the scenes of Moonlit Workshop in several pages |

The mode can also be changed while it runs by opening `http://localhost:4580/__standin/mode/offline`,
`/__standin/mode/ratelimit`, `/__standin/mode/rejected` or `/__standin/mode/normal`.

The made-up user's library (ratings, favourites, reading statuses) is kept in memory while the stand-in runs.
`/__standin/reset` puts it back as it was at the start, and `/__standin/moderation/on` makes new ratings wait for a
moderator (`/__standin/moderation/off` accepts them at once again).

The routes, keys and switches of the pc-features branch are in `pc-features-routes.mjs` (the `rejected` mode, and the
list of feature modules), `similar-routes.mjs` (feature 8) and `opinion-routes.mjs` (feature 9); `server.mjs` calls
them from a few lines marked `Duskreader pc-features`.

The stand-in prints one line per request, without the API key.

## Catalogue

| Id | Title | What it's for |
| --- | --- | --- |
| 101 | Moonlit Workshop | 5 characters (one without a picture, one with a long description, one without a role or description) and 10 scenes across chapters 1 to 20, including ones spanning chapters 3 to 5 and 15 to 16 and one at chapter 7.5. The details include only 6 of the scenes, so the rest must be read from the chapters endpoint |
| 102 | Harbor Lights (also "Lights on the Harbor") | 2 characters, 2 scenes. A library entry called "Harbor Lights (Uncensored)" matches it |
| 103 | Quiet Garden | Characters but no scenes |
| 104 | Paper Cranes | Scenes but no characters |
| 105, 106 | Twin Rivers | Two series with the same title by different creators, so matching by title gives no match and "Find series" lists both |
| 107 | Lantern Street | No characters and no scenes |
| 108 | Clocktower Lanes | Not in the browser test's library: a similar series of Moonlit Workshop (same artist, shared tags) that opens a search |

**Similar series** are worked out from shared scene tags, authors and artists, and list the series itself first (the
app must leave it out). Moonlit Workshop's are Clocktower Lanes, Harbor Lights and Paper Cranes.

**Reviews**: 25 made-up reviews of Moonlit Workshop (so a second page is needed), 2 of Harbor Lights, none of the
others. Some are anonymous and some have no rating.

**The made-up user's library** starts with Harbor Lights in it (reading, rated 4, a favourite). Moonlit Workshop isn't
in it, so it has to be added before it can be rated.

Nothing matches "Unknown Title".

## What it serves

- `GET /api/v1/pornhwa?search=…&fields=…&page=…&limit=…`: series whose title or alternative title contains the search
  phrase (case is ignored), with a `pagination` object
- `GET /api/v1/pornhwa/{id or slug}?includes[]=characters&includes[]=chapters` (or the alias
  `includes=characters,chapters`), with `chaptersPagination` when scenes are included, and `?fields=alternativeTitles`
- `GET /api/v1/pornhwa/{id or slug}/chapters?page=…&limit=…`: the scenes, page by page
- `GET /images/characters/{id}.svg` and `/images/covers/{id}.svg`: generated pictures
- `GET /pornhwa/{id}/{slug}`: a plain placeholder page for the "open on PornhwaDB" link
- `GET /api/v1/pornhwa/{id or slug}/similar?limit=…`: similar series (feature 8)
- `GET /api/v1/pornhwa/{id or slug}/reviews?page=…&limit=…&sort=date&order=desc`: reviews, the newest first (feature 9)
- `GET /api/v1/me/tracking?ids=…` and `PUT /api/v1/me/tracking/{id}` (`{status, currentChapter, isPrivate}`): the
  made-up user's library, needing `library:read` and `library:write` (feature 9)
- `GET`, `PATCH` (`{rating}`) and `DELETE /api/v1/me/tracking/{id}/rating`; `GET`, `PUT` (`{}`) and
  `DELETE /api/v1/me/tracking/{id}/favorite` (feature 9). A rating is only taken for a series in the library

The answers follow the shapes in PornhwaDB's API reference (v1.4.0) for these endpoints: `{"data": …, "requestId": …}`
with an `X-Request-ID` header, errors as `{"error", "code", "requestId"}` (`MISSING_API_KEY`, `INVALID_API_KEY`,
`VALIDATION_ERROR`, `NOT_FOUND`, `RATE_LIMITED`, `INTERNAL_ERROR`, and for feature 9 `INSUFFICIENT_SCOPE` with
`details.requiredScope`, `FORBIDDEN` and `METHOD_NOT_ALLOWED`), `X-RateLimit-*` headers on accepted requests, and
`Content-Location` when a series is asked for by its numeric id. Every API request needs the `X-API-Key` header. Only
the fields Duskreader reads are filled in.

## Uploading the library (feature 12)

`tracking-routes.mjs` answers before feature 9's routes and shares their made-up library:

- `GET /api/v1/me/tracking?page=…&limit=…`: the whole library, by series id, with `status`, `currentChapter` and
  `isPrivate`; `?ids=…` still gives only those series
- `PUT /api/v1/me/tracking/{id}` (`{status, currentChapter, isPrivate}`) keeps the chapter. Like PornhwaDB it takes at
  most 30 changes a minute and answers `429 RATE_LIMITED` with `Retry-After` after that

Switches for tests:

- `/__standin/tracking`: the made-up library as JSON, to check what was uploaded (no key needed)
- `/__standin/tracking/write-limit/{n}/{seconds}`: at most n changes every so many seconds (for example `2/3`)
- `/__standin/tracking/fail/{id}`: the next change of that series answers 500
- `/__standin/tracking/reset`: back to 30 changes a minute and no failing series. `/__standin/reset` empties the
  library as before
