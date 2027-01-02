# Duskreader for PC

> **Unfinished and unofficial.** This is an early version of Duskreader for PC, based on
> [Suwayomi](https://github.com/Suwayomi). It is not made or supported by the Suwayomi project.
>
> **For adults only (18+).** It shows information from pornhwadb.com.

Duskreader for PC is Suwayomi (server and web interface) with the characters and scenes from
PornhwaDB on each series page, like the Android app
[Duskreader](https://github.com/duskreader/duskreader).

## What works so far

- **Settings → PornhwaDB**: add your PornhwaDB API key, with a short guide to getting one and what
  each of its permissions is for. The key stays on the server and is never sent to the browser or
  written to logs.
- **Matching**: each series is matched with PornhwaDB by its title. "Find series" lets you pick the
  right one by hand.
- **Series page**: characters (portrait, name, role, description) next to tabs for the chapters,
  scenes (chapters, characters, tags), gallery, similar series and your images. Click a character to see only their chapters, and click again to see all.
  Hover over a portrait to see it larger.
- **Scenes open the reader**: click a scene (or press Enter on it) to read its first chapter. When
  the source doesn't have that chapter, the scene says so: it opens the first chapter of the scene
  the source does have, or, with none of them, it isn't a link.
- **Character lines** in the chapter list: a coloured line for each character with a scene in
  that chapter. Hover over the lines, or move to them with Tab, to see the names, and click them
  to see the scenes of that chapter.
- **Gallery**: the series' gallery page of the PornhwaDB website, without ads. You can turn ad
  blocking off in Settings → PornhwaDB. The first start downloads the browser this needs (about
  270 MB).
- **Bookmarks** on chapters and scenes, with your own bookmark types (Favorite is always there).
  Click the bookmark button to use the type you picked last, or open its menu (the small arrow, or
  a right click) to pick types, remove the bookmark or manage types. The **Bookmarks** page lists
  everything you bookmarked by series, with search (series, chapters, characters, tags, scene
  text), sorting (last read, title, most bookmarks) and filters (unread, or one type). Bookmarks
  are kept on the server for each user, and a bookmarked chapter also shows Suwayomi's own
  bookmark.
- **Notes and images on chapters**: the image button on a chapter or scene opens its images and its
  note. Add images from your computer, or paste or drop them in; write a note and it saves itself.
  Hover over the image or note button (or move to it with Tab) for a quick look. Open an image to
  see it large, move between images with the arrow keys, or delete it. A scene over several
  chapters keeps images and notes for each of them. Images are kept on the server (in
  `duskreader/images` in its data folder, or in the images folder chosen under Import from
  Android), each user's own. The Bookmarks page shows notes, finds
  them with the search, and has a "With notes" filter.
- **Saved panels from the reader**: the camera in the reader's bar saves what's on screen with one
  click; its arrow (or a right click) also offers "Crop and save" and "Save whole page". Right
  click a page, or hold a finger on it, to crop that page. In the continuous modes a crop can run
  on into the pages above and below. The crop screen works with the mouse, touch and the keyboard
  (arrow keys move, Shift and the arrow keys resize, + and - zoom, Enter saves). Each image
  remembers its page.
- **Images page**: all your images, newest first, or as albums by series, with search (titles, and
  chapters by number), a series filter, grid sizes and text on the images. Open an image to see
  it large, "Open chapter" to go back to the page it came from (in the continuous modes, to the
  part of the page it shows), save a copy to your computer, or delete it. A series page has its own Images
  tab too, and images saved in the reader also open their page from a chapter's images.
- **Image editor**: crop (by mouse or keyboard), flip, "Trim borders", undo and redo, and back to
  the original. The file itself is never changed.
- **Collections**: put bookmarked chapters and scenes from any series into your own lists, in your
  own order. The bookmark menu has a checkbox for each collection, "New collection…" and "Manage
  collections…"; adding something that isn't bookmarked yet bookmarks it with the type you used
  last. The **Collections** page (the button next to "Types" on the Bookmarks page) creates,
  renames, deletes and reorders them; a collection lists its items with cover, series, chapter or
  scene and characters, opens the reader (or the images and notes when the source doesn't have the
  chapter) and removes items. Reorder by dragging the handle, or with the Move up and Move down
  buttons. Removing a bookmark takes it out of every collection; deleting a collection keeps the
  bookmarks. Each user has their own collections.
- **Similar series**: a matched series page has a Similar tab. It lists the series PornhwaDB suggests, the one with the most in common first, each with
  its cover, creators and what it has in common (the same author or artist, and how many tags they
  share). A series already in your library says "In library" and opens its entry; any other one
  opens a search of your sources for its title, so you can add it. Offline, too many requests and
  a rejected key are explained, with Retry.
- **Ratings and reviews**: "Rate and reviews", below the characters of a matched series,
  shows your PornhwaDB rating (half stars, by mouse or with the arrow keys), your favourite and the
  series' reviews, the newest first, 20 at a time. A series has to be in your PornhwaDB library to
  be rated, so one that isn't offers "Reading", "Completed" or "Plan to read" first and is added
  privately. A rating that waits for a moderator says so. Reviews are written on the website
  ("Write on the website"). Ratings need a key with the "Library: read" and "Library: write"
  permissions; without them "Rate and reviews" says which one is missing and everything else
  keeps working. The changes go to the key owner's account, so only users who may change the
  server settings can make them.
- **Statistics**: the tags, characters and artists you read the most, this month, this year or in
  total (Statistics in the side bar, or under More in a small window). A chapter counts once it is
  marked as read, in the month and year it was last opened; one only marked as read counts for all
  time. Tags and artists are what the sources give (the author when a source has no artist);
  characters are those with a PornhwaDB scene in a read chapter. A tag or an artist searches your
  library for it, a character opens its series. Each user has their own statistics, and they need
  no PornhwaDB requests.
- **Upload library and reading progress** (Settings → PornhwaDB): add the series you already read
  to your PornhwaDB library. Choose the categories, let it find the matches, check them (correct a
  wrong or missing one with "Find series") and choose Completed, Read so far or None for each
  series, then upload. Finding and uploading run on the server, so they go on when the browser is
  closed; a change is never sent backwards. "Send chapters you read" (off by default) also sends
  each chapter you finish. Nothing is changed on PornhwaDB until you upload or turn that on. It
  needs a key with the "Library: read" and "Library: write" permissions, and only users who may
  change the server settings can use it, because the changes go to the key owner's account.
- **Import from Android** (Settings → Import from Android): bring in the bookmark types, bookmarks,
  chapter notes, collections, PornhwaDB matches and saved images of an Android Duskreader backup
  (`.tachibk`). Saved images aren't in the backup: copy the Android app's "images" folder to the
  server's computer and choose it as the images folder there (only users who may change the server
  settings can); images are used from it as they are, and new images go there too. "Also add
  series that aren't on this server yet" (ticked by default) runs Suwayomi's own restore of the
  same file first. The import only adds: importing the same backup twice adds nothing the second
  time, and nothing is deleted or overwritten. The result says what was added, what was there
  already, and which series and image files were left out.
- **Updates from inside the app** (Settings → About → Updates): checks the releases of
  duskreader/duskreader-pc on GitHub once a day (you can turn this off) and shows what's new since
  your version. Nothing is downloaded or installed without a click: **Download** fetches the
  Windows zip and checks its SHA-256 against the release's `SHA256SUMS.txt` before unpacking
  anything, and **Install and restart** (a second click, with a confirmation) closes the app,
  replaces the app's files (the previous version is kept in `previous-version`) and starts it
  again. Your data folder is never touched. Only admins can update, and only a copy started from
  a `DuskreaderPC` folder on Windows can replace itself; others can still check and open the
  release page. "Skip this version" and "Later" hide the notice.
- **Phone sync** (the design is [docs/SYNC.md](docs/SYNC.md)): Settings → Phone sync turns sync on
  (off by default; only admins), shows the PC's addresses and its certificate fingerprint, makes a one-time pairing
  code (10 minutes, once) with a countdown, lists the paired phones with their last sync (Rename, Unpair), the recent
  sync events, what waits and which sources to install. The server serves the sync API over HTTPS on its own port
  (4591) with its own certificate, whose fingerprint the phone pins. It swaps the library, categories, reading
  progress, bookmark types, bookmarks, chapter notes, collections, saved images (and their files) and PornhwaDB
  matches with the phone, carries deletions, and merges changes made on both sides by fixed rules (read wins, a note
  edited on both keeps both texts, and so on). Data goes only between your own paired phones and the PC; each user's
  phones see only that user's data; with no login, only the PC itself can pair a phone. Plain HTTP only with "Allow
  unencrypted sync", from the home network or a VPN. Scan the QR code the page shows with the
  Android app, or type the address and the code there. It needs a version of the Android app with "Sync with
  Duskreader PC", which isn't released yet.
- **Duskreader name and icon** in the browser tab, the web app, the tray and the start window.
  Settings → About still credits Suwayomi and says that this version is unofficial.
- Light and dark mode, keyboard use and small windows.

Not yet: private categories, an installer, and
updates on Linux and macOS (they can check and show what's new, but are updated by hand).

## Run it on Windows

### Option 1: download a ready-made build

1. Install **Java 21** or newer, for example Temurin 21 from <https://adoptium.net> (keep
   "Add to PATH" ticked).
2. On GitHub, open **Actions → Build Windows package**, open the latest successful run for the
   branch you want, and download **DuskreaderPC-windows** under *Artifacts* (you need to be signed
   in to GitHub). Builds are kept for 30 days.
3. Unzip it, open the `DuskreaderPC` folder and double-click **Start Duskreader PC.bat**.
4. Your browser opens <http://localhost:4590>. Close the black window to stop the app.

### Option 2: build it yourself

You need [Git](https://git-scm.com), **JDK 21** or newer and **Node.js 24.20** or newer.

```powershell
git clone -b first-version https://github.com/duskreader/duskreader-pc
cd duskreader-pc
powershell -ExecutionPolicy Bypass -File scripts\windows\Build-DuskreaderPC.ps1
& ".\dist\DuskreaderPC\Start Duskreader PC.bat"
```

The first build downloads a lot and takes a while.

### Try the update step by hand (Windows)

The browser test runs on Linux, where installing is turned off, so the Windows step that replaces
the files (`scripts\windows\Update-DuskreaderPC.ps1`) has to be tried on a PC. Use copies, not
your real folders:

1. Build twice with `Build-DuskreaderPC.ps1`, the second time with a higher version in
   `suwayomi-server\server\src\main\resources\duskreader\version.txt` (for example `0.1.1`).
   Copy the first `dist\DuskreaderPC` to `C:\tmp\DuskreaderPC` and the second to
   `C:\tmp\new\DuskreaderPC`.
2. Start the old copy with a test data folder and port:
   `& "C:\tmp\DuskreaderPC\Start Duskreader PC.bat" -DataDir C:\tmp\data -Port 4591`, and find
   the Java process id (Task Manager → Details, or `Get-Process java`).
3. In another PowerShell window run the new copy's script without restarting:

   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File C:\tmp\new\DuskreaderPC\Update-DuskreaderPC.ps1 `
     -ServerPid <java pid> -AppDir C:\tmp\DuskreaderPC -NewAppDir C:\tmp\new\DuskreaderPC `
     -DataDir C:\tmp\data -Port 4591 -FromVersion 0.1.0 -ToVersion 0.1.1 `
     -ResultFile C:\tmp\result.json -LogFile C:\tmp\update.log -NoRestart
   ```

   It waits until you close the old app's window (or stop the Java process), then should leave
   the old files in `C:\tmp\DuskreaderPC\previous-version`, the new ones in
   `C:\tmp\DuskreaderPC` (`version.txt` says `0.1.1`), `"status": "done"` in
   `C:\tmp\result.json`, and `C:\tmp\data` unchanged. Drop `-NoRestart` to check that the new
   version starts again with the same data folder and port.
4. Try the failures: an Explorer window or `cmd` opened inside `C:\tmp\DuskreaderPC\webUI`
   while it runs (it should put the old version back, say `rolled-back`, and keep every file), a
   wrong `-ToVersion` (nothing changed, `failed`), and `-DataDir` inside the app folder (refused).
5. The whole flow from Settings → About, without GitHub: make the new version's zip with
   `Build-DuskreaderPC.ps1 -Zip`, serve it with `tools/fake-release` (`FAKE_RELEASE_ZIP` and
   `FAKE_RELEASE_VERSION`, see its README), then in the same PowerShell window set
   `$env:DUSKREADER_UPDATE_BASE_URL = 'http://127.0.0.1:4602'` and start the old copy from its
   folder. Check now, Download, Install and restart: the app should close, a window shows the
   progress, and the new version opens with the same library; About then shows the result.

### Where your data goes

Library, settings and downloads are kept in `%LOCALAPPDATA%\DuskreaderPC`, apart from any normal
Suwayomi install. To use another folder or port:

```powershell
.\Start-DuskreaderPC.ps1 -DataDir D:\DuskreaderPC -Port 4600
```

## Add your PornhwaDB API key

1. Sign in or create an account at pornhwadb.com.
2. Open the Developer page in your profile settings (My Profile → Account preferences →
   Developer).
3. Create an API key, for example named "Duskreader PC". It only needs the **Catalogue: read**
   permission.
4. Copy it, then in Duskreader for PC open **Settings → PornhwaDB**, paste it and press Save.

The title of each series you open is sent to pornhwadb.com to find its match.

## For developers

- [PLAN.md](PLAN.md): how the repository is laid out, how to take Suwayomi's updates, and how the
  feature works.
- [DECISIONS.md](DECISIONS.md): choices made so far.
- [NOTICE.md](NOTICE.md): licences and credits.
- `tools/pornhwadb-standin/`: a stand-in PornhwaDB server with made-up data. Start the server
  with `-Dduskreader.pornhwadb.baseUrl=http://127.0.0.1:4580` to use it.
- Checks:
  - web interface, in `suwayomi-webui/`: `pnpm lint`, `pnpm format:check`, `pnpm tsc`, `pnpm build`
  - web logic tests, from the root: `node --test "tests/webui/*.test.ts"`
  - server, in `suwayomi-server/`: `./gradlew ktlintCheck :server:test`
  - browser test: see `tests/e2e/README.md`

## Support Duskreader

You can help with development and testing by [leaving a tip on Ko-fi](https://ko-fi.com/duskreaderdev). Tips
don't unlock any features.

## Licence

Suwayomi-Server and Suwayomi-WebUI are under the Mozilla Public License 2.0, and so are our
changes to them. See [NOTICE.md](NOTICE.md).
