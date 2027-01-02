# Decisions

Choices made while building the first version, so they can be changed later on purpose.

## Repository

1. **Both Suwayomi projects are git subtrees** (`suwayomi-server/`, `suwayomi-webui/`), added
   with `--squash`, so the repository holds their code without their full history, and
   `git subtree pull --squash` takes their updates (see PLAN.md).
2. **Our code stays in our own folders** (`.../tachidesk/duskreader/`, `src/features/pornhwadb/`).
   Changes to Suwayomi's files are small hook-ins marked with a `Duskreader` comment:
   - server: `TachideskGraphQLSchema.kt` (register our GraphQL), `DBManager.kt` (create our table),
     `WebView.kt` (the gallery)
   - web: `App.tsx`, `AppRoute.constants.ts`, `Settings.tsx`, `MangaDetails.tsx`, `Manga.tsx`,
     `ChapterList.tsx`, `ChapterListCard.tsx`, `.oxlintrc.jsonc` (accept our licence header in
     our folder), and the English strings in `src/i18n/locales/en.po`
   - added on `pc-features`: server `SystemTray.kt`; web `index.html`, the icons and
     `site.webmanifest` in `public/`, `NavbarContext.tsx`, `SplashScreen.tsx`, `About.tsx`, and
     more lines in `ChapterList.tsx` and `ChapterListCard.tsx`; for bookmarks `ChapterCard.tsx`
     (a slot for our buttons), `PornhwaDbMatchTable.kt` (more tables at start-up),
     `NavigationBar.constants.ts` (the Bookmarks item) and more lines in `App.tsx`,
     `AppRoute.constants.ts` and `TachideskGraphQLSchema.kt`; for images `JavalinSetup.kt` (one
     line for our image endpoint)
3. **Work happens on the branch `first-version`**, never on `main`.

## Server

4. **Our table is created by our own code at start-up** (`duskreader_pornhwadb_match`), not by
   a numbered Suwayomi migration, so Suwayomi's future migrations can't clash with it. Works on
   H2 and PostgreSQL. The details column is `TEXT`, because H2 refuses Suwayomi's
   `unlimitedVarchar` in `CREATE TABLE`.
5. **One API key for the whole server**, stored in the server's preference file in its data
   folder (`settings/duskreader_pornhwadb.xml`), not in `server.conf` and not in backups.
   GraphQL only says whether a key is saved. Setting it needs the settings permission (admins).
   Matches are shared by all users, like the library.
6. **The key is checked against the catalogue only** (`GET /api/v1/pornhwa?limit=1`, needs
   `catalogue:read`). The Android app also checks the reading library because it syncs it; the PC
   version doesn't use the library yet. A rejected key (401 or 403) isn't saved; a key that can't
   be checked because the site is offline is saved.
7. **The key is never logged**: our HTTP client is separate from Suwayomi's and has no logging.
   Only an error code and request id from PornhwaDB's answers are kept for messages, never their
   free text.
8. **Matching works like the Android app**: title without bracketed notes, both apostrophes,
   accept only one result whose title (or alternative title, up to 5 looked up) matches when case
   and punctuation are ignored. Suwayomi has no alternative titles for entries, so only the main
   title is used. "No match" isn't remembered, so it searches again next time; only "Remove match"
   is remembered.
9. **Cache**: details are kept for 7 days. When PornhwaDB is offline or limiting requests, the
   stored copy is shown (`isCached: true`). With a rejected key or no key, no copy is shown.
   A series that PornhwaDB no longer has (404) shows "no match" and keeps the link.
10. **Linking while offline keeps the pick** and fetches the details later.
11. **Scenes are fetched in full**: when the details hold only some scenes, the rest are read
    page by page (100 a page, at most 50 pages), de-duplicated by id. If a page fails, nothing is
    saved and the stored copy stays.
12. **Rate limits**: at most 90 requests a minute (PornhwaDB allows 100). After a 429, or when
    PornhwaDB says none are left, nothing is sent until the time it gives.
13. **Images load straight from PornhwaDB** in the browser, because they need no key. Relative
    image addresses are made absolute.
14. **Chapter numbers are decimals** (the API reference says whole numbers, but 7.5 chapters
    exist in sources).
15. **The PornhwaDB address can be changed** with the Java property
    `duskreader.pornhwadb.baseUrl` or `DUSKREADER_PORNHWADB_BASE_URL`, for the stand-in server.

## Web interface

16. **Hand-written GraphQL queries and types** in our folder, so Suwayomi's generated GraphQL
    files stay untouched. Saving a key bypasses Apollo's cache so the key is never stored there.
17. **Settings → PornhwaDB** has a password field, Save, Remove, the key's status, and a short
    guide with a link to PornhwaDB's Developer page. No confirmation before Remove.
18. **The series page is laid out like the Android app**: the match and its characters sit above the
    description, with a ⋮ menu for Refresh, Find series and Remove match. The tabs Chapters,
    Scenes, Gallery, Similar and Images are next to them, or below them in a narrow window. Scenes
    needs an API key, Similar a match, and Gallery a series that has one. "Rate and reviews" is below
    the characters. Picking a character switches to the chapters. Android's Saved tab isn't copied yet.
19. **Characters**: a responsive grid of rounded portraits (initials when there's no picture),
    name and role. Hover or keyboard focus shows a larger portrait with the description. Clicking
    a character (or Enter/Space) shows only their chapters; a panel under the
    grid shows their description with "Show more" and a "Show all chapters" button, so the
    description can be read without hovering. All characters show in a wide window; a narrow one
    has a single row to scroll sideways, with "Show all".
20. **Scenes**: overlapping faces, "Chapters 3–5" or "Chapter 7.5", the names, the description and
    the tags. Faces above the list show only the scenes of one character, apart from the chapter
    filter.
21. **Chapter filter**: the chapter list shows a banner "Showing N chapters with X" with
    "Show all". Suwayomi's "missing chapters" count and separators are worked out from the whole
    list, so filtering doesn't show false gaps. The filter is cleared when leaving the page or when
    the match changes.
22. **Find series** opens with the entry's title already searched, is full-screen on phones, and
    says why a search failed (no key, rejected, offline, too many requests).
23. **Coloured dots** at the characters' names match the coloured lines in the chapter list (see
    "Character lines" below). Both take the colours from `CharacterLines.logic.ts`.
24. **Gallery**: a tab that shows the series' gallery page of the website, only for series that have
    one. The website doesn't let other pages embed it, so it runs in Suwayomi's web view, a browser on
    the server that sends pictures of the page. It loads when the tab is first opened. It can't leave
    PornhwaDB's website, and it loads nothing from the hosts that EasyList blocks completely. That list
    is downloaded from easylist.to once a week, and if that fails the last one is used. The details
    don't say whether there is a gallery, so it takes one more request per series, and if that fails it is
    asked again the next time the series is opened. Ad blocking can be turned
    off in Settings → PornhwaDB, for each browser.
25. **Only theme colours** are used, so light and dark mode follow Suwayomi's themes. The colours of
    the characters are the exception, because they have to differ from each other.

## Testing and building

26. **All tests use made-up data**: an in-JVM stand-in in the server tests, and
    `tools/pornhwadb-standin/` (plain Node, no dependencies) for the browser tests. Portraits are
    generated initials. Nothing contacts pornhwadb.com.
27. **The web interface has no unit test runner**, so its pure logic is in one file tested with
    Node's built-in runner (`tests/webui/`), and the screens are covered by the browser test
    (`tests/e2e/`).
28. **In this cloud environment** some build hosts were blocked. A local Gradle setting (not in
    the repository) pointed `jitpack.io` and GitHub's raw address at their official equivalents, and
    a stand-in `jcef` jar was compiled from JetBrains' public source because its host was blocked.
    The GitHub Actions build uses the normal hosts.
29. **Windows package**: GitHub Actions builds a folder with the server jar, the web interface, a
    start script and the licences, uploaded as a workflow artifact (kept 30 days), not as a
    release. The start script keeps its data in `%LOCALAPPDATA%\DuskreaderPC`, uses its own temp
    folder and port 4590, so it doesn't touch a normal Suwayomi install on port 4567.

