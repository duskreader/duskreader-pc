# Plan: Duskreader for PC, first version

Duskreader for PC is Suwayomi (server and web interface) with PornhwaDB characters and
scenes on the series page, like the Android Duskreader app.

## How the repository is laid out

| Folder | What it is |
| --- | --- |
| `suwayomi-server/` | [Suwayomi-Server](https://github.com/Suwayomi/Suwayomi-Server), added with `git subtree --squash`, plus our changes |
| `suwayomi-webui/` | [Suwayomi-WebUI](https://github.com/Suwayomi/Suwayomi-WebUI), added the same way, plus our changes |
| `tools/pornhwadb-standin/` | A stand-in PornhwaDB server with made-up data, for development and tests |
| `scripts/` | Scripts that build and run the app on Windows |

### Taking updates from Suwayomi

Both projects are git subtrees, so their code lives in this repository and an update is one
command per project:

```sh
git subtree pull --prefix=suwayomi-server https://github.com/Suwayomi/Suwayomi-Server master --squash
git subtree pull --prefix=suwayomi-webui https://github.com/Suwayomi/Suwayomi-WebUI master --squash
```

To keep these pulls easy, our code stays apart from theirs:

- New code goes in new files and folders that Suwayomi doesn't have:
  - server: `suwayomi-server/server/src/main/kotlin/suwayomi/tachidesk/duskreader/`
  - web interface: `suwayomi-webui/src/features/pornhwadb/` and `suwayomi-webui/src/features/duskreader/`
- Changes to Suwayomi's own files are kept to a few lines that hook our code in, each marked
  with a `Duskreader` comment so they are easy to find after a conflict.
- Our database table is created by our own code at start-up, not through Suwayomi's numbered
  migrations, so a new migration from Suwayomi never clashes with ours.
- The web interface talks to our GraphQL fields with hand-written queries and types in its
  own folder, so Suwayomi's generated GraphQL files stay untouched.

## How it works

### Server

- **API key**: kept in the server's own preference store in its data folder (not in
  `server.conf`, not in backups). GraphQL only ever says whether a key is saved. The key is
  sent only to PornhwaDB, in the `X-API-Key` header, from a network client without request
  logging.
- **Matching**: like the Android app (`SyncSeriesDetails`): search PornhwaDB by the title
  without bracketed notes (and with both kinds of apostrophe), then accept only a single result
  whose title matches once case and punctuation are ignored, or whose alternative title does.
  Several matches or none means "no match", and the user can pick one with "Find series".
- **Search for "Find series"**: like the Android app's `SearchSeries`: the whole title, then the
  first two words, the last two words and the longest word, until something is found; results
  sharing the most words with the title come first.
- **Cache**: details (characters and scenes) are stored per series in our own table and used for
  7 days. When PornhwaDB can't be reached, the stored copy is shown with a note.
- **API**: written against PornhwaDB's API reference (v1.4.0), which isn't copied into this repository. A key is
  checked with one catalogue request, so it needs only the `catalogue:read` permission. Details are asked for with
  `includes[]=characters&includes[]=chapters`; when `chaptersPagination` says not all scenes were included, the rest
  are read from `/pornhwa/{id}/chapters` in pages of 100.
- **Rate limit**: at most 90 requests a minute, under PornhwaDB's default of 100 per key. After a 429 answer, or when
  `X-RateLimit-Remaining` reaches 0, nothing is sent until `Retry-After` or the end of the minute.
- **Base address**: `https://pornhwadb.com`, which development and tests change with the
  `duskreader.pornhwadb.baseUrl` Java property (or `DUSKREADER_PORNHWADB_BASE_URL`) to point
  at the stand-in server.

### GraphQL added to the server

```graphql
type Query {
  pornhwaDbSettings: PornhwaDbSettings!              # { hasApiKey: Boolean! }
  pornhwaDbSeries(mangaId: Int!, refresh: Boolean = false): PornhwaDbSeriesPayload!
  searchPornhwaDbSeries(query: String!): [PornhwaDbSearchResult!]!
}
type Mutation {
  setPornhwaDbApiKey(input: { apiKey: String! }): { result: CONNECTED | REJECTED | UNCHECKED | REMOVED, hasApiKey: Boolean! }
  linkPornhwaDbSeries(input: { mangaId: Int!, seriesId: LongString! }): PornhwaDbSeriesPayload!
  removePornhwaDbMatch(input: { mangaId: Int! }): PornhwaDbSeriesPayload!
}
PornhwaDbSeriesPayload { status: NO_API_KEY | KEY_REJECTED | NO_MATCH | MATCHED | OFFLINE | RATE_LIMITED,
                         details: PornhwaDbSeriesDetails, isCached: Boolean! }
PornhwaDbSeriesDetails { seriesId, slug, title, url, fetchedAt, characters: [PornhwaDbCharacter!]!, scenes: [PornhwaDbScene!]! }
PornhwaDbCharacter { id, name, image, role, description }
PornhwaDbScene { id, chapterStart: Float!, chapterEnd: Float, description, tags: [String!]!, characterIds: [LongString!]! }
PornhwaDbSearchResult { id, title, coverUrl, creators: [String!]! }
```

### Web interface

- **Settings → PornhwaDB**: paste and save the key, remove it, and a short guide to getting one.
- **Series page**: a PornhwaDB section under the description with the characters (portrait,
  name, role, description) and the scenes (chapters, characters, tags). Clicking a character
  shows only their chapters in the chapter list; clicking again shows all. Hovering over or
  focusing a portrait shows it larger.
- **Find series**: a dialog to search PornhwaDB and pick the series by hand.
- **States**: no key, key rejected, no match, no characters, no scenes, offline (with the stored
  copy if there is one) and too many requests.
- Built with Suwayomi's own MUI components and theme, so light and dark mode, keyboard use and
  small windows work the same way as the rest of the app.

## Steps

1. Add both projects as subtrees and check they build and run unchanged.
2. Write this plan, `DECISIONS.md` and the README.
3. Server: key storage, PornhwaDB client, matching, cache, GraphQL, tests.
4. Stand-in server with made-up data.
5. Web interface: settings page, series page section, Find series, chapter filter.
6. Run both projects' checks, then test everything in a browser against the stand-in server in
   light mode, dark mode and a small window, with screenshots.
7. Windows run scripts and steps.
