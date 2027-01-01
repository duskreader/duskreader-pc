# Fake Duskreader for PC releases

A stand-in for GitHub's release API with made-up releases of Duskreader for PC, for developing and testing
"Update from inside the app" (Settings → About → Updates) without GitHub. Plain Node (v18 or newer), no
dependencies. The packages it serves are tiny fake zips with the right layout (a `DuskreaderPC` folder with a
made-up jar, scripts, `version.txt` and `webUI/index.html`); they can be downloaded and checked, but never run.

```sh
node tools/fake-release/server.mjs
```

Then start the server with `-Dduskreader.update.baseUrl=http://127.0.0.1:4602` (or the environment variable
`DUSKREADER_UPDATE_BASE_URL`). With that setting the app also accepts plain `http` download addresses, which it
refuses from GitHub.

| Environment variable | Default | What it does |
| --- | --- | --- |
| `PORT` | `4602` | Port to listen on |
| `HOST` | `127.0.0.1` | Address to listen on |
| `FAKE_RELEASE_MODE` | `normal` | The mode to start in (see below) |

The made-up versions are `99.x`, far above any real one, so they are always newer than the app under test.

To try the whole update on Windows with a real package, build one with
`Build-DuskreaderPC.ps1 -Zip` (with a higher version in `version.txt`) and serve it as the only newer release:

```powershell
$env:FAKE_RELEASE_ZIP = 'C:\tmp\DuskreaderPC-windows-0.1.1.zip'; $env:FAKE_RELEASE_VERSION = '0.1.1'
node tools/fake-release/server.mjs
```

## Modes

Switch with `GET /__fake-release/mode/<mode>`:

| Mode | What the app sees |
| --- | --- |
| `normal` | `v99.1.0` (zip and `SHA256SUMS.txt`) and `v99.0.0` are newer; a draft and a pre-release are left out |
| `up-to-date` | Only old releases |
| `bad-checksum` | `SHA256SUMS.txt` has the wrong hash, so the download is refused |
| `no-checksum` | The newest release has no `SHA256SUMS.txt`, so no download is offered |
| `slow` | Like `normal`, with a 3 MB zip sent in 256 KB steps, to see the progress bar |
| `offline` | Every request answers 503 |
| `ratelimit` | The release list answers 403 with GitHub's `X-RateLimit-*` headers (15 minutes) |

`GET /__fake-release/requests` lists the paths asked for so far (to check that nothing was downloaded before a
click), and `GET /__fake-release/clear` forgets them.

From a test: `import { startFakeReleaseServer } from '../../tools/fake-release/server.mjs'` returns
`{ url, setMode, requests, clearRequests, close }`.
