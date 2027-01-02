Duskreader for PC - early, unofficial version
=============================================

For adults only (18+).

This is an early build of Duskreader for PC, based on Suwayomi (Suwayomi-Server and
Suwayomi-WebUI). It is not made or supported by the Suwayomi project.

What you need
-------------
- 64-bit Windows 10 or 11. Java is included

How to start it
---------------
1. Unzip this folder anywhere, for example in Documents.
2. Double-click "Duskreader PC.exe". If Windows says it protected your PC, click
   "More info", then "Run anyway": the app isn't signed.
3. Your browser opens http://localhost:4590. If it doesn't, open that address yourself.
4. To stop it, right-click Duskreader's icon next to the clock and choose Quit.

If it doesn't start, "Start Duskreader PC.bat" starts it with a window that shows why.

Your library, settings and downloads are kept in %LOCALAPPDATA%\DuskreaderPC, apart from
any normal Suwayomi install.

Updates
-------
Settings -> About -> Updates checks GitHub for new versions once a day (you can turn this
off there) and shows what's new. Nothing is downloaded or installed until you click:
"Download" fetches the new version and checks it against the release's SHA-256 checksum,
and "Install and restart" closes the app, replaces the files of this folder (your old
version is kept in its "previous-version" folder) and starts it again. Your library,
settings and downloads in %LOCALAPPDATA%\DuskreaderPC are never touched.
Keep the app's files in this DuskreaderPC folder, as they come in the zip.

PornhwaDB characters and scenes
-------------------------------
Open Settings, then PornhwaDB, and follow the short guide to add your API key.
The key is kept by the app on this PC and is only ever sent to pornhwadb.com.
The title of each series you open is sent to pornhwadb.com to find its match.

Licences
--------
Suwayomi-Server and Suwayomi-WebUI are under the Mozilla Public License 2.0.
See the licenses folder.
The included Java (the runtime folder) is OpenJDK, under the GPL 2.0 with the Classpath
Exception. See runtime\legal.
