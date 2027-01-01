// Browser checks for the features added on the pc-features branch, one group per feature, run after the first
// version's checks by run.mjs. Made-up data only, like the rest of the browser test.
//
// Copyright (C) Contributors to the Duskreader project
//
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { graphql, serverUrl, STANDIN_KEY } from './environment.mjs';

const DESKTOP = { width: 1440, height: 900 };
const SMALL = { width: 390, height: 844 };

/**
 * @param t the test helpers of run.mjs (check, expect, openPage, shot…)
 * @param ctx the test library and page helpers (ids, openSeries…)
 */
export async function runPcFeatureChecks(t, ctx) {
  // the first version's checks end with a working key, but each group also works on its own
  await ctx.setApiKey(STANDIN_KEY);
  await brandingChecks(t, ctx);
  await sceneReaderChecks(t, ctx);
  await characterLineChecks(t, ctx);
  await bookmarkChecks(t, ctx);
}

/** The chapters of an entry as the server has them. */
async function chaptersOf(mangaId) {
  const data = await graphql(
    `query ($id: Int!) { chapters(condition: { mangaId: $id }) { nodes { id name chapterNumber sourceOrder } } }`,
    { id: mangaId },
  );
  return data.chapters.nodes;
}

// --- 1. Duskreader name and icon --------------------------------------------------------------------------------

async function brandingChecks(t) {
  const { check, expect, expectEqual, openPage, closePage, shot, assertNoHorizontalOverflow } = t;
  console.log('Duskreader name and icon');

  await check('the browser tab, app bar and web app are named Duskreader', async () => {
    const page = await openPage();
    await page.goto(`${serverUrl()}/library`);
    await page.waitForFunction(() => document.title.endsWith(' - Duskreader'));
    const manifest = await (await fetch(`${serverUrl()}/site.webmanifest`)).json();
    expectEqual([manifest.name, manifest.short_name], ['Duskreader', 'Duskreader'], 'web app names');
    const icons = await page.evaluate(() =>
      [...document.querySelectorAll('link[rel~="icon"], link[rel="apple-touch-icon"]')].map((link) => link.href),
    );
    expect(icons.length >= 3, `only ${icons.length} icon links`);
    for (const href of [...icons, ...manifest.icons.map((icon) => new URL(icon.src, `${serverUrl()}/`).href)]) {
      const response = await fetch(href);
      expect(response.ok, `${href} answered ${response.status}`);
    }
    // the 96 px icon is Duskreader's: cream corners, not Suwayomi's transparent circle
    const png = Buffer.from(await (await fetch(`${serverUrl()}/favicon-96x96.png`)).arrayBuffer());
    expectEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [96, 96], 'size of favicon-96x96.png');
    expect(!(await page.locator('body').innerText()).includes('Suwayomi'), 'the library page shows the name Suwayomi');
    await closePage(page);
  });

  for (const [colorScheme, viewport, size] of [
    ['light', DESKTOP, 'desktop'],
    ['dark', SMALL, 'small'],
  ]) {
    await check(`About shows Duskreader, the unofficial notice and the Suwayomi credits (${colorScheme}, ${size})`, async () => {
      const page = await openPage({ viewport, colorScheme });
      await page.goto(`${serverUrl()}/about`);
      await page.getByText('Duskreader for PC', { exact: true }).waitFor();
      await page.getByText(/Unofficial and unfinished\. Built on Suwayomi/).waitFor();
      const suwayomi = page.getByRole('link', { name: 'Suwayomi', exact: true });
      expectEqual(await suwayomi.getAttribute('href'), 'https://github.com/Suwayomi', 'the Suwayomi credit link');
      await page.getByRole('link', { name: 'Duskreader for Android' }).waitFor();
      // Suwayomi's own server and web interface details are still listed
      await page.getByText('Server version', { exact: true }).waitFor();
      const logo = page.locator('img[src*="duskreader-icon"]').first();
      expect((await logo.boundingBox()).width >= 40, 'the Duskreader icon is not shown');
      await assertNoHorizontalOverflow(page, 'the About page');
      await shot(page, `40-about-duskreader-${colorScheme}-${size}`);
      await closePage(page);
    });
  }

  await check('keyboard: Tab reaches the credit links on About', async () => {
    const page = await openPage({ colorScheme: 'dark' });
    await page.goto(`${serverUrl()}/about`);
    await page.getByText('Duskreader for PC', { exact: true }).waitFor();
    let reached = false;
    for (let i = 0; i < 40 && !reached; i += 1) {
      await page.keyboard.press('Tab');
      reached = await page.evaluate(() => document.activeElement?.textContent === 'Suwayomi');
    }
    expect(reached, 'Tab never reached the Suwayomi link');
    await closePage(page);
  });
}