## Features from the Android app (branch `pc-features`)

30. **Work happens on the branch `pc-features`**, made from `first-version`, one commit per
    feature.
31. **New web code goes in `src/features/duskreader/<feature>/`**, which carries the Duskreader
    licence header like `src/features/pornhwadb/` (`.oxlintrc.jsonc`).
32. **Code adapted from the Android app says so at the top**, with the Android repository,
    its copyright holders (Javier Tomás, the Mihon Open Source Project and the Duskreader
    contributors) and the Apache License 2.0. The first version's adapted server files now carry
    the same lines.
33. **The browser test has one group per feature** in `tests/e2e/pc-features.mjs`, run after the
    first version's checks. `DR_E2E_ONLY=pc` (or `first`) runs only one part while developing.

### 1. Name and icon

34. **The icon is `docs/icon.png` of the Android app** (256 × 256), scaled to the sizes the web
    app needs. The 512 × 512 web app icon is scaled up from it, because there is no larger
    original; the favicon SVG holds the PNG, because there is no vector version.
35. **Only what the user sees is renamed**: the browser tab (`… - Duskreader`), the app bar before
    a page sets its title, the web app manifest (name and colours from the icon), the start
    screen logo, the tray menu ("Open Duskreader") and icon, and the title of the start window.
    Suwayomi's own names in settings texts, its server name and version on About, its licences
    and its copyright headers stay, because they describe Suwayomi's parts. Settings → About
    gets a Duskreader block first, with the unofficial notice and the credits.
36. **The tray icon is our own resource** (`server/src/main/resources/duskreader/icon.png`), so
    Suwayomi's `icon/` folder stays untouched.

### 2. Scenes open the reader

37. **A scene opens the chapter it starts in**, like the Android app. When the source lacks that
    chapter but has a later one within the scene (a scene over chapters 3–5 and no chapter 3), the
    first of those opens, with a note saying so; the Android app opens nothing in that case. With
    none of the scene's chapters, the scene says "This source doesn't have chapter …" and isn't a
    link.
38. **Several chapters with the same number** (several scanlators): one whose scanlator isn't
    hidden in the chapter list's filter is used first, then the first in the list.
39. **The scene's chapters are the link** (with a book icon), named "Read chapter N (…)" for screen
    readers. It opens the reader the same way a chapter card does, so reading resumes where the
    user stopped in that chapter.
40. **The Scenes tab reads the chapters with the chapter list's own query**, which Apollo shares, so
    no extra request is sent.

### 3. Character lines

41. **The layout and colours are the Android app's** (`SceneSegment`, `SceneLines`): scenes that
    share a chapter get lanes next to each other and keep them through all their chapters, the same
    12 colours in the order PornhwaDB lists the characters, darkened by 12 % in light mode. Lines
    run on through the space between two cards and through a "Missing chapters" separator when the
    scene goes on on both sides.
42. **The lines sit left of the chapter cards**, in a column as wide as the busiest row needs (at
    most 64 px), so all cards stay lined up. Series without matched scenes look as in Suwayomi.
43. **The names show on hover and keyboard focus** in a tooltip with a coloured dot for each
    character. Each chapter with lines is one button, named "Characters with scenes here:
    Chapter 3: …" for screen readers, and a click shows the chapter's scenes with a button to read
    it, like the sheet of the Android app. Between two chapters the lines are only drawn.
44. **Hooked in with two small changes**: `ChapterList.tsx` works out the lines for the chapters it
    shows (also while a character is picked), and `ChapterListCard.tsx` puts each card and
    separator next to its lines.

### 4. Bookmarks

45. **The data follows the Android app's `saved.sq`**: bookmark types with unique names (any
    case), Favorite as the type with an empty name that can't be renamed or deleted, and
    bookmarks stored by series, chapter number and scene (scene 0 is the chapter itself). Keeping
    the chapter number, not Suwayomi's chapter id, means a bookmark survives a source change and
    matches the Android backup import later. Numbers are rounded to 4 decimals so 7.5 always
    matches 7.5.
46. **Types are shared by all users of the server; bookmarks and the last used type belong to
    each user.** Our three tables (`duskreader_bookmark_type`, `duskreader_bookmark`,
    `duskreader_user_setting`) are created by our start-up code, like the match table, so
    first-version data keeps working.
47. **Suwayomi's own bookmark follows ours for chapters**: a chapter with at least one type is
    bookmarked in Suwayomi for every chapter with that number (all scanlators), and removing its
    last type removes it. Scenes don't touch it. A chapter that only has Suwayomi's bookmark (set
    before, or from another app) is listed on the Bookmarks page as "without a type".
48. **Click and menu as on Android**: a click toggles the type used last (Favorite at first);
    the arrow next to it, a right click or the keyboard opens a menu of all types with
    checkboxes, "Remove bookmark" and "Manage bookmark types…". The Android app's double-tap for
    Favorite isn't copied, because a double click on a chapter card is easy to hit by mistake.
49. **Deleting a type asks first** and removes it from every bookmark; a scene left with no type
    is no longer bookmarked, a chapter keeps Suwayomi's bookmark.
50. **The Bookmarks page** groups bookmarks by series like the Android `BookmarksTab`: search,
    sort (last read, title, most bookmarks; kept in the browser) and filters (all, unread, one
    type). It is in the side bar on desktop and under More on small screens.
51. **Bookmarks aren't in Suwayomi's own backup yet**; the Android backup import (feature 13)
    and phone sync come later.

### 5. Notes and images on chapters

52. **Stored like the Android app's `chapter_note` and `chapter_screenshot`**: by series and chapter
    number, for each user, in `duskreader_chapter_note` and `duskreader_chapter_image`. An image
    row already has the Android columns for the page it came from and its crop and flip, which the
    saved panels of the next feature use; the file itself is never changed.
53. **Image files go to `duskreader/images` in the server's data folder**, named with a random id
    and the type found from the file's first bytes (JPEG, PNG, WebP, GIF or AVIF, at most 30 MB);
    anything else is refused, whatever its name. Choosing another folder comes with the backup
    import (feature 13). A file is deleted with its last image.
54. **Images are served by one small endpoint**, `/api/v1/duskreader/images/{id}`, which only gives
    the signed-in user's own images (others answer "not found"). GraphQL can't carry files, and
    uploads use Suwayomi's existing GraphQL upload, as its backup restore does.
55. **Buttons as on Android**: an image button with the number of images, and a note button once
    there is a note; both open one dialog with the images, chips to pick a scene's chapter, and
    the note. The note saves itself 0.4 s after typing stops and when the dialog closes, as on
    Android. On a PC the quick look shows on hover and keyboard focus instead of while holding,
    and images can also be pasted or dropped. The Android sheet's "Open chapter" button is left
    out, because the chapter card, the scene heading and the Bookmarks page already open it.
56. **The Bookmarks page follows Android's search rules**: chapters with only a note or image are
    listed when the search finds their note or title, or with the "With notes" filter. The count
    next to a series now says "items", since those aren't bookmarks. Suwayomi's own series notes
    aren't searched.


### 6. Saved panels, Images page and editor

57. **The camera is in the reader's top bar.** On a PC a click saves what's on screen, and the
    small arrow (or a right click) lists "Save what's on screen", "Crop and save" and "Save whole
    page". In the phone header the camera opens that list. Android's floating button isn't copied;
    its hold-to-crop is kept for touch.
58. **A page has its own menu** on a right click, or while a finger holds it: "Crop and save" and
    "Save to chapter images", like Android's page actions. Android's cover, share and save-to-device
    actions aren't copied.
59. **"Save what's on screen" is drawn from the page images**, because a browser can't take a
    screenshot. In the continuous vertical and webtoon modes it joins the visible parts of the
    visible pages of the current chapter, scaled to the width of the page in the middle; in the
    other modes it is the visible part of the current page. The reader's overlays and colour filters
    aren't in it. Plain sides are trimmed, as on Android.
60. **A crop can run on into up to 3 loaded pages on each side**, in the continuous vertical and
    webtoon modes only, as on Android. It uses the pages as they are in their files. The image's page
    is the one under the crop's vertical middle, and its offset is how far down that page the middle
    is (0 to 1), as Android stores them.
