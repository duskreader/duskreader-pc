// Browser checks for feature 9 of the pc-features branch: ratings and reviews (rate and favourite a series on
// PornhwaDB, read its reviews). Called by pc-features.mjs (runPcFeatureChecks). Screenshots 87 to 96. Made-up data
// only, from tools/pornhwadb-standin.
//
// The "Rate and reviews" button is shown below the PornhwaDB section (DuskreaderSeriesPageHookIn) until the new series
// page layout places it; only rateButton() needs to change then.
//
// Copyright (C) Contributors to the Duskreader project
//
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { serverUrl, setStandinMode, standinUrl, STANDIN_KEY } from './environment.mjs';
import { SMALL } from './pc-features.mjs';

const rateButton = (page) => page.getByRole('button', { name: 'Rate and reviews' });

/** Reads the made-up user's library straight from the stand-in, to check what the app sent: "101/rating" etc. */
async function standinLibrary(path) {
  const response = await fetch(`${standinUrl()}/api/v1/me/tracking/${path}`, { headers: { 'X-API-Key': STANDIN_KEY } });
  return (await response.json()).data;
}

async function standinLibraryItem(seriesId) {
  const response = await fetch(`${standinUrl()}/api/v1/me/tracking?ids=${seriesId}`, {
    headers: { 'X-API-Key': STANDIN_KEY },
  });
  return (await response.json()).data[0];
}

async function standinCall(path) {
  const response = await fetch(`${standinUrl()}/__standin/${path}`);
  if (!response.ok) {
    throw new Error(`/__standin/${path} answered ${response.status}`);
  }
}

/** Waits until check() gives true, for changes the app sends a moment later (ratings wait 0.6 s). */
async function waitUntil(check, what, timeoutMs = 6000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await check()) {
      return;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`timed out waiting for ${what}`);
}