// --- 2. Scenes open their chapter in the reader -----------------------------------------------------------------

async function sceneReaderChecks(t, ctx) {
  const { check, expect, expectEqual, openPage, closePage, shot, section, scrollToTop, assertNoHorizontalOverflow } = t;
  const { ids, openSeries } = ctx;
  console.log('Scenes open the reader');
  const moonlit = ids['Moonlit Workshop'];
  const moonlitChapters = await chaptersOf(moonlit);
  const readerUrl = (chapterNumber) => {
    const chapter = moonlitChapters.find((c) => c.chapterNumber === chapterNumber);
    return `/manga/${moonlit}/chapter/${chapter.sourceOrder}`;
  };

  await check('clicking a scene opens its chapter in the reader', async () => {
    const page = await openPage({ viewport: { width: 1440, height: 1600 } });
    await openSeries(page, moonlit);
    const link = section(page).getByRole('link', { name: 'Read chapter 1 (Chapter 1)' });
    await scrollToTop(page, link);
    await shot(page, '41-scene-links-light-desktop');
    await link.click();
    await page.waitForURL((url) => url.pathname === readerUrl(1));
    // the reader shows the generated test page of that chapter
    await page.locator('img[src*="/chapter/"], img[src*="/page/"]').first().waitFor();
    await closePage(page);
  });

  await check('a scene over several chapters opens the first, and 7.5 opens chapter 7.5', async () => {
    const page = await openPage({ viewport: { width: 1440, height: 2400 }, colorScheme: 'dark' });
    await openSeries(page, moonlit);
    await section(page).getByRole('button', { name: 'Show all 10 scenes' }).click();
    await section(page).getByRole('link', { name: 'Read chapter 3 (Chapters 3–5)' }).waitFor();
    await section(page).getByRole('link', { name: 'Read chapter 7.5 (Chapter 7.5)' }).click();
    await page.waitForURL((url) => url.pathname === readerUrl(7.5));
    await closePage(page);
  });

  await check('keyboard: Enter on a scene opens its chapter (dark, small window)', async () => {
    const page = await openPage({ viewport: SMALL, colorScheme: 'dark' });
    await openSeries(page, moonlit);
    const link = section(page).getByRole('link', { name: 'Read chapter 1 (Chapter 1)' });
    await link.focus();
    await scrollToTop(page, link);
    await assertNoHorizontalOverflow(page, 'the series page with scene links');
    await shot(page, '42-scene-link-focus-dark-small');
    await page.keyboard.press('Enter');
    await page.waitForURL((url) => url.pathname === readerUrl(1));
    await closePage(page);
  });

  await check('a scene whose chapters the source lacks says so and has no link', async () => {
    const page = await openPage({ viewport: SMALL });
    await openSeries(page, ids['Harbor Lights (Uncensored)']);
    const region = section(page);
    await region.getByRole('link', { name: 'Read chapter 2 (Chapter 2)' }).waitFor();
    const note = region.getByText("This source doesn't have chapters 5–6, so the scene can't be opened.");
    await note.waitFor();
    expectEqual(await region.getByRole('link', { name: /Chapters 5–6/ }).count(), 0, 'links to chapters 5–6');
    await scrollToTop(page, note);
    await shot(page, '43-scene-missing-chapter-light-small');
    await closePage(page);

    const dark = await openPage({ colorScheme: 'dark' });
    await openSeries(dark, ids['Paper Cranes']);
    await section(dark).getByText("This source doesn't have chapter 4, so the scene can't be opened.").waitFor();
    expect(
      await section(dark).getByRole('link', { name: 'Read chapter 1 (Chapter 1)' }).isVisible(),
      'chapter 1 of Paper Cranes has no link',
    );
    await closePage(dark);
  });
}

// --- 3. Coloured character lines in the chapter list -------------------------------------------------------------