61. **The crop screen is full screen** and works with the mouse, touch, a pen and the keyboard:
    the arrow keys move the box, Shift and the arrow keys resize it, Alt makes 1 px steps, + and -
    zoom, Enter saves and Escape cancels. The reader's own keys are paused while it is open.
62. **"Save whole page" keeps the original file** (offset 0). A type the server doesn't keep, or a
    file over 30 MB, is saved as a JPEG. Other saved images are JPEGs at quality 0.95. Very large
    crops are scaled down to what every browser can draw (16384 px a side, 16.7 million pixels).
63. **A saved image can be taken back** with Undo in the message that says it was saved.
64. **The Images page lists all images from one query, `duskreaderGallery`**: the entries with
    images, the one with the newest image first, each with its images newest first (the highest id),
    like Android's gallery. With each entry come only the chapters that have an image, so "Open
    chapter" can find the reader's address without another request. It is in the side bar on
    desktop and under More on small screens, after Bookmarks, like Android's "Images" in the menu.
65. **A series' images are a panel of their own**, `SeriesImages` in
    `src/features/duskreader/gallery/components/`, which needs only the series' id and title, like
    Android's Images tab. It is the
    Images tab of the series page. It shares the grid size and the text on images with the
    Images page, and its viewer has "Open chapter", Edit and "Save to device" too.
66. **"All images" or "Albums", the text on images (None, Title, Chapter, Title and chapter), the
    grid sizes and the series sort are kept in the browser**; the series filter and the search are
    not, as on Android. The grid sizes are Android's `ZoomSizes` (8/5/3/2/1 columns, or 12/8/5/3/2
    from 600 px wide; albums 4/3/2/1 or 8/6/4/2), stepped with the Smaller and Larger buttons
    instead of pinching.
67. **The search finds titles, and chapters by number** ("7.5", "ch 7.5", "chapter 7.5"); inside an
    album it finds chapters only. Android compares the written number, so "07.50" finding 7.5 is
    new. Pinned series, the category filter of Android's series picker and adding images from the
    gallery aren't copied yet; a chapter's image button adds them.
