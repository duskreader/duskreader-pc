// Browser checks for feature 12 of the pc-features branch: uploading the library and reading progress to PornhwaDB
// (Settings → PornhwaDB → Upload library and reading progress), and sending the chapters read. Called by
// pc-features.mjs (runPcFeatureChecks) before the statistics checks; it changes the read state of the test library and
// puts it back at the end. Screenshots 101 to 110. Made-up data only, from tools/pornhwadb-standin
// (tracking-routes.mjs keeps the uploaded progress).
//
// Copyright (C) Contributors to the Duskreader project
//
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { graphql, serverUrl, setStandinMode, standinUrl, STANDIN_KEY } from './environment.mjs';
import { chaptersOf, SMALL } from './pc-features.mjs';

const UPLOAD_PATH = '/settings/pornhwadb/upload';
const CATEGORY_NAME = 'Upload test';

/** The read chapters of the whole test library, to put back at the end. */
async function readChapterIds(mangaIds) {
  const read = [];
  for (const mangaId of mangaIds) {
    const data = await graphql(
      `query ($id: Int!) { chapters(condition: { mangaId: $id }) { nodes { id isRead } } }`,
      { id: mangaId },
    );
    read.push(...data.chapters.nodes.filter((c) => c.isRead).map((c) => c.id));
  }
  return read;
}

async function setRead(chapterIds, isRead) {
  if (!chapterIds.length) return;
  await graphql(
    `mutation ($ids: [Int!]!, $isRead: Boolean!) { updateChapters(input: { ids: $ids, patch: { isRead: $isRead } }) { chapters { id } } }`,
    { ids: chapterIds, isRead },
  );
}

/** Marks exactly the chapters 1 to readUpTo of an entry as read. */
async function readUpTo(mangaId, readUpTo) {
  const chapters = await chaptersOf(mangaId);
  await setRead(
    chapters.filter((c) => c.chapterNumber > readUpTo).map((c) => c.id),
    false,
  );
  await setRead(
    chapters.filter((c) => c.chapterNumber <= readUpTo).map((c) => c.id),
    true,
  );
}

async function standinCall(path) {
  const response = await fetch(`${standinUrl()}/__standin/${path}`);
  if (!response.ok) {
    throw new Error(`/__standin/${path} answered ${response.status}`);
  }
  return response.json();
}

/** The made-up PornhwaDB library: series id → { status, currentChapter, isPrivate }. */
async function standinLibrary() {
  return (await standinCall('tracking')).items;
}

async function waitUntil(check, what, timeoutMs = 15_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await check()) {
      return;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`timed out waiting for ${what}`);
}

async function setUploadSettings(input) {
  await graphql(
    `mutation ($send: Boolean, $private: Boolean, $excluded: [Int!]) {
      setPornhwaDbUploadSettings(input: { sendReadChapters: $send, keepNewEntriesPrivate: $private, excludedCategoryIds: $excluded }) {
        settings { includedCount }
      }
    }`,
    { send: input.sendReadChapters ?? null, private: input.keepNewEntriesPrivate ?? null, excluded: input.excludedCategoryIds ?? null },
  );
}

const resetUpload = () => graphql(`mutation { resetPornhwaDbUpload(input: {}) { upload { phase } } }`);

async function uploadCategoryId() {
  const data = await graphql(`{ categories { nodes { id name } } }`);
  const found = data.categories.nodes.find((c) => c.name === CATEGORY_NAME);
  if (found) return found.id;
  return (await graphql(`mutation ($name: String!) { createCategory(input: { name: $name }) { category { id } } }`, { name: CATEGORY_NAME }))
    .createCategory.category.id;
}