async function characterLineChecks(t, ctx) {
  const { check, expect, expectEqual, openPage, closePage, shot, assertNoHorizontalOverflow } = t;
  const { ids, openSeries, chapterHeading } = ctx;
  console.log('Character lines');
  const moonlit = ids['Moonlit Workshop'];
  const lines = (page) => page.getByRole('img', { name: /^Characters with scenes here:/ });
  const linesOf = (page, label) => page.getByRole('img', { name: `Characters with scenes here: ${label}` });
  const tall = { width: 1440, height: 2000 };

  await check('the chapter list shows a line for each character with a scene in that chapter', async () => {
    const page = await openPage({ viewport: tall });
    await openSeries(page, moonlit);
    await linesOf(page, 'Chapter 1: Mira Vale, Tobin Ash').waitFor();
    await linesOf(page, 'Chapters 3–5: Mira Vale, Tobin Ash, Elda Finch').first().waitFor();
    // chapters 3, 4 and 5 are one scene, so three rows carry its lines
    expectEqual(await linesOf(page, 'Chapters 3–5: Mira Vale, Tobin Ash, Elda Finch').count(), 3, 'rows of chapters 3–5');
    // chapters 2, 6… without a scene have no lines: 21 chapters, 13 of them in a scene
    expectEqual(await lines(page).count(), 13, 'rows with lines');
    // one bar per character in chapter 4's row
    const bars = await linesOf(page, 'Chapters 3–5: Mira Vale, Tobin Ash, Elda Finch')
      .nth(1)
      .evaluate((element) => element.children.length);
    expectEqual(bars, 3, 'bars next to chapter 4');
    // the lines of a scene over several chapters run on through the space between the cards
    const [top, middle] = await Promise.all(
      [0, 1].map((n) =>
        linesOf(page, 'Chapters 3–5: Mira Vale, Tobin Ash, Elda Finch')
          .nth(n)
          .evaluate((element) => {
            const bar = element.children[0].getBoundingClientRect();
            return { top: bar.top, bottom: bar.bottom };
          }),
      ),
    );
    expect(Math.abs(top.bottom - middle.top) <= 1, `a gap of ${middle.top - top.bottom}px between the rows of one scene`);
    await chapterHeading(page).scrollIntoViewIfNeeded();
    await shot(page, '44-character-lines-light-desktop');
    await closePage(page);
  });

  await check('hovering over the lines shows the names with their colours', async () => {
    const page = await openPage({ viewport: tall, colorScheme: 'dark' });
    await openSeries(page, moonlit);
    await linesOf(page, 'Chapter 10: Tobin Ash, Elda Finch, Rowan Pike').hover();
    const tooltip = page.getByRole('tooltip');
    await tooltip.waitFor();
    const text = await tooltip.innerText();
    for (const part of ['Chapter 10', 'Tobin Ash', 'Elda Finch', 'Rowan Pike']) {
      expect(text.includes(part), `the tooltip has no "${part}": ${text}`);
    }
    const dots = await tooltip.locator('[aria-hidden="true"]').evaluateAll((elements) =>
      elements.map((element) => getComputedStyle(element).backgroundColor),
    );
    expectEqual(new Set(dots).size, 3, 'different colours of the three characters');
    await shot(page, '45-character-lines-hover-dark-desktop');
    await closePage(page);
  });

  await check('keyboard: Tab reaches the lines and focus shows the names (small window)', async () => {
    const page = await openPage({ viewport: SMALL });
    await openSeries(page, moonlit);
    const target = linesOf(page, 'Chapter 20: Mira Vale, Tobin Ash, Elda Finch, Rowan Pike');
    // the list starts with chapter 20; Tab from the chapter list's heading area until its lines have the focus
    await chapterHeading(page).scrollIntoViewIfNeeded();
    await page.locator('body').focus();
    let reached = false;
    for (let i = 0; i < 80 && !reached; i += 1) {
      await page.keyboard.press('Tab');
      reached = await target.evaluate((element) => element === document.activeElement).catch(() => false);
    }
    expect(reached, 'Tab never reached the lines of chapter 20');
    await page.getByRole('tooltip').filter({ hasText: 'Rowan Pike' }).waitFor();
    await assertNoHorizontalOverflow(page, 'the chapter list with lines');
    await shot(page, '46-character-lines-focus-light-small');
    await closePage(page);
  });

  await check('series without scenes, or without a match, have no lines', async () => {
    const page = await openPage();
    for (const title of ['Lantern Street', 'Quiet Garden', 'Unknown Title', 'Paper Cranes']) {
      await openSeries(page, ids[title]);
      await page.waitForTimeout(300);
      expectEqual(await lines(page).count(), 0, `rows with lines on ${title}`);
    }
    await closePage(page);
  });
}