68. **"Open chapter" opens the reader at the image's page.** It picks the first chapter with the
    image's number and says "This chapter is no longer in the app" when there is none, as on
    Android. The route state carries the page and offset; Suwayomi's `useReaderSetPagesState`
    starts the first chapter at that page and then replaces the route state without them, so a
    reload or a later chapter resumes as usual and reading progress isn't changed beforehand. In
    the continuous modes the offset point of the page is then scrolled to the middle of the screen
    once the page is loaded, but never so far that the top of the page comes below the top of the
    screen (Android's `WebtoonViewer`); paged modes only open the page. A chapter's images dialog
    offers "Open chapter" too, for images that have a page.
69. **"Save to device" downloads the file as it is**; once edited, it downloads what the edit shows,
    as a JPEG when the file is one and as a PNG otherwise, named "Series - chapter - id", like
    Android.
70. **The editor shows the whole image with a crop box**, stored as the crop and flip columns of
    the image (the file is never changed). The pointer drags the box or its edges; the arrow keys
    move it, and Shift with the arrow keys moves the right or bottom edge, in steps of 1 % of the
    image, with a box of at least 2 %. Every drag and every key release is one undo step; Ctrl+Z
    and Ctrl+Shift+Z (or Ctrl+Y) undo and redo. Edges within 1 px of the image's edge snap to it.
    "Original" goes back to the whole, unflipped image as one undo step.
71. **"Trim borders" is Android's `findContent`** (1 speck in 200 allowed, colours within 24), run
    on a copy of at most 1.5 million pixels. When it would leave nothing it says "No borders to
    trim" instead.
72. **No new tables or server settings**: the images, pages, offsets, crops and flips use the
    `duskreader_chapter_image` table of feature 5. `duskreaderGallery` is in our
    `DuskreaderSavedQuery`, so the GraphQL schema file needs no change.
73. **Suwayomi files changed for this feature** (each change marked `Duskreader`):
    - `src/App.tsx`, `src/base/AppRoute.constants.ts`: the `/images` route.
    - `src/features/navigation-bar/NavigationBar.constants.ts`: the "Images" menu item.
    - `src/features/reader/screens/Reader.tsx`: mounts the crop screen, the page menu and the
      scroll to a saved image's offset, so they live and close with the reader.
    - `src/features/reader/overlay/navigation/desktop/components/ReaderNavBarDesktopActions.tsx`
      and `src/features/reader/overlay/mobile/ReaderOverlayHeaderMobile.tsx`: the camera.
    - `src/features/reader/viewer/components/ReaderPage.tsx`: tells us which image shows which
      page, the only place that knows it in every reading mode.
    - `src/features/reader/viewer/hooks/useReaderSetPagesState.ts`: starts at a saved image's page
      once.
    
    - `src/i18n/locales/en.po`: the new strings.
74. **The image viewer and the editor name their dialog by their title alone.** MUI gives a dialog's
    title the dialog's `aria-labelledby` id, so the dialog was named by the whole title bar ("2 of
    3", Close); the title bar now has its own id.

### 7. Collections

75. **Stored like the Android app's `collection.sq`, but for each user**: `duskreader_collection`
    (id, user, name, order) and `duskreader_collection_item` (collection, user, series, chapter
    number, scene, order), created by our start-up code like the other tables and removed with
    their collection, user or series. Names are unique for each user ignoring case and spaces
    around them, at most 100 characters; the unique index only catches the exact same name, the
    repository checks the rest. Two users may use the same name.
76. **Only bookmarks can be in a collection**: adding something without a type bookmarks it with
    the last used type, as a click on its bookmark button would, but without changing the last
    used type. A bookmark that loses its last type leaves all the user's collections. Deleting a
    type takes out scenes left without a bookmark, while chapters stay, because they keep
    Suwayomi's bookmark.
77. **A chapter whose Suwayomi bookmark was removed elsewhere** (with no type) stays in its
    collections but isn't shown, like on Android. Reordering the shown items keeps hidden items
    where they were, and the item counts only count what is shown.
78. **The collections are in the bookmark menu**, under the types, rather than in the types dialog
    as on Android, because on the PC the menu is where types are picked. The menu reads the
    collections only when it opens, not for every chapter card. The Android double-tap and
    multi-select editing aren't copied.
79. **Reordering works by drag and by buttons**: a drag handle (dnd-kit, with Suwayomi's own
    sensors, as in its category settings) and Move up / Move down buttons for the keyboard. The
    focus stays on the button, or moves to the other one at an end of the list, and a hidden live
    note says "… moved to place N of M". A reorder shows at once and is put back if the server
    refuses it.
80. **The Collections pages are under `/bookmarks/collections`**, reached from a button next to
    "Types" on the Bookmarks page, so the side bar doesn't get another item. An item's title opens
    the reader when the source has the chapter, otherwise its images and notes. Android's hiding
    of private categories' series in collections comes with the private categories feature.
81. **Suwayomi files changed for this feature** (each change marked `Duskreader`):
    - `server/.../graphql/server/TachideskGraphQLSchema.kt`: registers `DuskreaderCollectionQuery`
      and `DuskreaderCollectionMutation` (4 lines).
    - `src/App.tsx`, `src/base/AppRoute.constants.ts`: the `/bookmarks/collections` and
      `/bookmarks/collections/:id` routes.
    - `src/i18n/locales/en.po`: the new strings.

### 8. Similar series

82. **Later features' PornhwaDB requests go through the first version's client.**
    `PornhwaDbClient.execute` became `internal` and gained optional parameters (method, body,
    another OkHttp client, what a 401 or 403 means) whose defaults keep every first-version
    request exactly as it was. The new requests live in their own file
    (`PornhwaDbFeatureRequests.kt`), so the key header, the 90-a-minute limit, the rate gate
    (X-RateLimit headers and 429), offline handling and 401 answers are the same code for every
    request. `ErrorDto` also reads `details` (any JSON shape, so an answer with another shape
    still decodes), for the permission names of feature 9.
83. **Its own status type**: `PornhwaDbRequestStatus` (OK, NO_API_KEY, KEY_REJECTED, NO_MATCH,
    OFFLINE, RATE_LIMITED, and PERMISSION_MISSING and NOT_ALLOWED for feature 9) and a separate
    `PornhwaDbLibraryException`, so the first version's exhaustive `when`s over
    `PornhwaDbException` and its series status need no change. A catalogue 401 or 403 is still a
    rejected key. The web side has one shared message component for these statuses
    (`src/features/duskreader/pornhwadb-status/`).
84. **Like the Android app's `GetSimilarSeries`**: up to 30 series from
    `/api/v1/pornhwa/{id}/similar`, without the series itself (PornhwaDB can list it) and without
    repeats. Each says what it has in common: the same author, or else the same artist, and the
    number of shared tags. Nothing is stored; the list is asked for when it is first shown and
    kept while the page is open.
85. **A similar series in the library opens its entry, any other one searches all sources for
    its title**, as on Android. An entry is found by the series it is matched with, or, for an
    entry never opened (so not matched yet), by the same title ignoring case, punctuation and
    bracketed notes such as "(Uncensored)". An entry whose match the user removed isn't found by
    its title. Only the user's own library counts.
86. **Self-contained, for the Similar tab of the series page**:
    `src/features/duskreader/similar/components/DuskreaderSimilarPanel.tsx` needs only the manga
    id, finds the match itself (the PornhwaDB section's query, from the cache) and works at full
    width and at 390 px. It needs only the "Catalogue: read" permission, so the
    key guide in the settings is unchanged.
87. **The stand-in** has a new series, 108 "Clocktower Lanes", that isn't in the browser test's
    library, and a `rejected` mode (every API request answers 401), both in their own modules
    (`pc-features-routes.mjs`, `similar-routes.mjs`) that `server.mjs` calls from a few marked
    lines. The browser checks are in `tests/e2e/pc-similar.mjs`.
88. **Suwayomi files changed for this feature** (each change marked `Duskreader`):
    - `server/.../graphql/server/TachideskGraphQLSchema.kt`: registers `PornhwaDbSimilarQuery`
      (2 lines).
    
    - `src/i18n/locales/en.po`: the new strings.

### 9. Ratings and reviews

89. **Like the Android app's `GetSeriesOpinion`, `SetSeriesOpinion` and `GetSeriesReviews`**: the
    rating (0.5 to 5 in half stars), the favourite and the library status are read from PornhwaDB
    each time the dialog opens, because they can also be changed on the website; nothing is
    stored here. A series has to be in the PornhwaDB library to be rated, so one that isn't
    offers Reading, Completed or Plan to read first. Series added from here are private on the
    profile (Android has a setting for it; this version has none yet). A rating that a moderator
    still has to accept is shown with a note. Reviews are read 20 at a time, the newest first,
    and written only on the website.
90. **Changes need the `MANAGE_SETTINGS` permission.** The key is the server's, and saving it
    (`setPornhwaDbApiKey`) already needs `MANAGE_SETTINGS`; ratings, favourites and library
    additions go to the account of whoever owns that key, for every user of the server. So the
    three mutations (`ratePornhwaDbSeries`, `setPornhwaDbSeriesFavorite`,
    `addPornhwaDbSeriesToLibrary`) carry `@RequirePermissions(UserPermission.MANAGE_SETTINGS)`,
    the same check as the key, and the opinion query returns `canChange` so the dialog disables
    the controls and says why. Checked against Suwayomi's user model: `MANAGE_SETTINGS` is not
    in `UserPermission.defaultPermissions`, and with the auth modes NONE, BASIC_AUTH and
    SIMPLE_LOGIN every request is `UserType.Admin`, so a single-user server can always rate; only
    UI_LOGIN users without the permission cannot. Reading the opinion and the reviews needs only
    a signed-in user, so those users do see the key owner's rating and favourite; that is the
    same account whose matches and characters everyone already sees, and it is stated under
    Privacy in the settings.
91. **Permissions are told apart from a rejected key.** A 403 on a library request is
    `PERMISSION_MISSING` with the scope PornhwaDB names in `details.requiredScope`
    (`library:read` or `library:write`), or `NOT_ALLOWED` for a refused change that isn't about
    the scope (such as a new account that can't rate yet). A 401, or a 403 on the catalogue, is
    still a rejected key, so the first version behaves as before. A key with only "Catalogue:
    read" keeps characters, scenes, similar series and reviews working; "Rate and reviews" names
    the missing permission and links to the settings, whose key guide now lists what each
    permission is for. A refused change is taken back in the dialog.
92. **Changes have their own request limit**: at most 28 a minute, through a second OkHttp
    client built from the shared one (so the 90-a-minute limit still counts them), like the
    Android app's trackingClient. A rating is sent 0.6 s after the last star change, so moving
    along the stars with the arrow keys sends only the last one.
93. **Self-contained button, for the new series page layout**:
    `src/features/duskreader/opinion/components/DuskreaderOpinionButton.tsx` needs only the manga
    id, renders nothing without a match and opens its own dialog
    (`PornhwaDbOpinionDialog.tsx`). `PornhwaDbSection.tsx` shows it
    below the characters.
94. **The stand-in** has a made-up user library (Harbor Lights in it, rated 4 and a favourite;
    Moonlit Workshop not in it), 27 made-up reviews, three more made-up keys with fewer
    permissions or a new account, and `/__standin/reset` and `/__standin/moderation/on|off`, all
    in `opinion-routes.mjs`, added to the feature list in `pc-features-routes.mjs`; `server.mjs`
    is unchanged. The browser checks are in `tests/e2e/pc-opinion.mjs`; they rate by clicking on
    the stars with the mouse (the left half of a star for half a star), because a click on MUI's
    hidden radio buttons lands on the wrong half, and with the arrow keys.
95. **Suwayomi files changed for this feature** (each change marked `Duskreader`):
    - `server/.../graphql/server/TachideskGraphQLSchema.kt`: registers `PornhwaDbOpinionQuery`
      and `PornhwaDbOpinionMutation` (4 lines).
    - `src/i18n/locales/en.po`: the new strings.

### 10. Gallery tab

96. **10. Gallery tab: done elsewhere, not built here.**

### 11. Reading statistics

97. **Counted like the Android app's `GetReadingHighlights`**: chapters marked as read, the same
    chapter of several scanlators once; tags are the sources' genres, artists the sources' artists
    (or authors, when a source has no artist), characters those with a PornhwaDB scene in a read
    chapter, at most 10 each, most chapters first (ties by name). Names differing only in
    capitals, spaces, hyphens or underscores count together, shown in the spelling most entries
    use; on a tie, the spelling with the most read chapters, then the first in code point order
    ("Drama" before "drama"), so the result doesn't depend on the order of the entries (Android's
    does).
98. **Periods use Suwayomi's `last_read_at`**, the last time a chapter was opened, like Android's one
    history row per chapter: a chapter counts in the month and year it was last opened; one only
    marked as read counts for all time. The browser sends the starts of its month and year,
    because the server doesn't know the user's time zone.
99. **Worked out on the server for each user, from stored data only**: no request to PornhwaDB, no
    table of our own and no new setting. Hidden entries (private categories) can be passed to
    `ReadingStatistics.compute` once that feature exists.
100. **The Statistics page is a main menu page** (`/statistics`, in the side bar on desktop and under
    More in a small window, after Images): `src/features/duskreader/statistics/screens/Statistics.tsx`.
    It shows one list at a time in tabs (Tags, Characters, Artists) under a period switch (This
    month, This year, All time), both kept in the address (`?period=month&list=characters`). A tag
    or artist opens the library search for it (Suwayomi has no `genre:` search); a character opens
    its series. Characters are rows like the others, not Android's horizontal strip, so they work
    with the keyboard and at 390 px.
101. **The browser checks** are in `tests/e2e/pc-statistics.mjs` and run last, because they set a
    known read state. They write made-up `details.json` files (genres, author, artist) into the
    local source folders of two test series in the test's own data folder, and put the read state
    of every chapter back at the end (the `details.json` files are removed, but the genres already
    read into the database stay until the series is refreshed).
102. **Suwayomi files changed for this feature** (each change marked `Duskreader`):
     - `server/.../graphql/server/TachideskGraphQLSchema.kt`: registers
       `DuskreaderStatisticsQuery` (2 lines).
     - `src/App.tsx`, `src/base/AppRoute.constants.ts`: the `/statistics` route.
     - `src/features/navigation-bar/NavigationBar.constants.ts`: the Statistics menu item and its
       two icons.
     - `src/i18n/locales/en.po`: the new strings.

### 12. Upload to PornhwaDB

103. **Uploads run on the server, one per user, and go to the key's account.** Finding the matches
     and uploading are a coroutine per user (`duskreader/upload/PornhwaDbUploadJob.kt`,
     `PornhwaDbUploads.of(userId)`), so they go on with the browser closed; the page asks for the
     state once a second while one runs. The key is the server's, so, as for ratings (decision 88),
     every mutation needs `MANAGE_SETTINGS`, and the chapters read are only sent for users who have
     it. Users without it see the page but can't start anything.
104. **The same rules as the Android app's `SyncReadingProgress` and `LibrarySync`**: chapter
     numbers are cut to whole numbers; "Read so far" adds a series as reading (private when "Keep
     new entries private" is on, the default) or moves its chapter forward, never back, and turns
     plan to read and on hold into reading; "Completed" sends the last chapter (or PornhwaDB's, if
     higher). A series starts at "Read so far" when that sends something, otherwise at "None";
     series with nothing to send are left out. Entries count when any of their categories is
     ticked (an entry without a category is in the default one); only entries with a read chapter
     count. Stored matches are used first; the others are matched by title like the series page,
     and "Find series" in the review corrects or adds a match, stored as on the series page.
     Several entries of one series are uploaded once.
105. **Nothing is changed on PornhwaDB until the user uploads or turns on "Send chapters you read"**
     (off by default). "Find matches" first reads the user's PornhwaDB library (so a key without
     "Library: read" stops before any title is sent), then searches the titles of entries that
     were never matched. Marking a chapter as read with the setting off makes no request at all;
     a server test (`PornhwaDbUploadGraphQLTest.readingAChapterWithSendingOffSendsNoRequestToPornhwaDb`)
     checks that the stand-in is never asked.
106. **Changes are paced by the job at 28 a minute** (`PornhwaDbWritePacer`), under PornhwaDB's 30,
     so the OkHttp limiter of decision 92 never has to wait inside a request, where the one-minute
     call timeout could end it. Each change is tried up to 5 times, waiting `Retry-After` after a
     429 or 10 s when PornhwaDB can't be reached; a wait over a minute is shown ("Upload limit
     reached. Continues by itself at …"). A change that still fails counts as failed and the rest
     go on; a rejected key or a missing "Library: write" stops the upload at once with the counts so
     far. Finding stops as offline after 3 entries in a row couldn't be matched because PornhwaDB
     couldn't be reached.
107. **The review isn't kept over a restart.** Only the end of the last upload is stored (table
     `duskreader_pornhwadb_upload_run`); an upload or review that was running when the server
     stopped is shown as "The upload stopped because the server was stopped", like Android after
     the app is closed.
108. **Sending after reading hooks Suwayomi's GraphQL chapter mutation** (`updateChapter` and
     `updateChapters`, which the web reader uses on a chapter's last page and the chapter list for
     "Mark as read"): once per call, in the background, the highest chapter read per matched
     entry; a failure is only logged. Suwayomi's older REST chapter endpoints aren't hooked.
