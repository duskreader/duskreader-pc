// Browser checks of the Statistics page (feature 11): the tags, characters and artists read the most, this month,
// this year and in total. Run from runPcFeatureChecks in pc-features.mjs, last, because it changes the read state of
// the test library (it puts the read chapters back at the end). Screenshots 97 to 100. Made-up data only: the local
// test series get made-up genres and artists in the test's own data folder, and PornhwaDB details come from the
// stand-in.
//
// Copyright (C) Contributors to the Duskreader project
//
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { graphql, serverUrl, setStandinMode } from './environment.mjs';
import { DESKTOP, SMALL } from './pc-features.mjs';

const MOONLIT = 'Moonlit Workshop';
const HARBOR = 'Harbor Lights (Uncensored)';

/** Like getPeriodStarts of Statistics.logic.ts; Chrome runs in the same time zone as this script. */
const periodStarts = (now = new Date()) => ({
  monthStart: Math.floor(new Date(now.getFullYear(), now.getMonth(), 1).getTime() / 1000),
  yearStart: Math.floor(new Date(now.getFullYear(), 0, 1).getTime() / 1000),
});

/** The chapters of an entry with their read state. */
async function chaptersOf(mangaId) {
  const data = await graphql(
    `query ($id: Int!) {
      chapters(condition: { mangaId: $id }) { nodes { id chapterNumber isRead lastPageRead lastReadAt } }
    }`,
    { id: mangaId },
  );
  return data.chapters.nodes;
}

async function updateChapters(ids, patch) {
  if (!ids.length) return;
  await graphql(
    `mutation ($ids: [Int!]!, $patch: UpdateChapterPatchInput!) {
      updateChapters(input: { ids: $ids, patch: $patch }) { clientMutationId }
    }`,
    { ids, patch },
  );
}

const STATISTICS_QUERY = `query ($m: LongString!, $y: LongString!) {
  duskreaderReadingStatistics(monthStart: $m, yearStart: $y) {
    month { chapterCount }
    year { chapterCount }
    allTime { chapterCount tags { name chapterCount } artists { name chapterCount } characters { name chapterCount } }
  }
}`;

async function statistics() {
  const { monthStart, yearStart } = periodStarts();
  const data = await graphql(STATISTICS_QUERY, { m: String(monthStart), y: String(yearStart) });
  return data.duskreaderReadingStatistics;
}

/**
 * Gives the two series made-up genres and artists through the local source's details.json, links them with the
 * stand-in's series so their PornhwaDB details are stored, and sets a known read state:
 * Moonlit Workshop chapters 1, 3 and 4 read in the reader, 12 only marked as read; Harbor Lights chapter 2 read.
 */
async function prepare(ctx) {
  const { ids, env } = ctx;
  const moonlit = ids[MOONLIT];
  const harbor = ids[HARBOR];
  const localRoot = join(env.dataDir, 'local');
  writeFileSync(
    join(localRoot, MOONLIT, 'details.json'),
    JSON.stringify({ author: 'Lena Brook', artist: 'Owen Hart', genre: ['Drama', 'Slice of Life'] }),
  );
  // no artist: the author counts instead
  writeFileSync(
    join(localRoot, HARBOR, 'details.json'),
    JSON.stringify({ author: 'Cora Wells', genre: ['drama', 'Mystery'] }),
  );
  for (const id of [moonlit, harbor]) {
    await graphql(`mutation ($id: Int!) { fetchManga(input: { id: $id }) { manga { id } } }`, { id });
  }

  await setStandinMode('normal');
  for (const [id, seriesId] of [
    [moonlit, '101'],
    [harbor, '102'],
  ]) {
    await graphql(
      `mutation ($id: Int!, $series: LongString!) {
        linkPornhwaDbSeries(input: { mangaId: $id, seriesId: $series }) { status }
      }`,
      { id, series: seriesId },
    );
    await graphql(`query ($id: Int!) { pornhwaDbSeries(mangaId: $id) { status } }`, { id });
  }

  // every chapter of every test series unread first, so earlier groups don't change the numbers
  for (const id of Object.values(ids)) {
    const chapters = await chaptersOf(id);
    await updateChapters(
      chapters.filter((chapter) => chapter.isRead).map((chapter) => chapter.id),
      { isRead: false },
    );
  }
  const idsOf = async (mangaId, numbers) =>
    (await chaptersOf(mangaId))
      .filter((chapter) => numbers.includes(chapter.chapterNumber))
      .map((chapter) => chapter.id);
  // lastPageRead sets Suwayomi's last read time, as the reader does
  await updateChapters(await idsOf(moonlit, [1, 3, 4]), { isRead: true, lastPageRead: 1 });
  await updateChapters(await idsOf(harbor, [2]), { isRead: true, lastPageRead: 1 });
  await updateChapters(await idsOf(moonlit, [12]), { isRead: true });
}