export async function uploadChecks(t, ctx) {
  const { check, expect, expectEqual, openPage, closePage, shot, assertNoHorizontalOverflow } = t;
  const { ids, setApiKey } = ctx;
  console.log('Upload library and reading progress');
  const moonlit = ids['Moonlit Workshop'];
  const harbor = ids['Harbor Lights (Uncensored)'];
  const quiet = ids['Quiet Garden'];
  const twin = ids['Twin Rivers'];
  const unknown = ids['Unknown Title'];

  /** Opens the upload page and waits for what it shows in the current phase. */
  const openUpload = async (page, phase = 'categories') => {
    await page.goto(`${serverUrl()}${UPLOAD_PATH}`);
    const heading = { categories: 'Upload your library', review: 'All entries' }[phase];
    await page.getByRole('heading', { name: heading }).waitFor();
  };
  const findButton = (page) => page.getByRole('button', { name: /^Find matches \(\d+\)$/ });
  const uploadButton = (page) => page.getByRole('button', { name: /^Upload \(\d+\)$/ });
  const entry = (page, title) => page.getByRole('group', { name: title, exact: true });

  let savedRead = [];
  await check('setting up a made-up library for the upload', async () => {
    savedRead = await readChapterIds(Object.values(ids));
    await setStandinMode('normal');
    await standinCall('reset');
    await standinCall('tracking/reset');
    expectEqual(await setApiKey(STANDIN_KEY), 'CONNECTED', 'saving the key');
    await resetUpload();
    await setUploadSettings({ sendReadChapters: false, keepNewEntriesPrivate: true, excludedCategoryIds: [] });
    for (const mangaId of Object.values(ids)) {
      await readUpTo(mangaId, 0);
    }
    await readUpTo(moonlit, 5);
    await readUpTo(harbor, 2);
    await readUpTo(quiet, 1);
    await readUpTo(twin, 1);
    await readUpTo(unknown, 1);
    for (const [mangaId, seriesId] of [
      [moonlit, '101'],
      [harbor, '102'],
      [quiet, '103'],
    ]) {
      await graphql(`mutation ($m: Int!, $s: LongString!) { linkPornhwaDbSeries(input: { mangaId: $m, seriesId: $s }) { status } }`, {
        m: mangaId,
        s: seriesId,
      });
    }
    // two series share the title Twin Rivers, and Unknown Title has none: both are left for the user to match
    for (const mangaId of [twin, unknown]) {
      await graphql(`mutation ($m: Int!) { removePornhwaDbMatch(input: { mangaId: $m }) { status } }`, { m: mangaId });
    }
    const categoryId = await uploadCategoryId();
    await graphql(`mutation ($id: Int!, $c: [Int!]) { updateMangaCategories(input: { id: $id, patch: { addToCategories: $c } }) { manga { id } } }`, {
      id: harbor,
      c: [categoryId],
    });
    expectEqual(Object.keys(await standinLibrary()), ['102'], 'the PornhwaDB library before the upload');
  });

  await check('Settings → PornhwaDB leads to the upload page', async () => {
    const page = await openPage();
    await page.goto(`${serverUrl()}/settings/pornhwadb`);
    await page.getByRole('link', { name: /Upload library and reading progress/ }).click();
    await page.waitForURL((url) => url.pathname === UPLOAD_PATH);
    await page.getByRole('heading', { name: 'Upload your library' }).waitFor();
    await findButton(page).filter({ hasText: 'Find matches (5)' }).waitFor();
    const list = page.getByRole('list', { name: 'Categories to upload' });
    expectEqual(
      (await list.innerText()).split('\n').filter(Boolean),
      ['All categories', '5', 'Default', '4', CATEGORY_NAME, '1'],
      'the categories and their started entries',
    );
    await shot(page, '101-upload-categories-light-desktop');
    await closePage(page);
  });

  await check('categories can be left out (dark, small window)', async () => {
    const page = await openPage({ viewport: SMALL, colorScheme: 'dark' });
    await openUpload(page);
    await page.getByRole('checkbox', { name: 'Default', exact: true }).click();
    await findButton(page).filter({ hasText: 'Find matches (1)' }).waitFor();
    await assertNoHorizontalOverflow(page, 'the upload categories');
    await shot(page, '102-upload-category-left-out-dark-small');
    await page.getByRole('checkbox', { name: 'All categories', exact: true }).click();
    await findButton(page).filter({ hasText: 'Find matches (5)' }).waitFor();
    expectEqual(Object.keys(await standinLibrary()), ['102'], 'nothing changed on PornhwaDB before the upload');
    await closePage(page);
  });

  await check('keyboard: Find matches lists the matches, what was read and the entries without a match', async () => {
    const page = await openPage();
    await openUpload(page);
    let reached = false;
    for (let i = 0; i < 60 && !reached; i += 1) {
      await page.keyboard.press('Tab');
      reached = await page.evaluate(() => /^Find matches/.test(document.activeElement?.textContent ?? ''));
    }
    expect(reached, 'Tab never reached Find matches');
    await page.keyboard.press('Enter');
    await page.getByRole('list', { name: 'Entries to upload' }).waitFor({ timeout: 30_000 });
    await entry(page, 'Harbor Lights (Uncensored)').getByText('New • 2 of 3').waitFor();
    await entry(page, 'Moonlit Workshop').getByText('New • 5 of 20').waitFor();
    await entry(page, 'Quiet Garden').getByText('New • 1 of 2').waitFor();
    const unmatched = page.getByRole('list', { name: 'Entries without a match' });
    expectEqual(await unmatched.getByRole('group').allInnerTexts().then((texts) => texts.map((text) => text.split('\n')[0])), [
      'Twin Rivers',
      'Unknown Title',
    ], 'the entries without a match');
    await uploadButton(page).filter({ hasText: 'Upload (3)' }).waitFor();
    expect(
      await entry(page, 'Moonlit Workshop').getByRole('button', { name: /Change the series of Moonlit Workshop, now Moonlit Workshop/ }).isVisible(),
      'the series a title is matched with is not shown',
    );
    await shot(page, '103-upload-review-light-desktop');
    await closePage(page);
  });

  await check('Find series matches an entry without a match (dark)', async () => {
    const page = await openPage({ colorScheme: 'dark' });
    await openUpload(page, 'review');
    await page.getByRole('button', { name: 'Find the series of Unknown Title' }).click();
    const dialog = page.getByRole('dialog', { name: 'Find series on PornhwaDB' });
    await dialog.waitFor();
    const field = dialog.getByRole('textbox', { name: 'Title' });
    await field.fill('Lantern Street');
    await field.press('Enter');
    await dialog.getByRole('button', { name: /^Lantern Street/ }).waitFor();
    await shot(page, '104-upload-find-series-dark-desktop');
    await dialog.getByRole('button', { name: /^Lantern Street/ }).click();
    await dialog.waitFor({ state: 'detached' });
    await entry(page, 'Unknown Title').getByText('New • 1 of 3').waitFor();
    await entry(page, 'Unknown Title').getByRole('button', { name: /now Lantern Street$/ }).waitFor();
    await uploadButton(page).filter({ hasText: 'Upload (4)' }).waitFor();
    expectEqual(await page.getByRole('button', { name: 'Find the series of Unknown Title' }).count(), 0, 'Unknown Title still unmatched');
    await closePage(page);
  });

  await check('what to send is chosen for all entries and for each (small window)', async () => {
    const page = await openPage({ viewport: SMALL });
    await openUpload(page, 'review');
    const all = page.getByRole('group', { name: 'What to send for all entries' });
    await all.getByRole('button', { name: 'None' }).click();
    await uploadButton(page).filter({ hasText: 'Upload (0)' }).waitFor();
    expect(await uploadButton(page).isDisabled(), 'Upload is enabled with nothing to send');
    await all.getByRole('button', { name: 'Read so far' }).click();
    await uploadButton(page).filter({ hasText: 'Upload (4)' }).waitFor();
    await page.getByRole('group', { name: 'What to send for Quiet Garden' }).getByRole('button', { name: 'None' }).click();
    await page.getByRole('group', { name: 'What to send for Harbor Lights (Uncensored)' }).getByRole('button', { name: 'Completed' }).click();
    await entry(page, 'Harbor Lights (Uncensored)').getByText('Completed', { exact: true }).waitFor();
    await uploadButton(page).filter({ hasText: 'Upload (3)' }).waitFor();
    expectEqual(
      await page.getByRole('group', { name: 'What to send for all entries' }).getByRole('button', { pressed: true }).count(),
      0,
      'a choice for all entries while they differ',
    );
    await assertNoHorizontalOverflow(page, 'the upload review');
    await shot(page, '105-upload-choices-light-small');
    await closePage(page);
  });

  await check('the upload runs on the server, waits at the limit and sends what was chosen', async () => {
    // two changes every three seconds, so the third waits for PornhwaDB
    await standinCall('tracking/write-limit/2/3');
    const page = await openPage();
    await openUpload(page, 'review');
    await uploadButton(page).click();
    await page.getByText(/^Uploading: [0-3] of 3$/).waitFor();
    await page.getByText('You can leave this page. It goes on on the server, also when the browser is closed.').waitFor();
    await shot(page, '106-uploading-light-desktop');
    await page.getByText('3 uploaded, 0 failed').waitFor({ timeout: 30_000 });
    await shot(page, '107-upload-done-light-desktop');
    const library = await standinLibrary();
    expectEqual(library['101'], { status: 'reading', isPrivate: true, currentChapter: 5 }, 'Moonlit Workshop on PornhwaDB');
    expectEqual(library['102'], { status: 'completed', isPrivate: false, currentChapter: 3 }, 'Harbor Lights on PornhwaDB');
    expectEqual(library['107'], { status: 'reading', isPrivate: true, currentChapter: 1 }, 'Lantern Street on PornhwaDB');
    expect(!library['103'], 'Quiet Garden was sent although None was chosen');
    await page.getByRole('button', { name: 'Done' }).click();
    await page.getByRole('heading', { name: 'Upload your library' }).waitFor();
    await standinCall('tracking/reset');
    await closePage(page);
  });

  await check('the chapter read is sent only once that is turned on (dark, small window)', async () => {
    const page = await openPage({ viewport: SMALL, colorScheme: 'dark' });
    await openUpload(page);
    const sendSwitch = page.getByRole('switch', { name: /Send chapters you read/ });
    expect(!(await sendSwitch.isChecked()), 'sending the chapters read is on by default');
    const chapters = await chaptersOf(moonlit);
    const chapter = (n) => chapters.find((c) => c.chapterNumber === n).id;

    await setRead([chapter(6)], true);
    await new Promise((r) => setTimeout(r, 1500));
    expectEqual((await standinLibrary())['101']?.currentChapter, 5, 'Moonlit Workshop after reading chapter 6 with it off');

    await sendSwitch.click();
    await waitUntil(async () => sendSwitch.isChecked(), 'the switch to turn on');
    await sendSwitch.scrollIntoViewIfNeeded();
    await shot(page, '108-upload-send-chapters-read-dark-small');
    await setRead([chapter(7), chapter(8)], true);
    await waitUntil(async () => (await standinLibrary())['101']?.currentChapter === 8, 'chapter 8 to reach PornhwaDB');

    await sendSwitch.click();
    await waitUntil(async () => !(await sendSwitch.isChecked()), 'the switch to turn off');
    await closePage(page);
  });

  await check('without a key the page says to add one (small window)', async () => {
    expectEqual(await setApiKey(''), 'REMOVED', 'removing the key');
    const page = await openPage({ viewport: SMALL });
    await openUpload(page);
    await page.getByText('Add your PornhwaDB API key in the settings first.').first().waitFor();
    await page.getByRole('link', { name: 'Open PornhwaDB settings' }).first().waitFor();
    expect(await findButton(page).isDisabled(), 'Find matches works without a key');
    await shot(page, '109-upload-no-key-light-small');
    await closePage(page);
    expectEqual(await setApiKey(STANDIN_KEY), 'CONNECTED', 'saving the key again');
  });

  await check('a key without the library permissions stops before any title is sent (dark)', async () => {
    expectEqual(await setApiKey('standin-catalogue-key'), 'CONNECTED', 'saving a catalogue-only key');
    const page = await openPage({ colorScheme: 'dark' });
    await openUpload(page);
    await findButton(page).click();
    await page.getByText(/doesn't have the "Library: read" permission/).waitFor({ timeout: 15_000 });
    await shot(page, '110-upload-permission-missing-dark-desktop');
    await page.getByRole('button', { name: 'Change categories' }).click();
    await page.getByRole('heading', { name: 'Upload your library' }).waitFor();
    await closePage(page);
    expectEqual(await setApiKey(STANDIN_KEY), 'CONNECTED', 'saving the working key again');
  });

  await check('clean-up after the upload checks', async () => {
    await resetUpload();
    await setUploadSettings({ sendReadChapters: false, keepNewEntriesPrivate: true, excludedCategoryIds: [] });
    await standinCall('tracking/reset');
    await standinCall('reset');
    await graphql(`mutation ($m: Int!) { removePornhwaDbMatch(input: { mangaId: $m }) { status } }`, { m: unknown });
    // the read state as the earlier groups left it (sending is off again, so nothing reaches the stand-in)
    for (const mangaId of Object.values(ids)) {
      await readUpTo(mangaId, 0);
    }
    await setRead(savedRead, true);
    expectEqual((await readChapterIds(Object.values(ids))).sort(), [...savedRead].sort(), 'the read chapters put back');
    const categoryId = await uploadCategoryId();
    await graphql(`mutation ($id: Int!) { deleteCategory(input: { categoryId: $id }) { category { id } } }`, { id: categoryId });
    expectEqual(Object.keys(await standinLibrary()), ['102'], 'the PornhwaDB library after the clean-up');
  });
}
