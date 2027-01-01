// Browser checks for the features added on the pc-features branch, one group per feature, run after the first
// version's checks by run.mjs. Made-up data only, like the rest of the browser test.
//
// Copyright (C) Contributors to the Duskreader project
//
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { serverUrl } from './environment.mjs';

const DESKTOP = { width: 1440, height: 900 };
const SMALL = { width: 390, height: 844 };

/**
 * @param t the test helpers of run.mjs (check, expect, openPage, shot…)
 * @param ctx the test library and page helpers (ids, openSeries…)
 */
export async function runPcFeatureChecks(t, ctx) {
  await brandingChecks(t, ctx);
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