109. **New settings**, per user in `duskreader_user_setting`: `pornhwadb.sendReadChapters` (default
     off), `pornhwadb.keepNewEntriesPrivate` (default on) and `pornhwadb.uploadExcludedCategories`
     (the unticked category ids). **New table** `duskreader_pornhwadb_upload_run` (user, phase,
     counts, status, missing permission, time), created in `DuskreaderDatabase.createTables()`.
     No private categories exist yet; when they do, their entries are to be left out in
     `PornhwaDbUploadRepository.startedEntries`.
110. **A menu page, not a series-page tab**: `src/features/duskreader/upload/screens/PornhwaDbUpload.tsx`
     at `/settings/pornhwadb/upload`, reached from Settings → PornhwaDB through
     `upload/components/PornhwaDbUploadSettingsLink.tsx` (one import and one line in
     `PornhwaDbSettings.tsx`). Nothing of it shows on the series page. The review reuses the first
     version's "Find series" dialog through a new optional `pickSeries` prop.
111. **GraphQL**: queries `pornhwaDbUploadSettings` and `pornhwaDbUpload`; mutations
     `setPornhwaDbUploadSettings`, `startPornhwaDbUploadMatching`, `choosePornhwaDbUpload`,
     `matchPornhwaDbUploadEntries`, `startPornhwaDbUpload`, `cancelPornhwaDbUpload` and
     `resetPornhwaDbUpload`. The stand-in's `tracking-routes.mjs` answers `/me/tracking` (paged,
     `ids=`) and `PUT /me/tracking/{id}` with PornhwaDB's 30 changes a minute, sharing feature 9's
     made-up library. The browser checks are in `tests/e2e/pc-upload.mjs` (screenshots 101 to 110)
     and run before the statistics checks; they put the read state back at the end.
112. **Suwayomi files changed for this feature** (each change marked `Duskreader`):
     - `server/.../graphql/mutations/ChapterMutation.kt`: one import and one line at the end of
       `updateChapters`, calling `PornhwaDbReadingSync.chaptersRead` when chapters were marked read.
     - `server/.../graphql/server/TachideskGraphQLSchema.kt`: registers `PornhwaDbUploadQuery` and
       `PornhwaDbUploadMutation` (4 lines).
     - `src/App.tsx`, `src/base/AppRoute.constants.ts`: the `/settings/pornhwadb/upload` route.
     - `src/i18n/locales/en.po`: the new strings.

### 13. Import an Android backup

113. **Duskreader's own import next to Suwayomi's restore.** One mutation, `importDuskreaderBackup`, reads the same
     `.tachibk` file with our own proto classes (`duskreader/backup/DuskreaderBackupModels.kt`) that declare only the
     Duskreader fields (7100 and 7101 on `Backup` and `BackupManga`, with the Android field numbers checked against
     `eu.kanade.tachiyomi.data.backup.models`), so Suwayomi's backup code stays untouched and Suwayomi's restore skips
     them. Gzipped and plain files are read (at most 512 MB unpacked). A file that isn't a backup is refused before
     anything changes. Series that aren't on the server are added by running Suwayomi's own restore of the same file
     first (`ProtoBackupImport.restoreLegacy`, library, categories, chapters, tracking and history only), an option
     ticked by default like the Android restore, which always adds entries; without it they are skipped and listed.
114. **Only adds, like the Android restore.** Entries are found by source and url, chapters by their number rounded to
     four decimals, bookmark types by name, images by series and file name. Bookmarks get the backup's types added to
     the ones they have, notes are added only where there is none (another note is kept), an image only once per
     series and file name, a PornhwaDB match only where the series has no row (a match the user removed stays
     removed), collections are found by name or created at the end, with new items after their own. Nothing is
     deleted or overwritten, so importing twice is safe; the server test imports twice and compares every row. Names
     are compared ignoring case, as everywhere on the PC. Android's "has gallery" flag isn't imported.
115. **Only bookmarked items go into collections**, so the import never bookmarks anything with the type used last, as
     adding to a collection by hand would.
116. **Images are used from a folder the admin chooses**, such as a copy of the Android "images" folder, instead of
     being copied: the setting makes it the images folder, new images go there, and images in folders chosen before
     (the last 10) and in the default folder still show. No file is moved. A file is only used when its name is one
     the store would give (no slashes, no `..`, no drive letters), it has an image extension and image bytes, is at
     most 30 MB and lies right in the folder; a link that leads out of the folder is refused and never served. An
     image whose file is missing is reported and added by a later import, rather than shown broken.
