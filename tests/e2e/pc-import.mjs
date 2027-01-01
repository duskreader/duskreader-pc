// Browser checks of feature 13: the import of an Android Duskreader backup, with a small made-up backup built here and
// made-up images. Run from runPcFeatureChecks in pc-features.mjs, after the upload group (which has matched Unknown
// Title by then, so the backup's match for it is kept) and before statistics. Screenshots 111 to 114.
//
// Copyright (C) Contributors to the Duskreader project
//
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

import { graphql, serverUrl } from './environment.mjs';
import { DESKTOP, DESKTOP_TALL, makePng, SMALL } from './pc-features.mjs';

// --- A tiny protobuf writer, for the fields of the Android backup format (see CHANGES.md) --------------------------

function varint(value) {
  let n = BigInt(value);
  if (n < 0n) n += 1n << 64n;
  const bytes = [];
  do {
    let byte = Number(n & 0x7fn);
    n >>= 7n;
    if (n > 0n) byte |= 0x80;
    bytes.push(byte);
  } while (n > 0n);
  return Buffer.from(bytes);
}

const tag = (field, wireType) => varint((field << 3) | wireType);
const int = (field, value) => Buffer.concat([tag(field, 0), varint(value)]);
const bool = (field, value) => (value ? int(field, 1) : Buffer.alloc(0));
const bytes = (field, value) => Buffer.concat([tag(field, 2), varint(value.length), value]);
const string = (field, value) => bytes(field, Buffer.from(value, 'utf8'));
const message = (field, ...parts) => bytes(field, Buffer.concat(parts));

function double(field, value) {
  const buffer = Buffer.alloc(8);
  buffer.writeDoubleLE(value);
  return Buffer.concat([tag(field, 1), buffer]);
}

function float(field, value) {
  const buffer = Buffer.alloc(4);
  buffer.writeFloatLE(value);
  return Buffer.concat([tag(field, 5), buffer]);
}

/** Backup.backupBookmarkTypes (7100): id 1, name 2. */
const bookmarkType = (id, name) => message(7100, int(1, id), name ? string(2, name) : Buffer.alloc(0));

/** BackupSaved.bookmarks (1): chapterNumber 1, sceneId 2, typeIds 3. */
const bookmark = (chapterNumber, sceneId, typeIds) =>
  message(1, double(1, chapterNumber), sceneId ? int(2, sceneId) : Buffer.alloc(0), ...typeIds.map((id) => int(3, id)));

/** BackupSaved.notes (2): chapterNumber 1, text 2. */
const note = (chapterNumber, text) => message(2, double(1, chapterNumber), string(2, text));

/** BackupSaved.images (3): fileName 1, chapterNumber 2, page 3, pageOffset 4, crop 5–8, isFlipped 9. */
const image = (fileName, chapterNumber, { page, pageOffset = 0, crop = [0, 0, 1, 1], isFlipped = false } = {}) =>
  message(
    3,
    string(1, fileName),
    double(2, chapterNumber),
    page === undefined ? Buffer.alloc(0) : int(3, page),
    float(4, pageOffset),
    ...crop.map((value, index) => float(5 + index, value)),
    bool(9, isFlipped),
  );

/** BackupManga (Backup field 1): source 1, url 2, title 3, saved 7100, seriesDetails 7101. */
const entry = ({ source, url, title, saved = [], seriesDetails }) =>
  message(
    1,
    int(1, source),
    string(2, url),
    string(3, title),
    saved.length ? message(7100, ...saved) : Buffer.alloc(0),
    seriesDetails ?? Buffer.alloc(0),
  );

/** BackupSeriesDetails: seriesId 1, slug 2, title 3, characters 5 (id 1, name 2, role 4), fetchedAt 7. */
const seriesDetails = (seriesId, title, characters) =>
  message(
    7101,
    int(1, seriesId),
    string(2, title.toLowerCase().replaceAll(' ', '-')),
    string(3, title),
    ...characters.map(([id, name, role]) => message(5, int(1, id), string(2, name), string(4, role))),
    int(7, Date.UTC(2026, 11, 1)),
  );

/** Backup.backupCollections (7101): name 1, items 2 (source 1, url 2, chapterNumber 3, sceneId 4). */
const collection = (name, items) =>
  message(
    7101,
    string(1, name),
    ...items.map(({ source, url, chapterNumber }) => message(2, int(1, source), string(2, url), double(3, chapterNumber))),
  );