/** The read state of every chapter of the test library, to put back at the end. */
async function readState(ids) {
  const chapters = [];
  for (const id of Object.values(ids)) {
    chapters.push(...(await chaptersOf(id)));
  }
  return chapters;
}

/** Puts back the read state saved by readState and removes the made-up details.json files. */
async function restore(ctx, saved) {
  const now = new Map((await readState(ctx.ids)).map((chapter) => [chapter.id, chapter]));
  const read = saved.filter((chapter) => chapter.isRead).map((chapter) => chapter.id);
  const unread = saved.filter((chapter) => !chapter.isRead).map((chapter) => chapter.id);
  await updateChapters(
    read.filter((id) => !now.get(id)?.isRead),
    { isRead: true },
  );
  await updateChapters(
    unread.filter((id) => now.get(id)?.isRead),
    { isRead: false },
  );
  for (const chapter of saved) {
    if (now.get(chapter.id)?.lastPageRead !== chapter.lastPageRead) {
      await updateChapters([chapter.id], { lastPageRead: chapter.lastPageRead });
    }
  }
  const localRoot = join(ctx.env.dataDir, 'local');
  for (const title of [MOONLIT, HARBOR]) {
    rmSync(join(localRoot, title, 'details.json'), { force: true });
  }
}

/**
 * @param t the test helpers of run.mjs (check, expect, openPage, shot…)
 * @param ctx the test library and page helpers (ids, openSeries, env…)
 */
export async function statisticsChecks(t, ctx) {
  const { check, expectEqual } = t;
  const { ids } = ctx;
  console.log('Statistics');
  const saved = await readState(ids);
  try {
    await statisticsChecksInOrder(t, ctx);
  } finally {
    await restore(ctx, saved);
  }
  await check('the test library is read as before the statistics checks', async () => {
    const after = new Map((await readState(ids)).map((chapter) => [chapter.id, chapter]));
    const changed = saved.filter(
      (chapter) =>
        after.get(chapter.id)?.isRead !== chapter.isRead || after.get(chapter.id)?.lastPageRead !== chapter.lastPageRead,
    );
    expectEqual(changed.length, 0, 'chapters whose read state changed');
  });
}