117. **The images folder is a server setting in our own preference store** (`duskreader_server` in the data folder,
     keys `imagesFolder` and `earlierImagesFolders`; not in `server.conf` or Suwayomi's backups). Only users with
     `MANAGE_SETTINGS` may set it; it must be an absolute path to an existing, readable folder and is never created,
     so a typo makes no folders. An empty path goes back to the default. **No new tables.**
118. **A menu page, not a series-page tab**: `src/features/duskreader/backupimport/screens/DuskreaderImport.tsx` at
     `/settings/duskreader-import`, linked in the Settings menu as "Import from Android" after Backup. GraphQL: query
     `duskreaderImagesFolder`, mutations `importDuskreaderBackup` and `setDuskreaderImagesFolder`. The browser checks
     are in `tests/e2e/pc-import.mjs` (screenshots 111 to 114), run after the upload checks and before statistics.
119. **Suwayomi files changed for this feature** (each change marked `Duskreader`):
     - `server/.../graphql/server/TachideskGraphQLSchema.kt`: registers `DuskreaderImportQuery` and
       `DuskreaderImportMutation` (4 lines).
     - `src/App.tsx`, `src/base/AppRoute.constants.ts`: the `/settings/duskreader-import` route.
     - `src/features/settings/screens/Settings.tsx`: the icon import and the "Import from Android" menu item.
     - `src/i18n/locales/en.po`: the new strings.
     Our own `duskreader/saved/ImageStore.kt` changed too (the chosen folder, the search in earlier folders, the check
     that a file lies in its folder, and `existingImageStatus`).

### 14. Update from inside the app

120. **Releases come from GitHub's REST API** (`/repos/duskreader/duskreader-pc/releases`, 30 per page, no
     account), not the Android app's GitLab. Drafts, pre-releases and tags that aren't versions are never offered;
     every release newer than the running one adds its notes to "What's new". The address can be changed with
     `duskreader.update.baseUrl` (or `DUSKREADER_UPDATE_BASE_URL`) for the fake release server in
     `tools/fake-release/`. The server tests use a fake release server inside the test JVM and point the setting at a
     closed local port, and the browser test points the test server at `tools/fake-release` (one marked line in
     `tests/e2e/environment.mjs`, needed because the server's own daily check starts 30 s after start-up), so no
     test asks GitHub for our releases.
121. **Versions follow the Android rules** (strip `v`, compare the numbers, missing parts are 0), and a `-suffix`
     sorts before the plain version. The running version is `duskreader/version.txt` in the jar (`0.1.0` for now);
     the release workflow refuses a tag that doesn't match it.
122. **A release has `DuskreaderPC-windows-<version>.zip` and `SHA256SUMS.txt`.** The workflow makes them for `v*`
     tags and creates a **draft** release (`gh release create --draft`); it never publishes. The owner writes the
     notes and presses Publish; until then the app sees nothing. A release without both files is shown, with a link
     to its page, but can't be downloaded from the app. `Build-DuskreaderPC.ps1 -Zip` makes the same two files
     locally.
123. **The SHA-256 is checked before anything is unpacked**, while downloading into `<zip>.part`; a mismatch deletes
     the download. It is checked again right before installing. It protects against broken or swapped downloads,
     not against someone who controls the GitHub repository, since the checksum comes from the same release;
     signing releases would be the next step. Downloads must be https (plain http only when the base address was
     changed), at most 600 MB, may not redirect between http and https, and unpack to at most 1.5 GB and 20 000
     files, every entry inside its folder (no `..`, absolute paths or drive letters). The package must hold the jar,
     both scripts, `webUI/index.html` and a `version.txt` with the release's version.
124. **Nothing happens without a click.** The automatic check is on by default, runs once a day (first 30 s after
     start), only checks, and tells admins with a notice on any page but About ("Later" hides it for a day in that
     browser, "Skip this version" hides that version for the server). Downloading is one click; installing is a
     second click, "Install and restart", behind a confirmation dialog, and the server only installs a download in
     the READY state. "Check now" asks at most once a minute and not at all while GitHub limits requests.
125. **Only admins (the ADMIN role) see releases and can update**, whatever other permissions a user has; others
     only see the version. With Suwayomi's "no login" mode every visitor is admin, as for the other settings.
126. **The data folder is never touched.** Everything the update writes is in `duskreader/update` inside the data
     folder (the zip, the unpacked package, `ready.json`, and at install time the updater's copy, its log and
     `result.json`); a checked download survives a restart and a newer release replaces it. The updater script gets
     the data folder only to check that it isn't inside the app folder and to start the app with it again.
127. **Installing hands over to `Update-DuskreaderPC.ps1`**, the new version's copy, run from the update folder,
     then the server exits 2 s later. The script checks everything first, waits for the server to stop and the jar to
     be free, moves only the package's own top-level items into `previous-version` inside the app folder, copies the
     new ones in and starts the app with the same data folder and port. On a failure it puts the moved items back and
     removes only what it copied, so an item that could not be moved (an open file) is never deleted, then starts
     the old version (`rolled-back`). Other files in the app folder stay. Its result shows in About after the
     restart. Its parameters are a contract, because an old server starts the new version's copy. **It could not be
     run here** (no PowerShell in the cloud); README.md has a recipe for trying it on Windows.
128. **Only a packaged copy on Windows can replace itself**: started by `Start-DuskreaderPC.ps1` (which passes
     `duskreader.appDir`), running that folder's own jar, with the data folder outside it. Anything else (the browser
     test's Linux server included) can still check and show what's new, with "Install and restart" disabled and the
     reason shown.
129. **Suwayomi's own server update notice is replaced by ours** in `App.tsx`: `<ServerUpdateChecker />` tells about
     new **Suwayomi** server releases and links to their download, which Duskreader users must not install over
     Duskreader for PC (it would drop our server code). `<DuskreaderUpdateNotifier />` takes its place. Suwayomi's
     About page and `<WebUIUpdateChecker />` still ask the server to check Suwayomi's releases on GitHub (`About.tsx`,
     not changed); hiding them is left for later. `tests/e2e/pc-update.mjs` answers those two queries itself on its
     pages, so the update checks don't make the test server ask GitHub; the earlier browser groups still let them
     through, as before this feature.
130. **Not a series-page tab or a menu page**: `src/features/duskreader/updates/components/DuskreaderUpdatesSection.tsx`
     is a block in Settings → About (hooked into our `DuskreaderAboutSection.tsx`), and
     `DuskreaderUpdateNotifier.tsx` is app-wide. GraphQL: query `duskreaderUpdate`, mutations
     `checkDuskreaderUpdate`, `setDuskreaderUpdateSettings`, `downloadDuskreaderUpdate`, `discardDuskreaderUpdate`,
     `installDuskreaderUpdate`. **No new tables**; settings in our own preference store `duskreader_update`
     (`autoCheck`, `skippedVersion`, `lastCheckAt`, `lastReleases`), the browser's `Duskreader::update::remindAfter`
     (Later), and the Java properties `duskreader.update.baseUrl` and `duskreader.appDir`. The browser checks are in
     `tests/e2e/pc-update.mjs` (screenshots 115 to 127), run last; they never click Install.
131. **Suwayomi files changed for this feature** (each change marked `Duskreader`):
     - `server/.../graphql/server/TachideskGraphQLSchema.kt`: registers `DuskreaderUpdateQuery` and
       `DuskreaderUpdateMutation` (4 lines).
     - `server/.../server/ServerSetup.kt`: `DuskreaderUpdates.start()` after the sync task, for the daily check (an
       import and a call). The server tests don't run it.
     - `src/App.tsx`: `<ServerUpdateChecker />` and its import replaced by `<DuskreaderUpdateNotifier />` (see 127).
     - `src/i18n/locales/en.po`: the new strings.
     Our own files changed too: `branding/DuskreaderAboutSection.tsx` (the hook-in), the Windows scripts, the
     package README and the workflow (the `release` job), `tests/e2e/environment.mjs` (one line) and
     `tests/e2e/pc-features.mjs` (an import and a call).

### 15. Sync between phone and PC

132. **Design first, waiting for approval.** The design is in `docs/SYNC.md`. Nothing of it is built, and
    the Android app isn't changed, until the owner approves it and answers its open questions.


### 15. Phone sync (PC side)