// --- Checks ---------------------------------------------------------------------------------------------------------

const IMAGE_NAME = 'e2e-import-0001.png';
const MISSING_IMAGE_NAME = 'e2e-import-missing.png';
const NOT_HERE_TITLE = 'Harbor of Stars (not on this server)';
const COLLECTION_NAME = 'Imported rainy days';

const SAVED_QUERY = `query ($id: Int!) {
  duskreaderSaved(mangaId: $id) {
    bookmarks { chapterNumber sceneId typeIds }
    notes { chapterNumber text }
    images { chapterNumber url page }
  }
}`;

async function savedOf(mangaId) {
  return (await graphql(SAVED_QUERY, { id: mangaId })).duskreaderSaved;
}

async function entryKey(mangaId) {
  const { manga } = await graphql(`query ($id: Int!) { manga(id: $id) { url sourceId } }`, { id: mangaId });
  return { source: manga.sourceId, url: manga.url };
}

async function typeIdsByName() {
  const data = await graphql('{ duskreaderBookmarkTypes { types { id name } } }');
  return Object.fromEntries(data.duskreaderBookmarkTypes.types.map((type) => [type.name, type.id]));
}

/**
 * @param t the test helpers of run.mjs (check, expect, openPage, shot…)
 * @param ctx the test library and page helpers (ids, openSeries, env…)
 */