async function statisticsChecksInOrder(t, ctx) {
  const { check, expect, expectEqual, openPage, closePage, shot, assertNoHorizontalOverflow } = t;
  const { ids } = ctx;
  const moonlit = ids[MOONLIT];
  const rowNames = (page) =>
    page
      .getByRole('tabpanel')
      .getByRole('listitem')
      .evaluateAll((items) => items.map((item) => item.querySelector('p')?.textContent ?? ''));

  await check('the server counts read chapters by tags, characters and artists for each period', async () => {
    await prepare(ctx);
    const stats = await statistics();
    const moonlitChapter12 = (await chaptersOf(moonlit)).find((chapter) => chapter.chapterNumber === 12);
    // chapter 12 was only marked as read now, but an earlier group may have opened it this month
    const extra = Number(moonlitChapter12.lastReadAt) >= periodStarts().monthStart ? 1 : 0;
    expectEqual(stats.allTime.chapterCount, 5, 'chapters read in total');
    expectEqual(stats.month.chapterCount, 4 + extra, 'chapters read this month');
    expectEqual(
      stats.allTime.tags,
      [
        { name: 'Drama', chapterCount: 5 },
        { name: 'Slice of Life', chapterCount: 4 },
        { name: 'Mystery', chapterCount: 1 },
      ],
      'tags',
    );
    expectEqual(
      stats.allTime.artists,
      [
        { name: 'Owen Hart', chapterCount: 4 },
        { name: 'Cora Wells', chapterCount: 1 },
      ],
      'artists',
    );
    expectEqual(
      stats.allTime.characters,
      [
        { name: 'Mira Vale', chapterCount: 4 },
        { name: 'Tobin Ash', chapterCount: 3 },
        { name: 'Elda Finch', chapterCount: 2 },
        { name: 'Iris Dune', chapterCount: 1 },
        { name: 'Ned Harlow', chapterCount: 1 },
      ],
      'characters',
    );
  });

  await check('the Statistics page is in the side bar and shows the top tags of all time', async () => {
    const page = await openPage({ viewport: DESKTOP });
    await page.goto(`${serverUrl()}/library`);
    await page.getByRole('link', { name: /^Statistics/ }).click();
    await page.waitForURL((url) => url.pathname === '/statistics');
    await page.getByRole('status').filter({ hasText: '5 chapters read' }).waitFor();
    const allTime = page.getByRole('button', { name: 'All time', exact: true });
    expectEqual(await allTime.getAttribute('aria-pressed'), 'true', 'All time pressed');
    expectEqual(
      await page.getByRole('tab', { name: 'Tags', exact: true }).getAttribute('aria-selected'),
      'true',
      'Tags tab selected',
    );
    const list = page.getByRole('list', { name: 'Top tags', exact: true });
    await list.waitFor();
    expectEqual(await rowNames(page), ['Drama', 'Slice of Life', 'Mystery'], 'tag rows');
    await list.getByRole('link', { name: /^Drama.*5 chapters/ }).waitFor();
    await assertNoHorizontalOverflow(page, 'the Statistics page');
    await shot(page, '97-statistics-tags-light-desktop');
    await closePage(page);
  });

  await check('the top characters show their series, and a character opens it', async () => {
    const page = await openPage({ viewport: DESKTOP, colorScheme: 'dark' });
    await page.goto(`${serverUrl()}/statistics`);
    await page.getByRole('tab', { name: 'Characters', exact: true }).click();
    const list = page.getByRole('list', { name: 'Top characters', exact: true });
    await list.waitFor();
    const mira = list.getByRole('link', { name: /^Mira Vale.*Moonlit Workshop.*4 chapters/ });
    await mira.waitFor();
    expect(page.url().includes('list=characters'), `the list is not in the address: ${page.url()}`);
    await shot(page, '98-statistics-characters-dark-desktop');
    await mira.click();
    await page.waitForURL((url) => url.pathname === `/manga/${moonlit}`);
    // back on the page, the same list is shown
    await page.goBack();
    await page.getByRole('list', { name: 'Top characters', exact: true }).waitFor();
    await closePage(page);
  });

  await check('keyboard: pick a period and a list in a small window, and search the library for an artist', async () => {
    const page = await openPage({ viewport: SMALL, colorScheme: 'dark' });
    await page.goto(`${serverUrl()}/more`);
    await page.getByRole('link', { name: /^Statistics/ }).waitFor();
    await page.goto(`${serverUrl()}/statistics`);
    const month = page.getByRole('button', { name: 'This month', exact: true });
    await month.focus();
    await page.keyboard.press('Enter');
    await page.waitForURL((url) => url.searchParams.get('period') === 'month');
    expectEqual(await month.getAttribute('aria-pressed'), 'true', 'This month pressed');
    await page.getByText('A chapter counts in the month it was last opened.', { exact: false }).waitFor();

    // the tabs move with the arrow keys and Enter picks one
    await page.getByRole('tab', { name: 'Tags', exact: true }).focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    const list = page.getByRole('list', { name: 'Top artists', exact: true });
    await list.waitFor();
    expectEqual(await rowNames(page), ['Owen Hart', 'Cora Wells'], 'artist rows this month');
    await assertNoHorizontalOverflow(page, 'the Statistics page');
    await shot(page, '99-statistics-artists-month-dark-small');

    const owen = list.getByRole('link', { name: /^Owen Hart/ });
    await owen.focus();
    await page.keyboard.press('Enter');
    await page.waitForURL((url) => url.pathname === '/library' && url.searchParams.get('query') === 'Owen Hart');
    await closePage(page);
  });

  await check('a period without reading says so', async () => {
    // nothing read at all: every list of every period is empty
    for (const id of Object.values(ids)) {
      const chapters = await chaptersOf(id);
      await updateChapters(
        chapters.filter((chapter) => chapter.isRead).map((chapter) => chapter.id),
        { isRead: false },
      );
    }
    const page = await openPage({ viewport: SMALL });
    await page.goto(`${serverUrl()}/statistics?period=year&list=characters`);
    await page.getByRole('status').filter({ hasText: '0 chapters read' }).waitFor();
    await page.getByText("You haven't read a chapter this year.", { exact: true }).waitFor();
    await assertNoHorizontalOverflow(page, 'the Statistics page');
    await shot(page, '100-statistics-nothing-read-light-small');
    await closePage(page);
  });
}
