// Browser checks for feature 7 of the pc-features branch: collections of bookmarked chapters and scenes from any
// series, in the user's own order. runPcFeatureChecks in pc-features.mjs runs them after the feature 6 checks; the
// group sets up its own bookmarks and deletes any collections first, so it also works on its own. Made-up data only,
// like the rest of the browser test.
//
// Copyright (C) Contributors to the Duskreader project
//
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { graphql, serverUrl } from './environment.mjs';
import { DESKTOP, DESKTOP_TALL, SMALL } from './pc-features.mjs';

// --- 7. Collections of chapters and scenes ------------------------------------------------------------------------

const COLLECTIONS_QUERY = `{ duskreaderCollections { id name items { mangaId chapterNumber sceneId } } }`;

async function collectionsOnServer() {
  return (await graphql(COLLECTIONS_QUERY)).duskreaderCollections;
}

/** The collection's items as "mangaId/chapter/scene", in their order. */
async function itemsOf(name) {
  const collection = (await collectionsOnServer()).find((c) => c.name === name);
  return collection?.items.map((item) => `${item.mangaId}/${item.chapterNumber}/${item.sceneId}`);
}

async function bookmarkOf(mangaId, chapterNumber, sceneId = '0') {
  const data = await graphql(
    `query ($id: Int!) { duskreaderSaved(mangaId: $id) { bookmarks { chapterNumber sceneId typeIds } } }`,
    { id: mangaId },
  );
  const bookmark = data.duskreaderSaved.bookmarks.find(
    (b) => b.chapterNumber === chapterNumber && b.sceneId === sceneId,
  );
  return { typeIds: bookmark?.typeIds ?? [] };
}

async function favoriteTypeId() {
  return (await graphql(`{ duskreaderBookmarkTypes { types { id name } } }`)).duskreaderBookmarkTypes.types.find(
    (type) => type.name === '',
  ).id;
}

async function setBookmarkOnServer(target, typeIds) {
  await graphql(
    `mutation ($input: SetDuskreaderBookmarkInput!) { setDuskreaderBookmark(input: $input) { lastTypeId } }`,
    { input: { target, typeIds } },
  );
}

async function addOnServer(collectionId, targets) {
  await graphql(
    `mutation ($id: Int!, $targets: [DuskreaderBookmarkTargetInput!]!) {
      addToDuskreaderCollection(input: { id: $id, targets: $targets }) { added }
    }`,
    { id: collectionId, targets },
  );
}

/** Drags with the mouse in small steps, which dnd-kit needs to notice the drag and the row under it. */
async function dragTo(page, handle, target) {
  const from = await handle.boundingBox();
  const to = await target.boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 - 12, { steps: 4 });
  await page.mouse.move(from.x + from.width / 2, to.y + to.height / 4, { steps: 12 });
  await page.waitForTimeout(150);
  await page.mouse.up();
}

