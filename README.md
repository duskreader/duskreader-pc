# Duskreader for PC

> **Unfinished and unofficial.** This is an early version of Duskreader for PC, based on
> [Suwayomi](https://github.com/Suwayomi). It is not made or supported by the Suwayomi project.
>
> **For adults only (18+).** It shows information from pornhwadb.com.

Duskreader for PC is Suwayomi (server and web interface) with the characters and scenes from
PornhwaDB on each series page, like the Android app
[Duskreader](https://github.com/duskreader/duskreader).

## What works so far

- **Settings → PornhwaDB**: add your PornhwaDB API key, with a short guide to getting one. The key
  stays on the server and is never sent to the browser or written to logs.
- **Matching**: each series is matched with PornhwaDB by its title. "Find series" lets you pick the
  right one by hand.
- **Series page**: characters (portrait, name, role, description) and scenes (chapters,
  characters, tags). Click a character to see only their chapters, and click again to see all.
  Hover over a portrait to see it larger.
- **Scenes open the reader**: click a scene (or press Enter on it) to read its first chapter. When
  the source doesn't have that chapter, the scene says so: it opens the first chapter of the scene
  the source does have, or, with none of them, it isn't a link.
- **Character lines** in the chapter list: a coloured line for each character with a scene in
  that chapter. Hover over the lines, or move to them with Tab, to see the names.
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
  `duskreader/images` in its data folder), each user's own. The Bookmarks page shows notes, finds
  them with the search, and has a "With notes" filter.
- **Duskreader name and icon** in the browser tab, the web app, the tray and the start window.
  Settings → About still credits Suwayomi and says that this version is unofficial.
- Light and dark mode, keyboard use and small windows.

Not yet: saved panels from the reader, the gallery, statistics, private categories, backup import, phone
sync and an installer.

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

## Licence

Suwayomi-Server and Suwayomi-WebUI are under the Mozilla Public License 2.0, and so are our
changes to them. See [NOTICE.md](NOTICE.md).