export async function opinionChecks(t, ctx) {
  const { check, expect, expectEqual, openPage, closePage, shot, section, scrollToTop, assertNoHorizontalOverflow } = t;
  const { ids, openSeries, setApiKey } = ctx;
  console.log('Ratings and reviews');
  const moonlit = ids['Moonlit Workshop'];
  const harbor = ids['Harbor Lights (Uncensored)'];
  await standinCall('reset');

  const openDialog = async (page, mangaId) => {
    await openSeries(page, mangaId);
    const button = rateButton(page);
    await scrollToTop(page, button);
    await button.click();
    const dialog = page.getByRole('dialog', { name: /^Rate and reviews/ });
    await dialog.waitFor();
    return dialog;
  };
  const star = (dialog, label) => dialog.getByRole('radio', { name: label, exact: true });
  // the rating shown next to the stars (the stars' own labels hold the same words)
  const shownRating = (dialog) => dialog.locator('output');
  // Clicks the stars as a mouse user does: MUI picks the rating from where the pointer is, so a click on the left half
  // of a star gives half a star. (Clicking the hidden radio buttons themselves lands on the wrong half.)
  const pickStar = async (page, dialog, value) => {
    const stars = dialog.getByRole('radiogroup', { name: 'Your rating' }).locator('.MuiRating-root');
    const box = await stars.boundingBox();
    await page.mouse.click(box.x + (box.width * (value - 0.25)) / 5, box.y + box.height / 2);
  };

  await check('an unmatched series has no Rate and reviews button', async () => {
    const page = await openPage();
    await openSeries(page, ids['Unknown Title']);
    await section(page).getByText("This series wasn't matched with a series on PornhwaDB.").waitFor();
    expectEqual(await rateButton(page).count(), 0, 'Rate and reviews buttons without a match');
    await closePage(page);
  });

  await check('a series in the PornhwaDB library shows its rating, favourite and reviews', async () => {
    const page = await openPage();
    const dialog = await openDialog(page, harbor);
    await shownRating(dialog).filter({ hasText: '4.0 / 5' }).waitFor();
    expect(await star(dialog, '4.0 / 5').isChecked(), 'four stars are not picked');
    expectEqual(
      await dialog.getByRole('button', { name: 'Favourite on PornhwaDB' }).getAttribute('aria-pressed'),
      'true',
      'the favourite button',
    );
    await dialog.getByRole('article').first().waitFor();
    expectEqual(await dialog.getByRole('article').count(), 2, 'reviews of Harbor Lights');
    expectEqual(
      await dialog.getByRole('link', { name: /Write on the website/ }).getAttribute('href'),
      `${standinUrl()}/pornhwa/102/harbor-lights`,
      'the link to write a review',
    );
    expectEqual(await dialog.getByRole('button', { name: 'Show more reviews' }).count(), 0, 'Show more with 2 reviews');
    await shot(page, '87-rate-and-reviews-light-desktop');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    await closePage(page);
  });

  await check('a series outside the library is added first, then rated and made a favourite', async () => {
    const page = await openPage({ colorScheme: 'dark' });
    const dialog = await openDialog(page, moonlit);
    await dialog.getByText('Only series in your PornhwaDB library can be rated. Add this one as:').waitFor();
    await shot(page, '88-add-to-library-first-dark-desktop');
    await dialog.getByRole('button', { name: 'Plan to read' }).click();
    await shownRating(dialog).filter({ hasText: 'Not rated' }).waitFor();
    const item = await standinLibraryItem(101);
    expectEqual([item?.status, item?.isPrivate], ['plan_to_read', true], 'the series added, privately');

    await pickStar(page, dialog, 4.5);
    await shownRating(dialog).filter({ hasText: '4.5 / 5' }).waitFor();
    await waitUntil(async () => (await standinLibrary('101/rating')).rating === 4.5, 'the rating to reach PornhwaDB');
    await dialog.getByRole('button', { name: 'Favourite on PornhwaDB' }).click();
    await waitUntil(async () => (await standinLibrary('101/favorite')).favorited, 'the favourite to reach PornhwaDB');
    await closePage(page);
  });

  await check('reviews are read page by page, the newest first', async () => {
    const page = await openPage({ viewport: SMALL });
    const dialog = await openDialog(page, moonlit);
    const reviews = dialog.getByRole('article');
    await reviews.first().waitFor();
    expectEqual(await reviews.count(), 20, 'reviews on the first page');
    expect((await reviews.first().innerText()).includes('made-up review 25'), 'the newest review is not first');
    await dialog.getByRole('button', { name: 'Show more reviews' }).click();
    await waitUntil(async () => (await reviews.count()) === 25, 'the second page of reviews');
    expectEqual(await dialog.getByRole('button', { name: 'Show more reviews' }).count(), 0, 'Show more after the last page');
    await dialog.getByRole('article', { name: 'Review by Anonymous' }).first().waitFor();
    await assertNoHorizontalOverflow(page, 'the Rate and reviews dialog');
    await shot(page, '89-reviews-light-small');
    await closePage(page);
  });

  await check('keyboard: the arrow keys rate, and only the last rating is sent', async () => {
    const page = await openPage({ viewport: SMALL, colorScheme: 'dark' });
    await openSeries(page, harbor);
    const button = rateButton(page);
    await scrollToTop(page, button);
    await button.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: /^Rate and reviews/ });
    await shownRating(dialog).filter({ hasText: '4.0 / 5' }).waitFor();
    await star(dialog, '4.0 / 5').focus();
    for (let i = 0; i < 3; i += 1) {
      await page.keyboard.press('ArrowLeft');
    }
    await shownRating(dialog).filter({ hasText: '2.5 / 5' }).waitFor();
    await shot(page, '90-rating-keyboard-dark-small');
    await waitUntil(async () => (await standinLibrary('102/rating')).rating === 2.5, 'the rating from the keyboard');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    await closePage(page);
  });

  await check('a rating waiting for a moderator says so, and a rating can be removed', async () => {
    const page = await openPage();
    try {
      await standinCall('moderation/on');
      const dialog = await openDialog(page, harbor);
      await pickStar(page, dialog, 1);
      await dialog.getByText('A moderator has to accept this rating before it counts.').waitFor();
      await shot(page, '91-rating-pending-light-desktop');
      await standinCall('moderation/off');
      await dialog.getByRole('button', { name: 'Remove rating' }).click();
      await shownRating(dialog).filter({ hasText: 'Not rated' }).waitFor();
      await waitUntil(async () => (await standinLibrary('102/rating')).rating === null, 'the rating to be removed');
    } finally {
      await standinCall('moderation/off');
      await closePage(page);
    }
  });

  await check('a key with only "Catalogue: read" names the missing permission; everything else keeps working', async () => {
    const page = await openPage();
    try {
      expectEqual(await setApiKey('standin-catalogue-key'), 'CONNECTED', 'saving a catalogue-only key');
      const dialog = await openDialog(page, moonlit);
      await dialog.getByText(/doesn't have the "Library: read" permission/).waitFor();
      await dialog.getByRole('link', { name: 'Open PornhwaDB settings' }).waitFor();
      await dialog.getByRole('article').first().waitFor();
      await shot(page, '92-permission-missing-light-desktop');
      await page.keyboard.press('Escape');
      // characters, scenes and similar series still show
      await section(page).getByText('Characters (5)').waitFor();
      await page.getByRole('button', { name: 'Similar series' }).click();
      await page.getByRole('region', { name: 'Similar series' }).getByRole('list', { name: 'Similar series' }).waitFor();
    } finally {
      await setApiKey(STANDIN_KEY);
      await closePage(page);
    }
  });

  await check('a key that may only read takes a change back and names "Library: write"', async () => {
    const page = await openPage({ colorScheme: 'dark' });
    try {
      await setApiKey('standin-read-only-key');
      const dialog = await openDialog(page, harbor);
      const favourite = dialog.getByRole('button', { name: 'Favourite on PornhwaDB' });
      await favourite.waitFor();
      const before = await favourite.getAttribute('aria-pressed');
      await favourite.click();
      await dialog.getByRole('alert').filter({ hasText: /"Library: write" permission/ }).waitFor();
      expectEqual(await favourite.getAttribute('aria-pressed'), before, 'the favourite after a refused change');
      await shot(page, '93-change-refused-dark-desktop');
    } finally {
      await setApiKey(STANDIN_KEY);
      await closePage(page);
    }
  });

  await check('a new account that may not rate yet is told why', async () => {
    const page = await openPage({ viewport: SMALL });
    try {
      await setApiKey('standin-new-account-key');
      const dialog = await openDialog(page, harbor);
      await pickStar(page, dialog, 3);
      await dialog.getByRole('alert').filter({ hasText: /new accounts have to wait a day/ }).waitFor();
      await shot(page, '94-new-account-light-small');
    } finally {
      await setApiKey(STANDIN_KEY);
      await closePage(page);
    }
  });

  await check('offline: the dialog says so and Retry loads it', async () => {
    const page = await openPage();
    try {
      await setStandinMode('offline');
      const dialog = await openDialog(page, harbor);
      await dialog.getByText("PornhwaDB can't be reached. Try again later.").first().waitFor();
      await shot(page, '95-rate-and-reviews-offline-light-desktop');
      await setStandinMode('normal');
      await dialog.getByRole('button', { name: 'Retry' }).first().click();
      await dialog.getByText('Your rating').waitFor();
    } finally {
      await setStandinMode('normal');
      await closePage(page);
    }
  });

  await check('the settings guide explains each permission', async () => {
    const page = await openPage({ viewport: SMALL, colorScheme: 'dark' });
    await page.goto(`${serverUrl()}/settings/pornhwadb`);
    await page.getByRole('heading', { name: 'What each permission is for' }).waitFor();
    for (const text of [/"Catalogue: read" \(needed\)/, /"Library: read": shows your rating/, /"Library: write": rate/]) {
      await page.getByText(text).waitFor();
    }
    await page.getByText(/A key with only "Catalogue: read" works for everything else/).waitFor();
    await assertNoHorizontalOverflow(page, 'the PornhwaDB settings');
    await shot(page, '96-settings-permissions-dark-small');
    await closePage(page);
  });

  await standinCall('reset');
}