export async function collectionChecks(t, ctx) {
  const { check, expect, expectEqual, openPage, closePage, shot, section, scrollToTop, assertNoHorizontalOverflow } = t;
  const { ids, openSeries, openScenes } = ctx;
  console.log('Collections');
  const moonlit = ids['Moonlit Workshop'];
  const harbor = ids['Harbor Lights (Uncensored)'];
  const tall = { width: 1440, height: 1600 };
  const row = (page, name) => page.getByRole('listitem', { name, exact: true });

  // each group also works on its own: start without collections, with the favourite as the type used last, and with
  // chapter 20 of Moonlit Workshop and chapters 2 and 99 (which the source doesn't have) of Harbor Lights bookmarked
  for (const collection of await collectionsOnServer()) {
    await graphql(`mutation ($id: Int!) { deleteDuskreaderCollection(input: { id: $id }) { deleted } }`, {
      id: collection.id,
    });
  }
  const favorite = await favoriteTypeId();
  await graphql(
    `mutation ($input: SetDuskreaderBookmarkInput!) { setDuskreaderBookmark(input: $input) { lastTypeId } }`,
    { input: { target: { mangaId: moonlit, chapterNumber: 20 }, typeIds: [favorite], pickedTypeId: favorite } },
  );
  await setBookmarkOnServer({ mangaId: moonlit, chapterNumber: 3, sceneId: '2002' }, []);
  await setBookmarkOnServer({ mangaId: harbor, chapterNumber: 2 }, [favorite]);
  await setBookmarkOnServer({ mangaId: harbor, chapterNumber: 99 }, [favorite]);

  await check('a chapter and a scene go into a new collection from the bookmark menu; the scene is bookmarked first', async () => {
    const page = await openPage({ viewport: tall });
    await openSeries(page, moonlit);
    const chapterMenuButton = page.getByRole('button', { name: 'Bookmark types of chapter 20', exact: true });
    await chapterMenuButton.click();
    const chapterMenu = page.getByRole('menu', { name: 'Bookmark types of chapter 20', exact: true });
    await chapterMenu.getByRole('menuitem', { name: 'New collection…', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'New collection', exact: true });
    await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Winter evenings');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    // the click did not open the reader behind the menu
    expect(!page.url().includes('/chapter/'), `the menu opened ${page.url()}`);
    expectEqual(await itemsOf('Winter evenings'), [`${moonlit}/20/0`], 'items of Winter evenings');

    await chapterMenuButton.click();
    const item = chapterMenu.getByRole('menuitemcheckbox', { name: 'Winter evenings', exact: true });
    expectEqual(await item.getAttribute('aria-checked'), 'true', 'Winter evenings in the menu of chapter 20');
    await shot(page, '76-collections-in-bookmark-menu-light-desktop');
    await page.keyboard.press('Escape');

    // the scene isn't bookmarked, so adding it bookmarks it with the type used last
    const panel = await openScenes(page);
    const sceneMenuButton = panel.getByRole('button', {
      name: 'Bookmark types of the scene in chapters 3–5',
      exact: true,
    });
    await scrollToTop(page, sceneMenuButton);
    await sceneMenuButton.click();
    const sceneMenu = page.getByRole('menu', { name: 'Bookmark types of the scene in chapters 3–5', exact: true });
    await sceneMenu.getByRole('menuitemcheckbox', { name: 'Winter evenings', exact: true }).click();
    await page.keyboard.press('Escape');
    await panel
      .getByRole('button', { name: 'Remove "Favorite" from the scene in chapters 3–5', exact: true })
      .waitFor();
    expectEqual((await bookmarkOf(moonlit, 3, '2002')).typeIds, [favorite], 'types of the scene');
    expectEqual(await itemsOf('Winter evenings'), [`${moonlit}/20/0`, `${moonlit}/3/2002`], 'items of Winter evenings');
    await closePage(page);

    // a second series, and a chapter the source doesn't have
    const { id } = (await collectionsOnServer()).find((c) => c.name === 'Winter evenings');
    await addOnServer(id, [
      { mangaId: harbor, chapterNumber: 2 },
      { mangaId: harbor, chapterNumber: 99 },
    ]);
  });

  await check('the Bookmarks page opens the collections, which can be created, renamed and dragged into order', async () => {
    const page = await openPage({ viewport: DESKTOP });
    await page.goto(`${serverUrl()}/bookmarks`);
    await page.getByRole('link', { name: 'Collections', exact: true }).click();
    await page.waitForURL((url) => url.pathname === '/bookmarks/collections');
    const winter = row(page, 'Winter evenings');
    await winter.getByText('4 items', { exact: true }).waitFor();

    await page.getByRole('button', { name: 'New collection', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'New collection', exact: true });
    const name = dialog.getByRole('textbox', { name: 'Name', exact: true });
    // names are unique, whatever the case
    await name.fill('winter EVENINGS');
    await dialog.getByText('This collection already exists').waitFor();
    expect(await dialog.getByRole('button', { name: 'Save', exact: true }).isDisabled(), 'Save works for a name that exists');
    await name.fill('Rainy days');
    await page.keyboard.press('Enter');
    await dialog.waitFor({ state: 'hidden' });
    await row(page, 'Rainy days').getByText('0 items', { exact: true }).waitFor();
    expectEqual((await collectionsOnServer()).map((c) => c.name), ['Winter evenings', 'Rainy days'], 'collections');

    await dragTo(page, row(page, 'Rainy days').getByTestId('duskreader-drag-handle'), winter);
    await page.waitForFunction(
      () => document.querySelector('ul[aria-label="Collections"] li')?.ariaLabel === 'Rainy days',
    );
    await page.waitForTimeout(300);
    expectEqual((await collectionsOnServer()).map((c) => c.name), ['Rainy days', 'Winter evenings'], 'order after the drag');

    await row(page, 'Rainy days').getByRole('button', { name: 'Rename Rainy days', exact: true }).click();
    const rename = page.getByRole('dialog', { name: 'Rename collection', exact: true });
    await rename.getByRole('textbox', { name: 'Name', exact: true }).fill('Rainy afternoons');
    await rename.getByRole('button', { name: 'Save', exact: true }).click();
    await rename.waitFor({ state: 'hidden' });
    await row(page, 'Rainy afternoons').waitFor();
    await assertNoHorizontalOverflow(page, 'the Collections page');
    await shot(page, '77-collections-light-desktop');
    await closePage(page);
  });

  await check('keyboard: Move up and Move down put collections in order and keep the focus (dark, small window)', async () => {
    const page = await openPage({ viewport: SMALL, colorScheme: 'dark' });
    await page.goto(`${serverUrl()}/bookmarks/collections`);
    const up = page.getByRole('button', { name: 'Move Winter evenings up', exact: true });
    await up.focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(
      () => document.querySelector('ul[aria-label="Collections"] li')?.ariaLabel === 'Winter evenings',
    );
    // Move up can't be used at the top, so Move down has the focus now
    await page.waitForFunction(() => document.activeElement?.ariaLabel === 'Move Winter evenings down');
    await page.getByRole('status').filter({ hasText: 'Winter evenings moved to place 1 of 2' }).waitFor({ state: 'attached' });
    await page.waitForTimeout(300);
    expectEqual((await collectionsOnServer()).map((c) => c.name), ['Winter evenings', 'Rainy afternoons'], 'order');
    await assertNoHorizontalOverflow(page, 'the Collections page');
    await shot(page, '78-collections-keyboard-dark-small');
    // Enter on the name opens the collection
    await page.getByRole('link', { name: 'Winter evenings', exact: true }).focus();
    await page.keyboard.press('Enter');
    await page.waitForURL((url) => /^\/bookmarks\/collections\/\d+$/.test(url.pathname));
    await closePage(page);
  });

  await check('a collection shows cover, series, item and characters, and opens the reader or the images and notes', async () => {
    const page = await openPage({ viewport: DESKTOP_TALL, colorScheme: 'dark' });
    const { id } = (await collectionsOnServer()).find((c) => c.name === 'Winter evenings');
    await page.goto(`${serverUrl()}/bookmarks/collections/${id}`);
    const scene = row(page, 'Moonlit Workshop: Scene in chapters 3–5');
    await scene.getByText('Mira Vale, Tobin Ash, Elda Finch').waitFor();
    const list = page.getByRole('list', { name: 'Winter evenings', exact: true });
    expectEqual(
      await list.getByRole('listitem').evaluateAll((items) => items.map((item) => item.ariaLabel)),
      [
        'Moonlit Workshop: Chapter 20',
        'Moonlit Workshop: Scene in chapters 3–5',
        'Harbor Lights (Uncensored): Chapter 2',
        'Harbor Lights (Uncensored): Chapter 99',
      ],
      'items in their order',
    );
    await page.waitForFunction(() => [...document.querySelectorAll('ul li img')].every((img) => img.complete));
    await assertNoHorizontalOverflow(page, 'the collection');
    await shot(page, '79-collection-dark-desktop');

    // the source doesn't have chapter 99, so its images and notes open
    const missing = row(page, 'Harbor Lights (Uncensored): Chapter 99');
    await missing.getByText("This source doesn't have chapter 99.").waitFor();
    await missing.getByRole('button', { name: 'Images and notes of Chapter 99', exact: true }).click();
    const memory = page.getByRole('dialog', { name: 'Chapter 99', exact: true });
    await memory.getByRole('textbox', { name: 'Note for chapter 99', exact: true }).waitFor();
    await page.keyboard.press('Escape');
    await memory.waitFor({ state: 'hidden' });

    // the cover opens the series, the item the reader
    await row(page, 'Moonlit Workshop: Chapter 20').getByRole('link', { name: 'Open Moonlit Workshop', exact: true }).waitFor();
    await row(page, 'Moonlit Workshop: Chapter 20')
      .getByRole('link', { name: 'Read chapter 20 (Chapter 20)', exact: true })
      .click();
    await page.waitForURL((url) => url.pathname.startsWith(`/manga/${moonlit}/chapter/`));
    await closePage(page);
  });

  await check('items are put in order with the keyboard and removed from the collection, keeping their bookmark', async () => {
    const page = await openPage({ viewport: SMALL });
    const { id } = (await collectionsOnServer()).find((c) => c.name === 'Winter evenings');
    await page.goto(`${serverUrl()}/bookmarks/collections/${id}`);
    const up = page.getByRole('button', { name: 'Move Harbor Lights (Uncensored): Chapter 2 up', exact: true });
    await up.focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.activeElement?.ariaLabel === 'Move Harbor Lights (Uncensored): Chapter 2 up');
    await page.waitForTimeout(300);
    expectEqual(
      await itemsOf('Winter evenings'),
      [`${moonlit}/20/0`, `${harbor}/2/0`, `${moonlit}/3/2002`, `${harbor}/99/0`],
      'items after Move up',
    );

    await page
      .getByRole('button', { name: 'Remove Moonlit Workshop: Chapter 20 from the collection', exact: true })
      .click();
    await row(page, 'Moonlit Workshop: Chapter 20').waitFor({ state: 'hidden' });
    expectEqual((await bookmarkOf(moonlit, 20)).typeIds, [favorite], 'types of chapter 20');
    await assertNoHorizontalOverflow(page, 'the collection');
    await shot(page, '80-collection-items-light-small');
    await closePage(page);
  });

  await check('a bookmark that loses its last type leaves its collections; a deleted collection keeps its bookmarks', async () => {
    const page = await openPage({ viewport: tall });
    await openSeries(page, moonlit);
    const panel = await openScenes(page);
    const remove = panel.getByRole('button', { name: 'Remove "Favorite" from the scene in chapters 3–5', exact: true });
    await scrollToTop(page, remove);
    await remove.click();
    await panel.getByRole('button', { name: 'Bookmark the scene in chapters 3–5 as "Favorite"', exact: true }).waitFor();
    expectEqual(await itemsOf('Winter evenings'), [`${harbor}/2/0`, `${harbor}/99/0`], 'items after the bookmark went');

    await page.goto(`${serverUrl()}/bookmarks/collections`);
    await row(page, 'Winter evenings').getByText('2 items', { exact: true }).waitFor();
    await row(page, 'Winter evenings').getByRole('button', { name: 'Delete Winter evenings', exact: true }).click();
    const confirm = page.getByRole('dialog', { name: 'Delete collection', exact: true });
    await confirm.getByText('Delete "Winter evenings"? Everything in it stays bookmarked.').waitFor();
    await shot(page, '81-delete-collection-light-desktop');
    await confirm.getByRole('button', { name: 'Delete', exact: true }).click();
    await confirm.waitFor({ state: 'hidden' });
    await row(page, 'Winter evenings').waitFor({ state: 'hidden' });
    expectEqual((await collectionsOnServer()).map((c) => c.name), ['Rainy afternoons'], 'collections left');
    expectEqual((await bookmarkOf(harbor, 2)).typeIds, [favorite], 'types of chapter 2 of Harbor Lights');
    await closePage(page);
  });
}
