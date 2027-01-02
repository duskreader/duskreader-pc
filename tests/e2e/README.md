# Browser test of the PornhwaDB feature

`run.mjs` tests the PornhwaDB feature end to end in a real browser:

1. It starts the [PornhwaDB stand-in](../../tools/pornhwadb-standin/) (made-up data only) and a Duskreader server with a
   new, empty data folder. The server serves the web interface built from this repository (Suwayomi's `CUSTOM` web
   interface flavour) and asks the stand-in instead of pornhwadb.com.
2. It fills the local source with a few series of plain generated pages (solid colours with "PAGE 1", "PAGE 2") and
   adds them to the library.
3. It drives Chrome with [Playwright](https://playwright.dev/) through the settings page, the series page, the
   character filter, "Find series" and the offline, rate limited, no key and no match states, in light and dark mode and
   at desktop and small window sizes. Some steps use only the keyboard.
4. It checks that no answer the browser gets, and no server log, contains the API key.
5. It stops everything it started, prints which checks passed and saves screenshots.

It never contacts pornhwadb.com and needs no real API key. For updates the server asks a fake release server
(`tools/fake-release/`) instead of GitHub.

## What it needs

- Node.js 18 or newer
- Java 21, to run the server
- The server jar: `./gradlew :server:shadowJar` in `suwayomi-server` makes `server/build/Suwayomi-Server-*.jar`
- The built web interface: `pnpm build` in `suwayomi-webui` makes `suwayomi-webui/build`
- Chrome or Chromium, and the `playwright-core` package (`npm install --no-save playwright-core` anywhere, then point
  `DR_E2E_PLAYWRIGHT` at it, or have it on `NODE_PATH`)

## Run it

```sh
DR_E2E_CHROME=/path/to/chrome \
DR_E2E_SERVER_JAR=suwayomi-server/server/build/Suwayomi-Server-v2.4.7.jar \
node tests/e2e/run.mjs
```

On Windows (PowerShell):

```powershell
$env:DR_E2E_CHROME = "C:\Program Files\Google\Chrome\Application\chrome.exe"
$env:DR_E2E_SERVER_JAR = "suwayomi-server\server\build\Suwayomi-Server-v2.4.7.jar"
node tests\e2e\run.mjs
```

It takes one to two minutes. The exit code is 0 when every check passed, 1 when a check failed and 2 when the test
could not run.

## Settings

| Environment variable | Default | What it does |
| --- | --- | --- |
| `DR_E2E_CHROME` | (required) | Path of the Chrome or Chromium executable |
| `DR_E2E_SERVER_JAR` | (required) | Path of the server jar |
| `DR_E2E_PLAYWRIGHT` | `playwright-core` | Module name or path of `playwright-core` (or `playwright`) |
| `DR_E2E_WEBUI_BUILD` | `suwayomi-webui/build` | The built web interface to serve |
| `DR_E2E_SERVER_PORT` | `4600` | Port of the test server |
| `DR_E2E_STANDIN_PORT` | `4601` | Port of the stand-in |
| `DR_E2E_RELEASE_PORT` | `4602` | Port of the fake release server ([tools/fake-release](../../tools/fake-release/)), which the server asks instead of GitHub for updates |
| `DR_E2E_SYNC_PORT` | `4603` | HTTPS port the phone sync checks ([pc-sync.mjs](pc-sync.mjs)) turn sync on with; set back to 4591 and off at the end |
| `DR_E2E_SCREENSHOTS` | `duskreader-e2e-screenshots` in the system's temporary folder | Where the screenshots go |
| `DR_E2E_DATA_DIR` | a new temporary folder | The server's data folder. **Emptied before the test** |
| `DR_E2E_WEBVIEW` | downloaded each time (about 270 MB) | The `bin/kcef` folder of a server that has run before, which the gallery needs |
| `DR_E2E_KEEP_DATA` | off | `1` keeps the data folder and its logs after the test |
| `DR_E2E_JAVA` | `java` | The Java executable |
| `DR_E2E_ONLY` | `first,pc` | `first` runs only the first version's checks, `pc` only the checks of the features added on `pc-features` |

The screenshots are named after what they show, for example `16-character-filter-light-desktop.png`. They contain
only the made-up stand-in data and the generated test pages.

## Files

- `run.mjs`: the first version's checks, and the test run itself
- `pc-features.mjs`: the checks of the features added on the `pc-features` branch, one group per feature
- `pc-images.mjs`, `pc-collections.mjs`, `pc-similar.mjs`: the groups of features 6, 7 and 8, which `pc-features.mjs` runs after the others
- `pc-update.mjs`: the checks of "Update from inside the app" (feature 14), against the fake release server; it never
  installs
- `pc-sync.mjs`: the checks of phone sync (feature 15): Settings → Phone sync with the keyboard, and a made-up phone in
  Node that pairs over HTTPS (pinning the certificate fingerprint from the page), syncs a bookmark, a note and a PNG,
  and is refused after Unpair
- `environment.mjs`: starts and stops the server and the stand-in, and makes the test library
- `png.mjs`: draws the plain test pages, without dependencies