133. **Approved as proposed, and the PC side is built**: the tables, change tracking, pairing, devices, the JSON sync
     API, the HTTPS listener and the GraphQL for the settings page, with server tests. The settings page and its
     browser test come next; the Android side comes after that, on its own branch. The answers used: (1) HTTPS in the
     first version, on its own port with a certificate the server makes and the fingerprint in the QR code, plain HTTP
     only behind "Allow unencrypted sync" and only from private addresses; (2) read always wins; (3) the other version
     of a note is kept inside it; (4) removing from the library carries over; (5) without login, pairing only from the
     PC itself; (6) images on Wi-Fi only (the phone's choice); (7) progress only within one source; (8) bookmark types
     and PornhwaDB matches are shared by all PC users, so a phone's new type shows for everyone; (9) the phone syncs
     every 6 hours and after each chapter; the PC only answers.
134. **Changes are found by comparing, then numbered.** Before every pull and push the PC reads what the user has now
     of every kind and compares it, by a hash of each value, with what was last synced (`duskreader_sync_record`); each
     difference gets the next change number, and a record that is gone becomes a tombstone. So changes made by any
     path (Suwayomi's own mutations, the backup import, the REST API) are found without touching that code. The time
     of a change comes from the data where it has one (Suwayomi's `last_modified_at` of library entries, chapters and
     categories; an entry's for its categories), and for our own data from a note our repositories leave when they
     change something (`SyncTouches`, one line in each repository method, kept in memory); otherwise it is the time of
     the scan. This differs slightly from SYNC.md ("our repositories write a record row"): the repositories only note
     the time, so no change number is given out in the middle of another transaction, and numbers are always handed
     out one at a time, in order, under one lock, so a pull never sees a number before the ones below it. After a
     restart the notes are gone and the scan's time is used.
135. **Tombstones are kept a year**, then deleted; a phone whose cursor is older than the newest deleted one (or newer
     than any change, as after restoring the PC from a backup) gets `full: true` and everything from the start, to
     merge. Progress is never a tombstone: a chapter the source dropped keeps its record. The user's last change number
     is kept apart too (`sync.lastChange`), so pruning the newest record doesn't look like a restored PC.
136. **Records are told apart by a key**: SHA-256 of the kind, the entry's source and url, and the kind's id fields
     (names in lower case, chapter numbers rounded to 4 decimals without trailing zeros, scene ids), so a pushed record
     finds the PC's whatever the case or `7.1` versus `7.0999999`. Values are hashed as JSON with sorted keys and plain
     numbers (`2` and `2.0` are one value). A match's stored characters and scenes travel along but only "has
     details" counts as a change, so refreshing them adds no sync traffic. Source ids are strings on the wire (64-bit).
137. **Pull and push.** A pull returns the records after the phone's cursor, leaving out those whose last change came
     from that phone; the cursor it gives is the last change when nothing more is left, so the phone stores the records
     first and only then the cursor. A push is applied in one transaction, oldest kind first (bookmark types, library,
     categories, entries in categories, progress, bookmarks, notes, collections, collection items, images, matches), each
     record in a savepoint, so one bad record is refused with a reason (`bad-id`, `no-entry`, `bad-crop`...) and the rest
     go in. The answer lists what the PC merged differently, and moves the phone's cursor on only when nothing but this
     push happened since its pull. A record pushed twice changes nothing (the test pushes a batch again and compares
     every change number). Phone times are corrected by `serverTime - clientTime` and never lie in the future.
138. **The rules** (`sync/SyncRules.kt`, pure, the same on both sides) follow SYNC.md's table; ties go to the PC so both
     sides decide the same way. A removal of a bookmark, a bookmark type, an entry in a category or a collection item
     wins only over an older add. A category deleted on one side comes back when the other side added an entry to it
     after the deletion. A note changed on both sides since the phone's version (`base`) keeps the older text below the
     newer under "Other version (Phone, 2 Jan 2027 21:14):" in the PC's time zone, stamped 1 ms after the newer one so
     it wins later; a text that already holds the other one isn't merged again. A read chapter keeps Suwayomi's own last
     page; sync only shows it as 0. The favourite type can't be deleted. `tests/sync/rule-cases.json` (36 cases, every
     kind) is read by `DuskreaderSyncRuleCasesTest` and is meant for the Android tests too.
139. **What is synced**: the library entries and their date added, the user's own categories (not Suwayomi's hidden
     Default) and their order, which entries are in which, progress of the chapters of library entries that were read
     or opened, bookmark types, bookmarks, notes, collections with their order and items, images whose file is there
     (each gets a sync id and the SHA-256 of its file at its first sync) and the PornhwaDB matches of library entries.
     The PC has no private categories yet; when it has, their entries must be left out in `SyncScanner`.
140. **An entry only on the phone** is created by source, url and title, like a backup restore (not initialized, with
     or without its source), and is in the library only if the library record says so. Bookmarks, notes, images and
     collection items show at once. Progress for a chapter the PC doesn't list waits in `duskreader_sync_pending` and is
     applied at the next round once the chapter is there (by url, or else to every chapter with the number); it is
     dropped after a year. The status lists the pending count and the "Sources to install" (sources of library entries
     that aren't installed).
141. **Images by hash, on demand.** A pushed image whose file the user's PC copy doesn't have waits in the pending table
     and is listed in `needFiles`; the phone PUTs the file, which must match the hash, be at most 30 MB and start with
     image bytes (checked before it is stored), and which is refused unless an image record waits for it, so no stray
     files are kept. Files are only found among the user's own images, so a phone can't get another user's file by
     naming its hash; two images of one user with the same file share it.
142. **Pairing and tokens.** Codes are 8 characters without 0, O, 1, I and L, valid 10 minutes, once, stored as a bcrypt
     hash like Suwayomi's one-time codes; a new code stops the user's earlier unused ones, and used or expired codes say
     so. After 10 wrong codes in a minute the server waits a minute. The device token is 32 random bytes; only its
     SHA-256 is kept, so a lookup is one query. Unpairing sets `revoked_at`, which stops the token at once. With
     Suwayomi's login off, only a request from the PC itself (a loopback address or one of the PC's own addresses) may
     make a code; behind a reverse proxy on the same PC every request looks local, which the owner should keep in mind.
     The sync paths skip Suwayomi's login (one marked line in `JavalinSetup.kt`), since phones sign in with their token
     in every login mode.
143. **Our own small HTTPS server**, not a second connector on Suwayomi's: a Javalin instance with one TLS connector on
     the sync port (4591 by default) and the same address the server listens on, serving only
     `/api/v1/duskreader/sync/*`, started at start-up and whenever sync is turned on, stopped when it is turned off. Its
     certificate is a self-signed EC P-256 one, made with Bouncy Castle (already a dependency) the first time, valid 20
     years, in `duskreader/sync/certificate.p12` in the data folder with a random password in our preference store; the
     phone pins its SHA-256 fingerprint, so Jetty's SNI host check is off (phones connect by IP address). Plain HTTP goes
     through Suwayomi's own port (`DuskreaderAPI`), and only when "Allow unencrypted sync" is on, from private addresses
     (10/8, 172.16/12, 192.168/16, 100.64/10 for Tailscale, link-local, fc00::/7, this computer) and from phones that
     ticked it when pairing. When the server listens on 127.0.0.1 only, no addresses are offered.
144. **A backup before each phone's first round, and that round only adds and updates** (SYNC.md section 5). Before
     a device's first push is applied, the server writes Suwayomi's own backup of the user (`ProtoBackupExport`, the
     server's backup flags) and a copy of what sync reads of our tables, as sync records in JSON, to
     `duskreader/sync-backups/` in the data folder (the last 10 of each per user); if that fails, the push is refused
     with `backup-failed` and nothing changes. In that first push deletions are refused with the reason `first-round`
     (the phone drops them), and a pull from cursor 0, or a full merge, carries no tombstones.
145. **New tables**, created in `DuskreaderDatabase.createTables()`: `duskreader_sync_device`,
     `duskreader_sync_pair_code`, `duskreader_sync_record` (the change log and tombstones, with the record's identity as
     JSON), `duskreader_sync_image` (image, sync id, SHA-256) and `duskreader_sync_pending` (progress and images that
     wait). **New settings**, server-wide in `duskreader_server`: `sync.enabled` (off), `sync.httpsPort` (4591),
     `sync.allowUnencrypted` (off), `sync.keystorePassword`; only users who may manage the settings change them. Per
     user in `duskreader_user_setting`: `sync.events` (the last 50 events), `sync.prunedThrough`, `sync.lastChange`.
146. **GraphQL** (all per user): queries `duskreaderSyncStatus` and `duskreaderSyncDevices`; mutations
     `createDuskreaderPairingCode`, `renameDuskreaderDevice`, `unpairDuskreaderDevice` and `setDuskreaderSyncSettings`
     (MANAGE_SETTINGS). **JSON API** at `/api/v1/duskreader/sync/`: `pair`, `pull`, `push`, `unpair`, `images/missing`,
     and `GET`/`PUT images/{sha256}`. Settings → Phone sync will be a menu page (`src/features/duskreader/phonesync/`),
     not a series-page tab.
147. **Suwayomi files changed for this feature** (each change marked `Duskreader`):
     - `server/.../server/JavalinSetup.kt`: an import and one condition, so the sync paths skip Suwayomi's login.
     - `server/.../server/ServerSetup.kt`: an import and `DuskreaderSyncListener.apply()` after the update check, to start
       the HTTPS listener when sync is on. The server tests start it themselves on a free port.
     - `server/.../graphql/server/TachideskGraphQLSchema.kt`: registers `DuskreaderSyncQuery` and `DuskreaderSyncMutation`
       (4 lines).
     Our own files changed too: `DuskreaderAPI.kt` (the plain HTTP routes), `PornhwaDbMatchTable.kt` (the tables),
     and one `SyncTouches` line in each changing method of `BookmarkRepository.kt`, `MemoryRepository.kt`,
     `CollectionRepository.kt` and `PornhwaDbMatchRepository.kt`.
148. **Tests**: `DuskreaderSyncPairingTest` and `DuskreaderSyncDataTest` run the real HTTPS listener on a free port with
     a made-up phone (`FakeSyncPhone`, which pins the certificate) and cover SYNC.md section 6: right, wrong, used and
     expired codes, too many tries, revoked tokens, no-login pairing from another computer, the pinned certificate, plain
     HTTP, pull and push of every kind, the conflict rules, clock correction, tombstones and the full merge after a
     year, a round run again, the first round (backup first, no deletions), two phones, an unknown source with pending progress, bad images, and no user seeing
     another's data. Not tested here: the Android client, the settings page, a real phone on a real network, Postgres
     (the tests use H2), and a restart with the listener on (start-up is not run by the server tests).

### 15. Phone sync (settings page)

149. **Settings → Phone sync is a menu page** (`/settings/phone-sync`, `src/features/duskreader/phonesync/`), listed in
     Settings right after "Import from Android", not a series-page tab. From top to bottom: what sync does and that the
     data goes only between the user's own paired phones and this PC; the login warning when Suwayomi's login is off;
     **Sync** (the on/off switch, whether the HTTPS listener runs or why not, and the HTTPS port); **Pair a phone**;
     **Paired phones**; **This PC** (addresses for phones, the certificate fingerprint, and a note when the server
     listens only on 127.0.0.1); **Unencrypted sync**; **Waiting** (pending changes and "Sources to install", only when
     there are any); **Recent sync events** (the last 50, with Refresh). The on/off switch, the port and "Allow
     unencrypted sync" are disabled for users who may not manage the settings, with a line saying so; any signed-in
     user can pair, rename and unpair their own phones.
150. **The QR code** is drawn in the browser from the server's `qrText` with `qrcode.react` (ISC, no dependencies), on
     white in dark mode too. The page also shows the code, the addresses and the fingerprint (in 4 lines of 8 pairs, to
     compare on a small screen) as text, for typing. A phone that scanned the code knows the fingerprint and pairs at
     once; one that had it typed in shows the fingerprint and pairs only after the user confirms it.
151. **Pairing on the page.** "Pair a phone" makes a code, moves the focus to it, and counts the 10 minutes down each
     second ("Time left: 9:05", `role="timer"`, not read out every second). While a code waits, the page asks the server
     for the status and the devices every 3 seconds; a phone that wasn't listed when the code was made means it paired,
     and the page says so and hides the code. After the time is up the code is struck through and "Make a new code"
     offers a new one (each new code stops the earlier ones on the server). When pairing is only possible from the PC
     itself (no login, another computer), the button is disabled and the page says to open Duskreader on the PC or set
     up a login. Turning sync off hides a shown code.
152. **Asking first.** Unpair asks in a dialog whose focused button is Cancel ("Unpair <name>? It can't sync until it is
     paired again. Nothing it synced is deleted, here or on the phone."). Turning on "Allow unencrypted sync" asks too,
     beside a warning that is always shown above the switch (anyone on the same Wi-Fi could read the data and copy the
     phone's key; only from private addresses, only for phones that allowed it). Turning it off doesn't ask. Rename is a
     small dialog with the server's rules (not empty, at most 100 characters).
153. **Browser test** `tests/e2e/pc-sync.mjs` (`syncChecks`, called last from `pc-features.mjs`, screenshots 128 to
     136): the menu line and the defaults (off, login warning, 127.0.0.1 note); with the keyboard only, in dark mode at
     390 px, the port is set to 4603 (`DR_E2E_SYNC_PORT`), sync turned on and a code made; a made-up phone in Node
     (`node:https`, accepting the PC's own certificate only when its SHA-256 equals the fingerprint read from the page)
     is refused with a wrong code, pairs with the right one typed in lower case with a space, and the page notices; the
     code doesn't work twice; a code is shown as expired once the browser's clock is moved on 10 minutes; the phone
     pulls, pushes a bookmark, a note and an image record for Quiet Garden chapter 2, PUTs a generated PNG that the PC
     asked for, and doesn't get its own note back; the bookmark, note and image show on the series page; the phone's
     last sync and the events show; Rename with the keyboard; Unpair (Cancel first, then Unpair), after which the
     phone's pull gets 401 `unknown-token` and nothing synced is gone; the unencrypted warning and dialog (Cancel keeps
     it off); the "only from this PC" message (the status answer is changed in the browser, since the test browser runs
     on the PC itself); a port held by another program shows the listener's error on the page, and a free port works
     again; and turning sync off stops the listener. At the end the group always sets sync off, unencrypted off and the
     port back to 4591. Logic tests: `tests/webui/phonesync-logic.test.ts`.
154. **Suwayomi files changed for the page** (each change marked `Duskreader: feature 15`):
     - `webui/src/features/settings/screens/Settings.tsx`: an icon import and the "Phone sync" menu line.
     - `webui/src/App.tsx`: the lazy import and the route.
     - `webui/src/base/AppRoute.constants.ts`: the route `/settings/phone-sync`.
     No new tables or settings beyond entry 143. Not tested: a real phone, a second computer on a real network (the
     "only from this PC" message is checked with a changed answer), a user without the permission to manage the
     settings (the server test covers the refusal; the page's disabled controls aren't browser-tested), and real
     home-network or Tailscale addresses in the list (the test server listens on 127.0.0.1, so the list is empty).

## Windows program (0.1.1)

155. **`Duskreader PC.exe` with its own Java.** The download has a `runtime` folder made with `jlink`, so nobody installs
     Java. The exe is a small C# program built with the compiler that comes with Windows. It starts the server without
     a console window, shows a "Starting" window until it answers, and opens the browser instead when the app is
     running already. Quit is in the icon next to the clock. `jpackage` wasn't used because its folder layout doesn't
     fit the updater of 0.1.0, which expects the jar and the scripts at the top of `DuskreaderPC`.
156. **The scripts stay.** 0.1.0 refuses an update without `Start-DuskreaderPC.ps1` and `Update-DuskreaderPC.ps1`, and
     `Start Duskreader PC.bat` shows the log when something goes wrong.
157. **The updater opens in a window of its own** (`UpdateLogic.inNewWindow`), since Java hides the windows of programs
     it starts when it has none itself.
158. **Not signed**, so Windows SmartScreen warns on the first start. The readmes say what to click.
