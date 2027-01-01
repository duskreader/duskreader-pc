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
**`standin-test-key`** in Settings → PornhwaDB. Any other key is rejected with 401.

## Options

| Environment variable | Default | What it does |
| --- | --- | --- |
| `PORT` | `4580` | Port to listen on |
| `HOST` | `127.0.0.1` | Address to listen on |
| `STANDIN_MODE` | `normal` | `offline` answers every API request with 503, `ratelimit` with 429 and `Retry-After: 30` |

The mode can also be changed while it runs by opening `http://localhost:4580/__standin/mode/offline`,
`/__standin/mode/ratelimit` or `/__standin/mode/normal`.

The stand-in prints one line per request, without the API key.

## Catalogue

| Id | Title | What it's for |
| --- | --- | --- |
| 101 | Moonlit Workshop | 5 characters (one without a picture, one with a long description, one without a description) and 6 scenes across chapters 1 to 12, including one spanning chapters 3 to 5 and one at chapter 7.5 |
| 102 | Harbor Lights (also "Lights on the Harbor") | 2 characters, 2 scenes. A library entry called "Harbor Lights (Uncensored)" matches it |
| 103 | Quiet Garden | Characters but no scenes |
| 104 | Paper Cranes | Scenes but no characters |
| 105, 106 | Twin Rivers | Two series with the same title by different creators, so matching by title gives no match and "Find series" lists both |
| 107 | Lantern Street | No characters and no scenes |

Nothing matches "Unknown Title".

## What it serves

- `GET /api/v1/pornhwa?search=…&fields=…&limit=…`: series whose title or alternative title contains the search
  phrase (case is ignored)
- `GET /api/v1/pornhwa/{id}?includes=characters,chapters` and `?fields=alternativeTitles`
- `GET /api/v1/me/tracking?limit=1`: an empty list, used to check a key
- `GET /images/characters/{id}.svg` and `/images/covers/{id}.svg`: generated pictures
- `GET /pornhwa/{id}/{slug}`: a plain placeholder page for the "open on PornhwaDB" link

Responses are wrapped as `{"data": …}` and need the `X-API-Key` header, like the real API.
