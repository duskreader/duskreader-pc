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
