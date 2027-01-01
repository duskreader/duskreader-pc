// Browser checks for feature 8 of the pc-features branch: similar series, with what they have in common. Called by
// pc-features.mjs (runPcFeatureChecks). Screenshots 82 to 86. Made-up data only, from tools/pornhwadb-standin.
//
// Until the new series page layout gives it a Similar tab, the panel is shown by the "Similar series" button below the
// PornhwaDB section (DuskreaderSeriesPageHookIn); only openSimilar() and similarButton() need to change for the tab.
//
// Copyright (C) Contributors to the Duskreader project
//
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { setStandinMode } from './environment.mjs';
import { DESKTOP_TALL, SMALL } from './pc-features.mjs';

const similarButton = (page) => page.getByRole('button', { name: 'Similar series' });
const similarPanel = (page) => page.getByRole('region', { name: 'Similar series' });

/** Shows the similar series of the open series page and gives their panel. */
async function openSimilar(page) {
  const button = similarButton(page);
  await scrollIntoView(page, button);
  if ((await button.getAttribute('aria-expanded')) !== 'true') {
    await button.click();
  }
  return similarPanel(page);
}

/** Scrolls so the element is near the top of the window, below the app bar (like run.mjs's scrollToTop). */
async function scrollIntoView(page, locator) {
  await locator.evaluate((element) => element.scrollIntoView({ block: 'start' }));
  await page.evaluate(() => window.scrollBy(0, -72));
}

export async function similarSeriesChecks(t, ctx) {
  const { check, expect, expectEqual, openPage, closePage, shot, assertNoHorizontalOverflow } = t;
  const { ids, openSeries } = ctx;
  console.log('Similar series');
  const moonlit = ids['Moonlit Workshop'];
  const harbor = ids['Harbor Lights (Uncensored)'];

  // Harbor Lights is matched once its page was opened; Paper Cranes is found by its match, or by its title if its
  // page was never opened
  const warmUp = await openPage();
  await openSeries(warmUp, harbor);
  await closePage(warmUp);

  await check('similar series list what they have in common, without the series itself', async () => {
    const page = await openPage({ viewport: DESKTOP_TALL });
    await openSeries(page, moonlit);
    expectEqual(await similarButton(page).getAttribute('aria-expanded'), 'false', 'similar series shown at first');
    const panel = await openSimilar(page);
    const list = panel.getByRole('list', { name: 'Similar series' });
    await list.waitFor();
    const rows = list.getByRole('link');
    expectEqual(await rows.count(), 3, 'similar series');
    const texts = await rows.allInnerTexts();
    expect(texts[0].includes('Clocktower Lanes') && texts[0].includes('Same artist • 3 shared tags'), texts[0]);
    expect(!texts[0].includes('In library'), 'Clocktower Lanes is not in the library');
    expect(texts[1].includes('Harbor Lights') && texts[1].includes('2 shared tags') && texts[1].includes('In library'), texts[1]);
    expect(texts[2].includes('Paper Cranes') && texts[2].includes('1 shared tag') && texts[2].includes('In library'), texts[2]);
    expect(!texts.some((text) => text.includes('Moonlit Workshop')), 'the series itself is listed');
    await scrollIntoView(page, similarButton(page));
    await shot(page, '82-similar-light-desktop');
    await closePage(page);
  });

  await check('a similar series in the library opens its entry, another one searches the sources', async () => {
    const page = await openPage();
    await openSeries(page, moonlit);
    let panel = await openSimilar(page);
    await panel.getByRole('link', { name: /Harbor Lights/ }).click();
    await page.waitForURL((url) => url.pathname === `/manga/${harbor}`);

    await openSeries(page, moonlit);
    panel = await openSimilar(page);
    await panel.getByRole('link', { name: /Clocktower Lanes/ }).click();
    await page.waitForURL((url) => url.pathname === '/sources/all/search' && url.searchParams.get('query') === 'Clocktower Lanes');
    await closePage(page);
  });

  await check('similar series in dark mode and a small window', async () => {
    const page = await openPage({ viewport: SMALL, colorScheme: 'dark' });
    await openSeries(page, moonlit);
    const panel = await openSimilar(page);
    await panel.getByRole('list', { name: 'Similar series' }).waitFor();
    await assertNoHorizontalOverflow(page, 'the similar series');
    await shot(page, '83-similar-dark-small');
    await closePage(page);
  });

  await check('keyboard: similar series and their links work without a mouse', async () => {
    const page = await openPage({ viewport: SMALL });
    await openSeries(page, moonlit);
    const button = similarButton(page);
    await scrollIntoView(page, button);
    await button.focus();
    await page.keyboard.press('Enter');
    const panel = similarPanel(page);
    await panel.getByRole('list', { name: 'Similar series' }).waitFor();
    expectEqual(await button.getAttribute('aria-expanded'), 'true', 'the button after Enter');
    let reached = false;
    for (let i = 0; i < 10 && !reached; i += 1) {
      await page.keyboard.press('Tab');
      reached = await page.evaluate(() => document.activeElement?.textContent?.includes('Clocktower Lanes') ?? false);
    }
    expect(reached, 'Tab never reached the first similar series');
    await shot(page, '84-similar-focus-light-small');
    await page.keyboard.press('Enter');
    await page.waitForURL((url) => url.pathname === '/sources/all/search');
    await closePage(page);
  });

  await check('a series with nothing in common says so, and an unmatched one has no Similar series button', async () => {
    const page = await openPage({ colorScheme: 'dark' });
    await openSeries(page, ids['Lantern Street']);
    const panel = await openSimilar(page);
    await panel.getByText('No similar series found.').waitFor();
    await openSeries(page, ids['Unknown Title']);
    await page.getByText("This series wasn't matched with a series on PornhwaDB.").waitFor();
    expectEqual(await similarButton(page).count(), 0, 'Similar series buttons without a match');
    await closePage(page);
  });

  await check('offline, too many requests and a rejected key are explained, and Retry works', async () => {
    const page = await openPage();
    try {
      // the details are stored, so the section still shows them while PornhwaDB can't be asked
      await openSeries(page, moonlit);
      await setStandinMode('offline');
      const panel = await openSimilar(page);
      await panel.getByText("PornhwaDB can't be reached. Try again later.").waitFor();
      await scrollIntoView(page, similarButton(page));
      await shot(page, '85-similar-offline-light-desktop');
      await setStandinMode('normal');
      await panel.getByRole('button', { name: 'Retry' }).click();
      await panel.getByRole('list', { name: 'Similar series' }).waitFor();

      await setStandinMode('rejected');
      await openSeries(page, moonlit);
      const rejected = await openSimilar(page);
      await rejected.getByText('PornhwaDB rejected your API key. Check it in the settings.').waitFor();
      await rejected.getByRole('link', { name: 'Open PornhwaDB settings' }).waitFor();
      await scrollIntoView(page, similarButton(page));
      await shot(page, '86-similar-key-rejected-light-desktop');

      await setStandinMode('ratelimit');
      await openSeries(page, moonlit);
      const limited = await openSimilar(page);
      await limited.getByText("can't take more requests right now").waitFor();
    } finally {
      await setStandinMode('normal');
      await closePage(page);
    }
    // the server sends nothing to PornhwaDB until the stand-in's Retry-After has passed
    await new Promise((r) => setTimeout(r, 2500));
  });
}