// --- 4. Bookmarks with the user's own types, and the Bookmarks page -----------------------------------------------

const SAVED_QUERY = `query ($id: Int!) {
  duskreaderSaved(mangaId: $id) { bookmarks { chapterNumber sceneId typeIds } }
  duskreaderBookmarkTypes { lastTypeId types { id name } }
}`;

async function savedOf(mangaId) {
  const data = await graphql(SAVED_QUERY, { id: mangaId });
  return { bookmarks: data.duskreaderSaved.bookmarks, types: data.duskreaderBookmarkTypes.types };
}

async function setBookmark(target, typeIds) {
  await graphql(
    `mutation ($input: SetDuskreaderBookmarkInput!) { setDuskreaderBookmark(input: $input) { lastTypeId } }`,
    { input: { target, typeIds } },
  );
}

async function chapterFlag(mangaId, chapterNumber) {
  const data = await graphql(
    `query ($id: Int!) { chapters(condition: { mangaId: $id }) { nodes { chapterNumber isBookmarked } } }`,
    { id: mangaId },
  );
  return data.chapters.nodes.find((chapter) => chapter.chapterNumber === chapterNumber).isBookmarked;
}

async function bookmarkChecks(t, ctx) {
  const { check, expect, expectEqual, openPage, closePage, shot, section, scrollToTop, assertNoHorizontalOverflow } = t;
  const { ids, openSeries } = ctx;
  console.log('Bookmarks');
  const moonlit = ids['Moonlit Workshop'];
  const harbor = ids['Harbor Lights (Uncensored)'];
  const tall = { width: 1440, height: 1600 };
  const typeId = async (name) => (await savedOf(moonlit)).types.find((type) => type.name === name)?.id;

  await check('clicking the bookmark of a chapter marks it as Favorite, also for Suwayomi', async () => {
    const page = await openPage({ viewport: tall });
    await openSeries(page, moonlit);
    await page.getByRole('button', { name: 'Bookmark chapter 20 as "Favorite"', exact: true }).click();
    await page.getByRole('button', { name: 'Remove "Favorite" from chapter 20', exact: true }).waitFor();
    // the chapter card was not opened by the click
    expect(!page.url().includes('/chapter/'), `the click opened ${page.url()}`);
    const { bookmarks, types } = await savedOf(moonlit);
    const favorite = types.find((type) => type.name === '');
    expectEqual(bookmarks, [{ chapterNumber: 20, sceneId: '0', typeIds: [favorite.id] }], 'bookmarks of Moonlit Workshop');
    expectEqual(await chapterFlag(moonlit, 20), true, 'Suwayomi bookmark of chapter 20');
    // kept on the server: a new page sees it
    const other = await openPage({ viewport: tall });
    await openSeries(other, moonlit);
    await other.getByRole('button', { name: 'Remove "Favorite" from chapter 20', exact: true }).waitFor();
    await shot(other, '47-bookmark-chapter-light-desktop');
    await closePage(other);
    await closePage(page);
  });

  await check('a new bookmark type can be made and picked for a scene from the menu', async () => {
    const page = await openPage({ viewport: tall, colorScheme: 'dark' });
    await openSeries(page, moonlit);
    const menuButton = section(page).getByRole('button', { name: 'Bookmark types of the scene in chapter 1', exact: true });
    await scrollToTop(page, menuButton);
    await menuButton.click();
    await page.getByRole('menuitem', { name: 'Manage bookmark types…', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Bookmark types', exact: true });
    await dialog.getByRole('textbox', { name: 'New type', exact: true }).fill('Reread');
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await dialog.getByRole('listitem').filter({ hasText: 'Reread' }).waitFor();
    // names are unique, whatever the case
    await dialog.getByRole('textbox', { name: 'New type', exact: true }).fill('reREAD');
    await dialog.getByText('This type already exists').waitFor();
    expect(await dialog.getByRole('button', { name: 'Add', exact: true }).isDisabled(), 'Add works for a name that exists');
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });

    await menuButton.click();
    const menu = page.getByRole('menu', { name: 'Bookmark types of the scene in chapter 1', exact: true });
    await menu.getByRole('menuitemcheckbox', { name: 'Reread', exact: true }).click();
    await page.keyboard.press('Escape');
    await section(page).getByRole('button', { name: 'Remove "Reread" from the scene in chapter 1', exact: true }).waitFor();
    const reread = await typeId('Reread');
    const scene = (await savedOf(moonlit)).bookmarks.find((bookmark) => bookmark.sceneId !== '0');
    expect(scene, 'no scene bookmark on the server');
    expectEqual([scene.chapterNumber, scene.typeIds], [1, [reread]], 'the scene bookmark');
    // a scene bookmark does not set Suwayomi's flag of the chapter
    expectEqual(await chapterFlag(moonlit, 1), false, 'Suwayomi bookmark of chapter 1');
    // the last picked type is what a plain click uses next
    await page.getByRole('button', { name: 'Bookmark chapter 19 as "Reread"', exact: true }).waitFor();
    await menuButton.click();
    await shot(page, '48-bookmark-types-menu-dark-desktop');
    await page.keyboard.press('Escape');
    await closePage(page);
  });

  await check('the Bookmarks page lists bookmarks by series, with search, filters and sorting', async () => {
    // a second series, one chapter the source doesn't have
    await setBookmark({ mangaId: harbor, chapterNumber: 2 }, [await typeId('')]);
    await setBookmark({ mangaId: harbor, chapterNumber: 99 }, [await typeId('Reread')]);
    const page = await openPage({ viewport: DESKTOP_TALL });
    await page.goto(`${serverUrl()}/bookmarks`);
    const moonlitGroup = page.getByRole('region', { name: 'Moonlit Workshop', exact: true });
    const harborGroup = page.getByRole('region', { name: 'Harbor Lights (Uncensored)', exact: true });
    await moonlitGroup.getByText('Scene in chapter 1', { exact: true }).waitFor();
    await moonlitGroup.getByRole('heading', { name: 'Chapter 20', exact: true }).waitFor();
    await harborGroup.getByText("This source doesn't have chapter 99.").waitFor();
    await moonlitGroup.getByRole('link', { name: 'Read chapter 1 (Scene in chapter 1)', exact: true }).waitFor();

    const groupOrder = () =>
      page.locator('section[aria-label]').evaluateAll((sections) => sections.map((s) => s.ariaLabel));
    const sortBy = async (name) => {
      await page.getByRole('combobox', { name: 'Sort by', exact: true }).click();
      await page.getByRole('option', { name }).click();
    };
    await sortBy('Title');
    expectEqual(await groupOrder(), ['Harbor Lights (Uncensored)', 'Moonlit Workshop'], 'groups sorted by title');
    await setBookmark({ mangaId: moonlit, chapterNumber: 10 }, [await typeId('')]);
    await page.reload();
    await moonlitGroup.getByRole('heading', { name: 'Chapter 10', exact: true }).waitFor();
    await sortBy('Most bookmarks');
    expectEqual(await groupOrder(), ['Moonlit Workshop', 'Harbor Lights (Uncensored)'], 'groups sorted by count');
    await page.reload();
    await moonlitGroup.waitFor();
    expectEqual(await groupOrder(), ['Moonlit Workshop', 'Harbor Lights (Uncensored)'], 'sort kept after reload');

    // search finds scene descriptions and character names
    const search = page.getByRole('searchbox', { name: 'Search series, chapters, characters, tags', exact: true });
    await search.fill('quiet talk');
    await harborGroup.waitFor({ state: 'hidden' });
    expectEqual(await moonlitGroup.getByRole('heading', { level: 4 }).count(), 1, 'items found for "quiet talk"');
    await search.fill('nothing like this');
    await page.getByText('No bookmarks match.').waitFor();
    await search.fill('');

    const filters = page.getByRole('list', { name: 'Filters', exact: true });
    await filters.getByRole('button', { name: 'Reread', exact: true }).click();
    expectEqual(await filters.getByRole('button', { name: 'Reread', exact: true }).getAttribute('aria-pressed'), 'true', 'Reread filter');
    await moonlitGroup.getByText('Scene in chapter 1', { exact: true }).waitFor();
    expectEqual(await moonlitGroup.getByRole('heading', { name: 'Chapter 20', exact: true }).count(), 0, 'chapter 20 with the Reread filter');
    await harborGroup.getByText("This source doesn't have chapter 99.").waitFor();
    await filters.getByRole('button', { name: 'All', exact: true }).click();
    await assertNoHorizontalOverflow(page, 'the Bookmarks page');
    await shot(page, '49-bookmarks-page-light-desktop');

    await moonlitGroup.getByRole('link', { name: 'Read chapter 20 (Chapter 20)', exact: true }).click();
    await page.waitForURL((url) => url.pathname.startsWith(`/manga/${moonlit}/chapter/`));
    await closePage(page);
  });

  await check('keyboard: bookmark from the menu and use the Bookmarks page (dark, small window)', async () => {
    const page = await openPage({ viewport: SMALL, colorScheme: 'dark' });
    await openSeries(page, moonlit);
    const menuButton = page.getByRole('button', { name: 'Bookmark types of chapter 19', exact: true });
    await menuButton.focus();
    await page.keyboard.press('Enter');
    const menu = page.getByRole('menu', { name: 'Bookmark types of chapter 19', exact: true });
    await menu.waitFor();
    // the first item, Favorite, has the focus
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /^Remove "Favorite" from chapter 19$/ }).waitFor();
    expectEqual(await chapterFlag(moonlit, 19), true, 'Suwayomi bookmark of chapter 19');

    await page.goto(`${serverUrl()}/bookmarks`);
    const search = page.getByRole('searchbox', { name: 'Search series, chapters, characters, tags', exact: true });
    await search.waitFor();
    await search.focus();
    await page.keyboard.type('Harbor');
    await page.getByRole('region', { name: 'Moonlit Workshop', exact: true }).waitFor({ state: 'hidden' });
    await page.getByRole('region', { name: 'Harbor Lights (Uncensored)', exact: true }).waitFor();
    await assertNoHorizontalOverflow(page, 'the Bookmarks page');
    await shot(page, '50-bookmarks-search-dark-small');
    await closePage(page);
  });

  await check('deleting a type keeps bookmarked chapters and removes scenes with only that type', async () => {
    const page = await openPage({ viewport: SMALL });
    await page.goto(`${serverUrl()}/bookmarks`);
    await page.getByRole('button', { name: 'Types', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Bookmark types', exact: true });
    await dialog.getByRole('button', { name: 'Delete Reread', exact: true }).click();
    const confirm = page.getByRole('dialog', { name: 'Delete bookmark type', exact: true });
    await confirm.getByText(/Delete "Reread"\? Chapters with it stay bookmarked/).waitFor();
    await shot(page, '51-delete-bookmark-type-light-small');
    await confirm.getByRole('button', { name: 'Delete', exact: true }).click();
    await confirm.waitFor({ state: 'hidden' });
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    const moonlitGroup = page.getByRole('region', { name: 'Moonlit Workshop', exact: true });
    await moonlitGroup.getByRole('heading', { name: 'Chapter 20', exact: true }).waitFor();
    await moonlitGroup.getByText('Scene in chapter 1', { exact: true }).waitFor({ state: 'hidden' });
    expectEqual(await typeId('Reread'), undefined, 'the Reread type on the server');
    const { bookmarks } = await savedOf(moonlit);
    expect(bookmarks.every((bookmark) => bookmark.sceneId === '0'), 'a scene bookmark is left');
    // Favorite can't be deleted
    await page.getByRole('button', { name: 'Types', exact: true }).click();
    expectEqual(await dialog.getByRole('button', { name: /^Delete/ }).count(), 0, 'delete buttons left');
    await closePage(page);
  });

  await check('removing the last type of a chapter also removes Suwayomi\'s bookmark', async () => {
    const page = await openPage({ viewport: tall });
    await openSeries(page, moonlit);
    await page.getByRole('button', { name: 'Remove "Favorite" from chapter 10', exact: true }).click();
    await page.getByRole('button', { name: 'Bookmark chapter 10 as "Favorite"', exact: true }).waitFor();
    expectEqual(await chapterFlag(moonlit, 10), false, 'Suwayomi bookmark of chapter 10');
    await closePage(page);
  });
}

const DESKTOP_TALL = { width: 1440, height: 1400 };
