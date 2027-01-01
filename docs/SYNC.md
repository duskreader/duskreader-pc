> **Approved as proposed** (2 Jan 2027), with every proposed answer to the open questions at the end. The PC side is
> built (DECISIONS 131 to 146), and so is Settings → Phone sync (DECISIONS 147 to 152); the Android side comes next.

# Sync between phone and PC (feature 15)

## 1. Goal and what is synced

Each side keeps its own full copy and works alone; when they can reach each other, they swap what changed. The PC is
the hub: phones sync with the PC, never with each other.

**Synced**

1. **Library entries**: in the library or not, and the date added.
2. **Categories**: their names and order, and which entries are in which category.
3. **Reading progress**: read or not, last page read and when it was last read, for each chapter.
4. **Bookmark types and bookmarks** on chapters and scenes.
5. **Chapter notes.**
6. **Collections** (feature 7): names, order and items.
7. **Saved images**: where each belongs (chapter, page, crop, flip) **and the files**.
8. **PornhwaDB matches** (or "match removed"), with the stored characters and scenes.

**Not synced**

- **Private categories** and every entry in one (the entries Android's `GetHiddenManga` hides), not even their
  progress or bookmarks. The same will hold for the PC's private categories.
- **Settings** of either app: reader, theme, downloads, extensions, sources, trackers.
- **The PornhwaDB API key.** Each device keeps its own, or none.
- Downloads, chapter lists (each side reads them from the source) and statistics.

## 2. Options compared

| Option | Good | Bad |
| --- | --- | --- |
| **A. The phone talks to the PC server directly**, over the home network or the user's VPN (such as Tailscale) | No account or third party; the PC already has the data and a web server | The PC must be on and reachable; needs pairing and care with plain HTTP |
| B. Export and import files | Half built (feature 13 imports Android backups); no network needed | By hand, one way, can't carry deletions; images copied separately |
| C. A shared cloud folder | Works when the PC is off | 18+ data on a third party's servers; a cloud account; two devices writing one file |
| D. SyncYomi (Suwayomi has a client) | Existing code | A third server; knows nothing of bookmarks, notes, scenes, collections or images; Android removed Mihon's sync columns (migration 15) |

**Recommendation: A.** Only there does the data go nowhere but the user's own devices, deletions can be carried, and
the PC server is already running. B (feature 13) stays for moving a whole library once. Suwayomi's SyncYomi and
KOReader sync are left untouched.

## 3. The protocol

### Pairing

1. On the PC, **Settings → Phone sync → Pair a phone** shows an 8-character code (like `K7QM-4XPD`) and a QR code with
   the code, the PC's addresses and its certificate fingerprint. The code works once, for 10 minutes, and is stored
   only as a hash, like Suwayomi's one-time codes (`UserCodeTable`).
   *For now the page shows the code, the addresses and the fingerprint as text, without a QR image: the web UI has no
   QR library and none was added (DECISIONS 148). The server already gives the QR text (`qrText`).*
2. The phone scans the QR code, or takes the address and code typed in. Typed in, the phone has no fingerprint to pin
   yet: it shows the fingerprint of the PC it reached and pairs only after the user confirms it is the one on the page.
3. The phone sends the code and its name. The PC answers once with a device id and a long random **device token**,
   and keeps only a hash of it.
4. The phone keeps the token encrypted with the Android Keystore, as a private preference left out of backups (like
   the PornhwaDB key). No PC password is ever stored on the phone.
5. The token belongs to the PC user who made the code.

**Who may make a code**: any signed-in user, for themselves. With no login (Suwayomi's default, where every visitor
is an admin), only from the PC itself (`localhost`), so nobody else on the Wi-Fi can pair a phone.

### Finding the PC

The QR code lists the PC's home-network addresses and its Tailscale address, if any. The phone tries them in order and
remembers the one that answered; it never scans the network. After an address change, **Update address** rescans the
QR code and keeps the pairing.

### Transport security

- **Recommended: HTTPS with a pinned certificate.** The PC makes its own certificate when sync is turned on and serves
  the sync API over HTTPS on its own port (4591). The QR code carries the certificate's fingerprint and the phone
  accepts only that one, so nobody else can pose as the PC.
- **Over the user's VPN** the traffic is also encrypted by the VPN; HTTPS stays on.
- **Plain HTTP on a home network** is refused unless "Allow unencrypted sync" is ticked on both sides, with a warning
  that anyone on the Wi-Fi could read the data and copy the token. Never to addresses outside private ranges.

### How things are identified

| What | Identified by |
| --- | --- |
| Entry | Source id + url, as in backups. Title and source name travel along for messages. |
| Chapter, for progress | Chapter url within its entry. If no chapter has that url, the chapter number, applied to every chapter with that number (as bookmarks do, DECISIONS 45). |
| Chapter, for saved things | Chapter number rounded to 4 decimals (`normalizeChapterNumber`). |
| Scene | PornhwaDB scene id; 0 is the chapter itself. |
| Bookmark type, collection, category | Name, ignoring case (the PC's rule). Favorite is the empty name. |
| Saved image | A sync id (a UUID made at first sync) and the file's SHA-256 hash. |
| PornhwaDB match | The entry. |

### Change tracking

- **Every synced record has an "updated at" time and a deleted flag.** A deletion is kept as a *tombstone* so the other
  side learns of it. Tombstones are kept a year; a device away longer gets a full merge.
- **The PC numbers every change.** Each device has its own **cursor**, the last number it has seen, so a pull asks only
  for "everything after N". Counting changes, not times, means a wrong clock can't lose a change.
- **Clocks**: each round tells the PC the phone's time, and the PC corrects the phone's times by the difference before
  comparing them.
- **Suwayomi's own data** (library, categories, progress) already gets a `last_modified_at` time from Suwayomi's
  database triggers, which the PC reads instead of changing Suwayomi's code. Deletions there are found by comparing
  with what was last synced.

### A sync round

1. **Pull**: the phone asks for changes after its cursor and applies them with the rules below.
2. **Push**: the phone sends its own changes since the last push. The PC applies them in one transaction and answers
   with the new cursor and anything it merged differently.
3. **Images**: files are sent or fetched in the background (see Images).

Applying a batch twice changes nothing, so a round cut off halfway is run again. The cursor moves only after the
phone has stored what it pulled.

### Conflict rules

| Data | Rule |
| --- | --- |
| In library or not | Newest change wins. The date added is the earliest of the two. |
| Categories | By name; order: newest wins. A rename is a deletion plus a new name with the same entries. A deleted category comes back if the other side added an entry to it later. |
| Entry in a category | Each (entry, category) pair is added or removed; newest change wins. |
| Read | **Read wins**: a chapter read on either side is read (but see open question 2). |
| Last page | The highest; cleared when the chapter is read. |
| Last read time | The latest. |
| Bookmark types | Union by name. A deletion removes the type unless it was made again later. |
| Bookmarks | Each (target, type) pair: a union, where a removal wins only over an older add. |
| Notes | Newest edit wins. If both sides changed it and the texts differ, the older text is kept below the newer under "Other version (Phone, 2 Jan 2027 21:14):". An empty note is a deletion. |
| Collections | Union by name; items like bookmarks; a collection's order is one value, newest wins. Bookmarks are applied first, since items must be bookmarked (feature 7). |
| Saved images | Crop, flip and chapter: newest wins. Deletion wins over edits made before it. |
| PornhwaDB match | Newest wins; "match removed" is a value. Characters and scenes are stored only where there are none, so no PornhwaDB requests are added. |

### Images

- Records and files travel apart: after the records, each side asks which hashes the other lacks and moves only those
  files.
- A received file must match its hash, be at most 30 MB and start with JPEG, PNG, WebP, GIF or AVIF bytes (the PC's
  `ImageStore` checks); anything else is dropped and reported.
- Each side stores files its own way (the PC's images folder; Android's, with its `.nomedia` file). The kept hash means
  a file already imported through feature 13 isn't sent again.
- On the phone, **Download images**: always, on Wi-Fi only (default), or when opened. Uploads use Wi-Fi only unless
  mobile data is allowed.

### An entry on one side only, or a source that isn't installed

- The entry is created by source id + url + title, as a backup restore does, even without its source. It shows as a
  missing source, and the sync page lists "Sources to install".
- Bookmarks, notes, images and collection items need only the entry, so they show at once.
- Progress needs the chapter list, which only the source gives, so it waits in a "pending" list until the chapters
  appear. Pending progress older than a year is dropped.

### Offline and retries

- The phone syncs when the app opens, a minute after a chapter is finished, every 6 hours in the background, and on
  **Sync now**.
- When the PC can't be reached, it retries after 1, 5, 15 and 60 minutes, then at the next usual time, showing "Last
  synced …, PC not reachable", with a notification only after 7 days. Changes wait meanwhile.

## 4. What changes

### On the PC (this repository)

- **New tables**, created by `DuskreaderDatabase.createTables()` like the others:
  - `duskreader_sync_device`: user, name, token hash, paired at, last seen, address, cursor, unencrypted allowed.
  - `duskreader_sync_pair_code`: code hash, user, expires at, used at.
  - `duskreader_sync_record`: user, kind, key, updated at, deleted, change number, device. Both change log and
    tombstone store, so our existing tables get no new columns.
  - `duskreader_sync_image`: image id, sync id, SHA-256.
  - `duskreader_sync_pending`: progress waiting for chapters.
- **Our repositories** write a `duskreader_sync_record` row on every change.
- **Sync API** (JSON over HTTPS, device token), in our `DuskreaderAPI`: `POST /api/v1/duskreader/sync/pair`, `/pull`,
  `/push`, `/images/missing`, and `GET`/`PUT .../images/{sha256}`. Plain JSON rather than GraphQL, because it carries
  files and must work under every Suwayomi login mode.
- **GraphQL for the web page** (signed-in user, `@RequireAuth`): `duskreaderSyncStatus`, `duskreaderSyncDevices`,
  `createDuskreaderPairingCode`, `renameDuskreaderDevice`, `unpairDuskreaderDevice`, `setDuskreaderSyncSettings`.
- **Suwayomi's files**: a line in `JavalinSetup.kt` marked `// Duskreader`, so the sync paths use the device token
  instead of Suwayomi's login, plus the HTTPS listener (or a small one of our own); the new query and mutation in
  `TachideskGraphQLSchema.kt`.
- **Settings → Phone sync** (`src/features/duskreader/phonesync/`): sync on (off by default), pair a phone, addresses,
  devices with last sync and Unpair, HTTPS port, "Allow unencrypted sync", the last 50 events. Nothing on the series
  page.
- **New settings** in our preference store (`duskreader_server`): sync on, HTTPS port, allow unencrypted; the
  certificate in the data folder.

### On Android (only after approval)

- A **sync client** in `mihon/feature/phonesync/`, with the merge rules in the domain layer.
- A **migration**: a `sync_change` outbox filled by triggers on the synced tables, `sync_image`, `sync_pending`, the
  cursor.
- **Settings → Sync with Duskreader PC**: pair, address, what to sync, Wi-Fi only, image downloads, Sync now, unpair.
- A **WorkManager worker** for background rounds (unrelated to `LibrarySyncWorker`, which uploads to PornhwaDB).
- Tests for the rules and the client.

## 5. Privacy and safety

- **What leaves which device**: only the data in section 1, only between the user's own paired phone and PC, with no
  third-party server. (Tailscale's coordination service sees device names, not the traffic.)
- **Never sent**: private categories and their entries, the PornhwaDB key, settings, passwords.
- **Unpair** from either side: on the PC it stops the token at once (for a lost phone); on the phone it deletes the
  token and tells the PC. No data is deleted.
- **Keeping 18+ data off other devices**: nothing syncs until a device is paired on purpose; each phone can turn off
  kinds of data and image downloads; phone images stay out of gallery apps.
- **The PC's own exposure**: by default Suwayomi listens on every network address with no login, so anyone on the Wi-Fi
  can already open the PC library in a browser. The Phone sync page says so and suggests login or Tailscale only.
- **Backups before the first sync**: a normal backup on the phone; on the PC, Suwayomi's backup plus a copy of our
  tables (which it doesn't include) in `duskreader/sync-backups/`. The first round only adds and updates, like the
  feature 13 import.

## 6. Rollout and test plan

1. The owner approves this design and answers the questions below.
2. PC: tables and change tracking, with tests.
3. PC: pairing, devices and Settings → Phone sync.
4. PC: the sync API kind by kind (library and categories, progress, bookmarks, notes, collections, matches, images).
5. PC: HTTPS (if approved) and the browser test.
6. Android, on its own branch, tested against a PC build.
7. A trial on the owner's devices after fresh backups.

**Tests** use made-up data only (local and made-up sources, made-up PornhwaDB ids, generated PNGs):

- **Server tests with a fake phone** (a small Kotlin client of the sync API): pairing (right, wrong, used and expired
  codes; revoked token; a code without login from another computer refused), pull and push for each kind, every
  conflict rule, tombstones, a cut-off round run again, two phones, an unknown source with pending progress, bad images,
  and no user seeing another's data.
- **Shared rule cases**: one JSON file of "phone has, PC has, result", used by the PC tests now and Android's later.
- **Browser test** in a new file, `tests/e2e/pc-sync.mjs`: pair in the page (keyboard only, dark mode, 390 px); a Node
  fake phone syncs a bookmark, note and image that then show on the series page; after Unpair it is refused.

## Open questions for the owner

1. **HTTPS in the first version**, or Tailscale and home-network HTTP behind a warning first, HTTPS later?
2. **Marking as unread**: sync it (newest wins), or read always wins (proposed)?
3. **Note conflicts**: the other version inside the note (proposed), or kept aside for the user to pick?
4. **Removing from the library**: remove on the other device too (proposed), or never?
5. **Pairing without login**: only from the PC itself (proposed), or from any browser?
6. **Image downloads on the phone**: Wi-Fi only (proposed), always, or when opened?
7. **Progress across different sources** for one series: leave out (proposed), or match by PornhwaDB series and
   chapter number?
8. **Several PC users**: a phone syncs with one PC user, but bookmark types and PornhwaDB matches are shared by all PC
   users, so a phone's new type shows for everyone. Fine?
9. **Timing**: every 6 hours and after each chapter, or less often?
