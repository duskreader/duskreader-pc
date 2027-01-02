<img src="docs/icon.png" alt="Duskreader icon" width="128">

# Duskreader for PC

**Find the scenes on your computer**

A comic reader for Windows, connected to [PornhwaDB](https://pornhwadb.com), the community-built database. It shows the characters, scenes and tags of a series next to its chapters, like [Duskreader for Android](https://github.com/duskreader/duskreader). It runs on your PC and opens in your browser.

**For adults only (18+).** The app contains no comics. It is based on [Suwayomi](https://github.com/Suwayomi), and isn't made or supported by that project or by Pornhwa Database.

**[Download the latest version](https://github.com/duskreader/duskreader-pc/releases/latest)** or [open the Duskreader website](https://duskreader.vercel.app/#windows).

This is an early version, so expect rough edges.

## What it adds to Suwayomi

- **Characters and scenes** next to the chapters. Click a character to see only their chapters, or a scene to read it.
- **Character lines**, coloured, in the chapter list, showing who has scenes where.
- **Gallery** tab for series that have one, with ad blocking.
- **Bookmarks** with your own types for chapters and scenes, and a page to search them all.
- **Saved panels** while reading: crop one, even across pages, or keep a whole page or screen.
- **Your images** on one page or in albums by series, with a way back to the page they came from.
- **Collections** of chapters and scenes from different series, in your own order.
- **Notes and images** on chapters.
- **Similar series** and what they have in common.
- **Ratings and reviews** on each series.
- **Reading statistics** for the tags, characters and artists you read most.
- **Library upload** to your Pornhwa Database account, by category.
- **Import from Android** with a backup of the Android app.
- **Updates** from inside the app, installed only when you click.
- **Phone sync** with Duskreader for Android 1.7.0 or newer: your library, progress, bookmarks and notes stay the same on both. Pair by scanning a QR code.

## Install on Windows

1. Download the zip from the [latest release](https://github.com/duskreader/duskreader-pc/releases/latest) and unzip it.
2. Open the `DuskreaderPC` folder and double-click **Duskreader PC.exe**. Your browser opens the app. If Windows says it protected your PC, choose **More info**, then **Run anyway**: the app isn't signed.
3. To see characters and scenes, add your Pornhwa Database API key in **Settings → PornhwaDB**. A short guide there shows how to get one.

The first start downloads about 270 MB more, for the gallery and for sources that need a browser. To stop the app, right-click its icon next to the clock and choose **Quit**.

## Privacy

- Your API key stays on your PC and is sent only to pornhwadb.com.
- With a key added, the title of every series you open is sent to pornhwadb.com to find its match.
- Bookmarks, notes and your own images stay on your PC. With phone sync on, they also go to the phones you pair, directly over your network.
- There is no login at first, so other devices on your network can open the app. Choose **Cancel** if Windows asks about network access, or set a login in **Settings → Server**.
- Once a day the app asks GitHub whether there is a newer version. You can turn this off.
- Your library is kept in `%LOCALAPPDATA%\DuskreaderPC`, apart from any normal Suwayomi install.

## Source code

The code is on the [`pc-features`](https://github.com/duskreader/duskreader-pc/tree/pc-features) branch, and each release has its own tag. To build it you need Git, JDK 21 and Node.js 24.20 or newer:

```powershell
git clone -b v0.1.1 https://github.com/duskreader/duskreader-pc
cd duskreader-pc
powershell -ExecutionPolicy Bypass -File scripts\windows\Build-DuskreaderPC.ps1
```

The [full description](https://github.com/duskreader/duskreader-pc/blob/pc-features/README.md) covers every feature and the checks for developers.

## Community

Ask questions and hear about new versions on [Discord](https://discord.gg/HVxGyDYxRs).

## Support Duskreader

You can help with development and testing by [leaving a tip on Ko-fi](https://ko-fi.com/duskreaderdev). Tips don't unlock any features.

## Credits

- [Suwayomi](https://github.com/Suwayomi) and its contributors, who made the server and the web interface this is built on.
- [Pornhwa Database](https://pornhwadb.com) and its contributors, for the data and the API.

The changes in this fork were written with the help of Claude, an AI model by Anthropic.

Please report problems with Duskreader here, not to Suwayomi.

## License

Licensed under the [Mozilla Public License 2.0](https://github.com/duskreader/duskreader-pc/blob/pc-features/NOTICE.md), like Suwayomi.