export async function importChecks(t, ctx) {
  const { check, expect, expectEqual, openPage, closePage, shot, assertNoHorizontalOverflow } = t;
  const { ids, openSeries, env } = ctx;
  console.log('Import from Android');

  const moonlit = ids['Moonlit Workshop'];
  const unknown = ids['Unknown Title'];
  const moonlitKey = await entryKey(moonlit);
  const unknownKey = await entryKey(unknown);
  // a copy of the Android app's images folder, on the server's computer (here the same one)
  const imagesFolder = join(env.dataDir, 'android-images');
  mkdirSync(imagesFolder, { recursive: true });
  writeFileSync(join(imagesFolder, IMAGE_NAME), makePng(240, 320, [40, 90, 160]));

  // chapters 14 and 15 of Moonlit Workshop aren't used by the other groups
  const backupFile = {
    name: 'duskreader-e2e.tachibk',
    mimeType: 'application/octet-stream',
    buffer: gzipSync(
      Buffer.concat([
        entry({
          ...moonlitKey,
          title: 'Moonlit Workshop',
          saved: [
            bookmark(14, 0, [1, 4]),
            bookmark(15, 0, [5]),
            note(14, 'Imported from the phone: the lantern scene.'),
            image(IMAGE_NAME, 14, { page: 2, pageOffset: 0.5 }),
            image(MISSING_IMAGE_NAME, 15),
          ],
        }),
        entry({
          ...unknownKey,
          title: 'Unknown Title',
          seriesDetails: seriesDetails(990_001, 'Unknown Title', [[1, 'Iris Dune', 'Main']]),
        }),
        entry({
          source: '8070605040302010',
          url: '/series/not-here',
          title: NOT_HERE_TITLE,
          saved: [bookmark(1, 0, [1])],
        }),
        bookmarkType(1, ''),
        bookmarkType(4, 'Rain scenes'),
        bookmarkType(5, 'Sketches'),
        collection(COLLECTION_NAME, [
          { ...moonlitKey, chapterNumber: 14 },
          { ...moonlitKey, chapterNumber: 15 },
        ]),
      ]),
    ),
  };
  const imagesField = (page) => page.getByRole('textbox', { name: "Folder on the server's computer", exact: true });
  const backupInput = (page) => page.getByTestId('duskreader-backup-input');
  const restoreOption = (page) =>
    page.getByRole('checkbox', { name: /^Also add series that aren't on this server yet/ });
  const result = (page) => page.getByRole('region', { name: 'Result', exact: true });
  let afterFirstImport;

  await check('Settings lists "Import from Android", and the page says the images folder is on the server', async () => {
    const page = await openPage({ viewport: DESKTOP });
    await page.goto(`${serverUrl()}/settings/backup`);
    await page.getByRole('link', { name: 'Import from Android', exact: true }).click();
    await page.waitForURL(/\/settings\/duskreader-import$/);
    await page.getByRole('heading', { name: 'Images folder', exact: true }).waitFor();
    await page
      .getByText("It is a folder on the server's computer, not on the phone or computer you are browsing from.", {
        exact: false,
      })
      .waitFor();
    await page.getByText('Default folder', { exact: true }).waitFor();
    await closePage(page);
  });

  await check('a relative images folder is refused before it is sent, and an existing folder is used', async () => {
    const page = await openPage({ viewport: DESKTOP });
    await page.goto(`${serverUrl()}/settings/duskreader-import`);
    const useFolder = page.getByRole('button', { name: 'Use this folder', exact: true });
    await imagesField(page).fill('android-images');
    await page.getByText('Enter the whole path, starting with a drive letter', { exact: false }).first().waitFor();
    expect(await useFolder.isDisabled(), 'the button takes a relative path');
    await imagesField(page).fill(join(imagesFolder, 'missing'));
    await useFolder.click();
    await page.getByRole('status').filter({ hasText: "There is no such folder on the server's computer." }).waitFor();
    await imagesField(page).fill(imagesFolder);
    await useFolder.click();
    await page.getByRole('status').filter({ hasText: 'This folder is used now.' }).waitFor();
    const { duskreaderImagesFolder } = await graphql('{ duskreaderImagesFolder { path isDefault } }');
    expectEqual(duskreaderImagesFolder.isDefault, false, 'the default folder is in use');
    expect(duskreaderImagesFolder.path.endsWith('android-images'), `the folder in use is ${duskreaderImagesFolder.path}`);
    await closePage(page);
  });

  await check('a backup is imported, and the result lists the series and images that were left out', async () => {
    const page = await openPage({ viewport: DESKTOP_TALL });
    await page.goto(`${serverUrl()}/settings/duskreader-import`);
    await backupInput(page).setInputFiles(backupFile);
    await page.getByText(backupFile.name, { exact: true }).waitFor();
    await restoreOption(page).uncheck();
    await shot(page, '111-import-page-light-desktop');
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await result(page).getByRole('status').filter({ hasText: 'Imported, but some things were left out.' }).waitFor();
    const list = result(page).getByRole('list', { name: 'What was imported', exact: true });
    // the label and the counts are separate blocks, which innerText may part with a blank line
    const rows = (await list.getByRole('listitem').allInnerTexts()).map((text) => text.replace(/\n+/g, '\n'));
    const row = (label) => rows.find((text) => text.startsWith(`${label}\n`));
    expectEqual(row('Series with saved data'), 'Series with saved data\n2 found on this server · 1 not on this server', 'series');
    expect(row('Bookmarks')?.endsWith('2 added'), `bookmarks: ${row('Bookmarks')}`);
    expect(row('Images')?.endsWith('1 added · 1 missing from the images folder'), `images: ${row('Images')}`);
    expect(row('Items in collections')?.endsWith('2 added'), `collection items: ${row('Items in collections')}`);
    await result(page).getByText(NOT_HERE_TITLE, { exact: true }).waitFor();
    await result(page).getByText(MISSING_IMAGE_NAME, { exact: true }).waitFor();
    await shot(page, '112-import-result-light-desktop');

    const types = await typeIdsByName();
    const saved = await savedOf(moonlit);
    const imported = (list, chapters) => list.filter((item) => chapters.includes(item.chapterNumber));
    expectEqual(
      imported(saved.bookmarks, [14, 15]).map((b) => [b.chapterNumber, b.sceneId, [...b.typeIds].sort((a, b) => a - b)]),
      [
        [14, '0', [types[''], types['Rain scenes']].sort((a, b) => a - b)],
        [15, '0', [types.Sketches]],
      ],
      'imported bookmarks',
    );
    expectEqual(
      imported(saved.notes, [14, 15]),
      [{ chapterNumber: 14, text: 'Imported from the phone: the lantern scene.' }],
      'imported notes',
    );
    const images = imported(saved.images, [14, 15]);
    expectEqual(images.map((i) => [i.chapterNumber, i.page]), [[14, 2]], 'imported images');
    const response = await fetch(`${serverUrl()}${images[0].url}`);
    expectEqual([response.status, response.headers.get('content-type')], [200, 'image/png'], 'the imported image file');
    const { duskreaderCollections } = await graphql('{ duskreaderCollections { name items { mangaId chapterNumber } } }');
    const importedCollection = duskreaderCollections.find((c) => c.name === COLLECTION_NAME);
    expectEqual(
      importedCollection?.items,
      [
        { mangaId: moonlit, chapterNumber: 14 },
        { mangaId: moonlit, chapterNumber: 15 },
      ],
      'the imported collection',
    );
    afterFirstImport = { saved, collections: duskreaderCollections, types };
    await closePage(page);
  });

  await check('importing the same backup again adds nothing (keyboard only, small window, dark)', async () => {
    const page = await openPage({ viewport: SMALL, colorScheme: 'dark' });
    await page.goto(`${serverUrl()}/settings/duskreader-import`);
    await page.getByRole('heading', { name: 'Backup file', exact: true }).waitFor();
    // the file chooser is the system's, so only the choice itself isn't made with the keyboard
    await backupInput(page).setInputFiles(backupFile);
    await restoreOption(page).focus();
    await page.keyboard.press('Space');
    expect(!(await restoreOption(page).isChecked()), 'Space did not untick the restore option');
    await page.keyboard.press('Tab');
    expect(
      await page.getByRole('button', { name: 'Import', exact: true }).evaluate((button) => button === document.activeElement),
      'Tab did not move to Import',
    );
    await page.keyboard.press('Enter');
    await result(page).getByRole('status').filter({ hasText: 'Everything in this backup was here already.' }).waitFor();
    const rows = await result(page).getByRole('listitem').allInnerTexts();
    expect(
      rows.every((text) => !/\d+ added/.test(text)),
      `something was added again: ${rows.join(' | ')}`,
    );
    await result(page).scrollIntoViewIfNeeded();
    await assertNoHorizontalOverflow(page, 'the import page');
    await shot(page, '113-import-again-dark-small');
    expectEqual(await savedOf(moonlit), afterFirstImport.saved, 'the saved data after the second import');
    const { duskreaderCollections } = await graphql('{ duskreaderCollections { name items { mangaId chapterNumber } } }');
    expectEqual(duskreaderCollections, afterFirstImport.collections, 'the collections after the second import');
    expectEqual(await typeIdsByName(), afterFirstImport.types, 'the bookmark types after the second import');
    await closePage(page);
  });

  await check('files that are not backups are refused', async () => {
    const page = await openPage({ viewport: DESKTOP });
    await page.goto(`${serverUrl()}/settings/duskreader-import`);
    const importButton = page.getByRole('button', { name: 'Import', exact: true });
    await backupInput(page).setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not a backup') });
    await page.getByRole('status').filter({ hasText: "This isn't a backup file." }).waitFor();
    expect(await importButton.isDisabled(), 'Import takes a text file');
    await backupInput(page).setInputFiles({
      name: 'broken.tachibk',
      mimeType: 'application/octet-stream',
      buffer: gzipSync(Buffer.from([0x0f, 0x00])),
    });
    await restoreOption(page).uncheck();
    await importButton.click();
    await page.getByRole('status').filter({ hasText: "isn't a Tachiyomi, Mihon or Duskreader backup" }).waitFor();
    expectEqual(await savedOf(moonlit), afterFirstImport.saved, 'the saved data after a broken file');
    await closePage(page);
  });

  await check('the imported note and image show on the series page', async () => {
    const page = await openPage({ viewport: { width: 1440, height: 1600 }, colorScheme: 'dark' });
    await openSeries(page, moonlit);
    await page.getByRole('button', { name: 'Images of chapter 14 (1)', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Chapter 14', exact: true });
    await dialog.getByRole('textbox', { name: 'Note for chapter 14', exact: true }).waitFor();
    expectEqual(
      await dialog.getByRole('textbox', { name: 'Note for chapter 14', exact: true }).inputValue(),
      'Imported from the phone: the lantern scene.',
      'the note in the dialog',
    );
    await page.waitForFunction(
      () => [...document.querySelectorAll('[role="dialog"] li img')].some((img) => img.complete && img.naturalWidth > 0),
    );
    await shot(page, '114-imported-image-and-note-dark-desktop');
    await closePage(page);
  });

  // later groups and runs use the default folder again; the imported image still shows from where it is
  await graphql('mutation { setDuskreaderImagesFolder(input: { path: "" }) { result } }');
  await check('an image from the chosen folder still shows after going back to the default folder', async () => {
    const images = (await savedOf(moonlit)).images.filter((i) => i.chapterNumber === 14);
    const response = await fetch(`${serverUrl()}${images[0].url}`);
    expectEqual(response.status, 200, 'the imported image file');
  });
}
