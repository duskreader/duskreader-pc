# Notices

Duskreader for PC is built on these projects. Their code is kept in this repository with its
licence and copyright notices unchanged.

| Project | Folder | Licence |
| --- | --- | --- |
| [Suwayomi-Server](https://github.com/Suwayomi/Suwayomi-Server) | `suwayomi-server/` | Mozilla Public License 2.0 ([LICENSE](suwayomi-server/LICENSE)) |
| [Suwayomi-WebUI](https://github.com/Suwayomi/Suwayomi-WebUI) | `suwayomi-webui/` | Mozilla Public License 2.0 ([LICENSE](suwayomi-webui/LICENSE)) |

Our additions to those folders are under the same licence, MPL 2.0. New files carry the MPL
header with "Contributors to the Duskreader project".

## Included in the Windows download

The `runtime` folder is a part of [OpenJDK](https://openjdk.org), made with `jlink` and otherwise unchanged, under the
GNU General Public License 2.0 with the Classpath Exception. Its licences are in `runtime/legal`.

## Adapted code

- The PornhwaDB title matching, search order and API key check in
  `suwayomi-server/server/src/main/kotlin/suwayomi/tachidesk/duskreader/` are adapted from the
  Android app [Duskreader](https://github.com/duskreader/duskreader) (itself a fork of
  [Mihon](https://github.com/mihonapp/mihon), Apache License 2.0): `SeriesTitles.kt`,
  `SearchSeries.kt`, `SyncSeriesDetails.kt`, `SetApiKey.kt` and `PornhwaDbServiceImpl.kt`.
- Duskreader's icon (`suwayomi-webui/public/` icons, `suwayomi-webui/src/features/duskreader/branding/duskreader-icon.png`
  and `suwayomi-server/server/src/main/resources/duskreader/icon.png`) is `docs/icon.png` of the Android app, under
  the Apache License 2.0.
- Files under `src/features/duskreader/` and `.../tachidesk/duskreader/` that are adapted from the Android app say so
  at the top, with its copyright holders (Javier Tomás, the Mihon Open Source Project and the Duskreader contributors)
  and its licence, the Apache License 2.0.
- The PornhwaDB client follows PornhwaDB's public API reference (v1.4.0). The reference itself is
  not included here.

This project is not made, endorsed or supported by the Suwayomi or Mihon projects or by
PornhwaDB.
