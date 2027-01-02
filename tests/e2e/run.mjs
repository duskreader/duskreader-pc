// Browser test of the PornhwaDB feature, end to end: a throwaway server with the web interface built from this
// repository, the PornhwaDB stand-in with made-up data, and Chrome driven by Playwright. Takes screenshots in light
// and dark mode, at desktop and small window sizes, and prints which checks passed. See README.md.
//
// Copyright (C) Contributors to the Duskreader project
//
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { runPcFeatureChecks } from './pc-features.mjs';
import {
  addLocalMangaToLibrary,
  config,
  graphql,
  LOCAL_MANGA,
  serverUrl,
  setStandinMode,
  STANDIN_KEY,
  standinUrl,
  startEnvironment,
  stopEnvironment,
} from './environment.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.DR_E2E_PLAYWRIGHT ?? 'playwright-core');

const DESKTOP = { width: 1440, height: 900 };
const SMALL = { width: 390, height: 844 };
const MEDIUM = { width: 600, height: 900 };

const CHROME_ARGS = [
  '--no-sandbox',
  // keep Chrome from calling Google services while testing
  '--disable-background-networking',
  '--disable-component-update',
  '--disable-sync',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-domain-reliability',
  '--disable-features=Translate,OptimizationHints,MediaRouter',
];

// --- Results ---------------------------------------------------------------------------------------------------

const results = [];
const screenshots = [];
const consoleErrors = [];
const keyLeaks = [];
let inspectedFeatureResponses = 0;

async function check(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  ok    ${name}`);
  } catch (e) {
    const message = e.message
      .split('\n')
      .filter((line) => line.trim() && !line.includes('='.repeat(10)))
      .slice(0, 3)
      .join(' | ');
    results.push({ name, ok: false, error: message });
    console.log(`  FAIL  ${name}: ${message}`);
  }
}

function expect(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function expectEqual(actual, expected, what) {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  expect(a === b, `${what}: expected ${b}, got ${a}`);
}

// --- Browser helpers -------------------------------------------------------------------------------------------

let browser;

async function openPage({ viewport = DESKTOP, colorScheme = 'light' } = {}) {
  const context = await browser.newContext({ viewport, colorScheme, reducedMotion: 'reduce' });
  context.setDefaultTimeout(10_000);
  const page = await context.newPage();
  page.on('console', (message) => {
    if (message.type() === 'error') {
      consoleErrors.push({ url: page.url(), text: message.text().slice(0, 500) });
    }
  });
  page.on('pageerror', (error) => consoleErrors.push({ url: page.url(), text: `pageerror: ${error.message}` }));
  page.on('response', async (response) => {
    try {
      const type = response.headers()['content-type'] ?? '';
      if (!/json|text|javascript|html/.test(type)) {
        return;
      }
      const body = await response.text();
      if (body.includes('pornhwaDb')) {
        inspectedFeatureResponses += 1;
      }
      if (body.includes(STANDIN_KEY)) {
        keyLeaks.push(response.url());
      }
    } catch {
      // bodies of redirects and aborted requests can't be read
    }
  });
  return page;
}

async function closePage(page) {
  await page.context().close();
}

async function shot(page, name) {
  mkdirSync(config.screenshotDir, { recursive: true });
  const path = join(config.screenshotDir, `${name}.png`);
  await page.waitForTimeout(300);
  await page.screenshot({ path });
  screenshots.push(`${name}.png`);
}

const section = (page) => page.getByRole('region', { name: 'PornhwaDB' });
const chapterHeading = (page) => page.getByRole('heading', { name: /^\d+ chapters?$/ });

async function chapterCount(page) {
  const text = await chapterHeading(page).innerText();
  return Number(text.match(/^(\d+)/)[1]);
}

/** The chapter names the chapter list shows (the list is virtual, so use a window tall enough for all of them). */
async function visibleChapterNames(page) {
  const text = await page.getByTestId('virtuoso-item-list').innerText();
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^Chapter [\d.]+$/.test(line));
}

async function openSeries(page, mangaId) {
  await page.goto(`${serverUrl()}/manga/${mangaId}`);
  await chapterHeading(page).waitFor();
  // wait until the PornhwaDB section has left its loading state
  await page.waitForFunction(() => !document.querySelector('[aria-label="Loading PornhwaDB details"]'));
}

/** Shows the scenes, which are in a tab next to the chapters, and returns their panel. */
async function openScenes(page) {
  await page.getByRole('tab', { name: /^Scenes/ }).click();
  const panel = page.getByRole('tabpanel', { name: /^Scenes/ });
  await panel.waitFor();
  return panel;
}

async function openSettings(page) {
  await page.goto(`${serverUrl()}/settings/pornhwadb`);
  await page.getByRole('heading', { name: 'How to get an API key' }).waitFor();
}

// a password field has no ARIA role, so it is found by its type
const keyField = (page) => page.locator('input[type="password"]');

async function saveKeyWithKeyboard(page, key) {
  const field = keyField(page);
  await field.focus();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type(key);
  await page.keyboard.press('Enter');
}

const resultMessage = (page) => page.getByRole('status').filter({ hasText: /Connected|didn't work|Saved, but|removed/ });

/** Scrolls so the element is near the top of the window, below the app bar. */
async function scrollToTop(page, locator) {
  await locator.evaluate((element) => element.scrollIntoView({ block: 'start' }));
  await page.evaluate(() => window.scrollBy(0, -72));
}

async function assertNoHorizontalOverflow(page, what) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow <= 1, `${what} is ${overflow}px wider than the window`);
}

async function setApiKey(key) {
  return (await graphql(`mutation ($k: String!) { setPornhwaDbApiKey(input: { apiKey: $k }) { result } }`, { k: key }))
    .setPornhwaDbApiKey.result;
}

// --- Expected data from the stand-in ---------------------------------------------------------------------------

async function standinScenes(seriesId) {
  const response = await fetch(`${standinUrl()}/api/v1/pornhwa/${seriesId}/chapters?limit=100`, {
    headers: { 'X-API-Key': STANDIN_KEY },
  });
  return (await response.json()).data;
}

const chapterNumber = (name) => Number(name.replace('Chapter ', ''));

function expectedChaptersFor(scenes, characterId) {
  const ranges = scenes
    .filter((scene) => scene.characters.some((character) => character.id === characterId))
    .map((scene) => [scene.chapterStart, Math.max(scene.chapterEnd ?? scene.chapterStart, scene.chapterStart)]);
  return LOCAL_MANGA['Moonlit Workshop']
    .filter((name) => ranges.some(([start, end]) => chapterNumber(name) >= start && chapterNumber(name) <= end))
    .sort((a, b) => chapterNumber(b) - chapterNumber(a)); // the chapter list shows the newest first
}

// --- The first version's checks: settings, series page, matching and error states --------------------------------

async function firstVersionChecks(ids) {
  const moonlit = ids['Moonlit Workshop'];

  console.log('No API key');
  await check('settings without a key show the guide (light, desktop)', async () => {
    const page = await openPage();
    await openSettings(page);
    await page.getByText('Not added').waitFor();
    await page.getByText('Only the "Catalogue: read" permission is needed').waitFor();
    await shot(page, '01-settings-no-key-light-desktop');
    await closePage(page);
  });
  await check('settings without a key (dark, small window)', async () => {
    const page = await openPage({ viewport: SMALL, colorScheme: 'dark' });
    await openSettings(page);
    const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(background !== 'rgb(255, 255, 255)', `dark mode not applied (body background ${background})`);
    await assertNoHorizontalOverflow(page, 'the settings page');
    await shot(page, '02-settings-no-key-dark-small');
    await closePage(page);
  });
  await check('series page without a key links to the settings', async () => {
    const page = await openPage();
    await openSeries(page, moonlit);
    await section(page).getByText('Add your PornhwaDB API key').waitFor();
    await shot(page, '03-series-no-key-light-desktop');
    await section(page).getByRole('link', { name: 'Add API key' }).click();
    await page.waitForURL(/\/settings\/pornhwadb$/);
    await closePage(page);
  });
  await check('series page without a key (dark, small window)', async () => {
    const page = await openPage({ viewport: SMALL, colorScheme: 'dark' });
    await openSeries(page, moonlit);
    await section(page).getByText('Add your PornhwaDB API key').scrollIntoViewIfNeeded();
    await assertNoHorizontalOverflow(page, 'the series page');
    await shot(page, '04-series-no-key-dark-small');
    await closePage(page);
  });

  console.log('Saving the key');
  await check('a wrong key is rejected and not saved', async () => {
    const page = await openPage();
    await openSettings(page);
    await saveKeyWithKeyboard(page, 'wrong-key-123');
    await resultMessage(page).filter({ hasText: "didn't work" }).waitFor();
    await page.getByText('Not added').waitFor();
    await shot(page, '05-settings-key-rejected-light-desktop');
    await closePage(page);
  });
  await check('the stand-in key connects, the field is cleared', async () => {
    const page = await openPage({ viewport: SMALL, colorScheme: 'dark' });
    await openSettings(page);
    await saveKeyWithKeyboard(page, STANDIN_KEY);
    await resultMessage(page).filter({ hasText: 'Connected' }).waitFor();
    await page.getByText('Saved on the server').waitFor();
    expectEqual(await keyField(page).inputValue(), '', 'the key field after saving');
    await shot(page, '06-settings-key-connected-dark-small');
    await closePage(page);
  });
  await check('remove the key, then save it again', async () => {
    const page = await openPage();
    await openSettings(page);
    await page.getByRole('button', { name: 'Remove' }).click();
    await resultMessage(page).filter({ hasText: 'removed' }).waitFor();
    await page.getByText('Not added').waitFor();
    await shot(page, '07-settings-key-removed-light-desktop');
    await saveKeyWithKeyboard(page, STANDIN_KEY);
    await resultMessage(page).filter({ hasText: 'Connected' }).waitFor();
    await closePage(page);
  });
  await check('saving while PornhwaDB is offline keeps the key unchecked', async () => {
    await setStandinMode('offline');
    const page = await openPage({ colorScheme: 'dark' });
    try {
      await openSettings(page);
      await saveKeyWithKeyboard(page, STANDIN_KEY);
      await resultMessage(page).filter({ hasText: "couldn't be reached" }).waitFor();
      await page.getByText('Saved on the server').waitFor();
      await shot(page, '08-settings-key-unchecked-offline-dark-desktop');
    } finally {
      await setStandinMode('normal');
      await closePage(page);
    }
    expectEqual(await setApiKey(STANDIN_KEY), 'CONNECTED', 'saving the key again once online');
  });

  console.log('Offline before a series was ever opened');
  await check('a series never opened, while offline, says PornhwaDB can\u2019t be reached', async () => {
    await setStandinMode('offline');
    const page = await openPage();
    try {
      await openSeries(page, ids['Unknown Title']);
      await section(page).getByText("PornhwaDB can't be reached.").waitFor();
      expect(!(await section(page).getByText('Showing a copy').count()), 'shows a stored copy that cannot exist');
      await shot(page, '09-series-offline-never-opened-light-desktop');
    } finally {
      await setStandinMode('normal');
      await closePage(page);
    }
  });

  console.log('Moonlit Workshop');
  const scenes = await standinScenes(101);
  const characters = [];
  for (const scene of scenes) {
    for (const character of scene.characters) {
      if (!characters.some(({ id }) => id === character.id)) {
        characters.push(character);
      }
    }
  }

  for (const colorScheme of ['light', 'dark']) {
    await check(`characters and scenes show (${colorScheme}, desktop)`, async () => {
      const page = await openPage({ colorScheme });
      await openSeries(page, moonlit);
      const region = section(page);
      await region.getByRole('link', { name: /Moonlit Workshop/ }).waitFor();
      await region.getByRole('heading', { name: 'Characters (5)' }).waitFor();
      await page.getByRole('tab', { name: `Scenes (${scenes.length})` }).waitFor();
      for (const name of ['Mira Vale', 'Tobin Ash', 'Elda Finch', 'Rowan Pike', 'Sable Quinn']) {
        await region.getByRole('button', { name: new RegExp(`^${name}`) }).waitFor();
      }
      await shot(page, `10-series-matched-${colorScheme}-desktop`);
      const panel = await openScenes(page);
      const characterBox = await region.boundingBox();
      const panelBox = await panel.boundingBox();
      expect(panelBox.x >= characterBox.x + characterBox.width, 'the scenes are not next to the characters');
      await shot(page, `10-series-scenes-${colorScheme}-desktop`);
      await closePage(page);
    });
    await check(`characters and scenes fit a small window (${colorScheme})`, async () => {
      const page = await openPage({ viewport: SMALL, colorScheme });
      await openSeries(page, moonlit);
      await scrollToTop(page, section(page));
      await assertNoHorizontalOverflow(page, 'the series page');
      await shot(page, `11-series-characters-${colorScheme}-small`);
      await openScenes(page);
      await scrollToTop(page, page.getByRole('tab', { name: /^Scenes/ }));
      await assertNoHorizontalOverflow(page, 'the series page with the scenes');
      await shot(page, `12-series-scenes-${colorScheme}-small`);
      await closePage(page);
    });
  }

  await check('at 600px wide the section has no overflow', async () => {
    const page = await openPage({ viewport: MEDIUM });
    await openSeries(page, moonlit);
    await section(page).getByRole('heading', { name: 'Characters (5)' }).scrollIntoViewIfNeeded();
    await assertNoHorizontalOverflow(page, 'the series page');
    await shot(page, '13-series-matched-light-600');
    await closePage(page);
  });

  await check('every scene shows its chapters, characters and tags', async () => {
    const page = await openPage({ viewport: { width: 1440, height: 2400 } });
    await openSeries(page, moonlit);
    const panel = await openScenes(page);
    for (const scene of scenes) {
      const end = Math.max(scene.chapterEnd ?? scene.chapterStart, scene.chapterStart);
      const label = end === scene.chapterStart ? `Chapter ${scene.chapterStart}` : `Chapters ${scene.chapterStart}–${end}`;
      const item = panel.getByRole('listitem').filter({ has: page.getByText(label, { exact: true }) });
      expect((await item.count()) >= 1, `no scene "${label}"`);
      const text = await item.first().innerText();
      for (const character of scene.characters) {
        expect(text.includes(character.name), `scene "${label}" does not list ${character.name}`);
      }
      for (const tag of scene.tags) {
        expect(text.includes(tag), `scene "${label}" does not show the tag ${tag}`);
      }
    }
    await closePage(page);
  });

  await check('hovering over a portrait shows it larger with the description', async () => {
    const page = await openPage();
    await openSeries(page, moonlit);
    const button = section(page).getByRole('button', { name: /^Tobin Ash/ });
    await button.hover();
    const tooltip = page.getByRole('tooltip');
    await tooltip.waitFor();
    expect((await tooltip.innerText()).includes('travelling bookbinder'), 'the description is not in the enlarged view');
    const box = await tooltip.locator('.MuiAvatar-root').boundingBox();
    const small = await button.locator('.MuiAvatar-root').boundingBox();
    expect(box.width > small.width * 2, `the enlarged portrait is ${box.width}px wide, the small one ${small.width}px`);
    await shot(page, '14-portrait-hover-light-desktop');
    await closePage(page);
  });

  await check('keyboard: Tab reaches the characters and focus shows the enlarged portrait', async () => {
    const page = await openPage({ colorScheme: 'dark' });
    await openSeries(page, moonlit);
    await section(page).getByRole('button', { name: 'Show fewer characters' }).focus();
    await page.keyboard.press('Tab');
    const focused = await page.evaluate(() => document.activeElement?.textContent ?? '');
    expect(focused.startsWith('Mira Vale'), `Tab after the characters button focuses "${focused}"`);
    await page.getByRole('tooltip').waitFor();
    await shot(page, '15-portrait-keyboard-focus-dark-desktop');
    await closePage(page);
  });

  await check('clicking each character shows only their chapters, clicking again shows all', async () => {
    const page = await openPage({ viewport: { width: 1440, height: 2000 } });
    await openSeries(page, moonlit);
    const total = LOCAL_MANGA['Moonlit Workshop'].length;
    expectEqual(await chapterCount(page), total, 'chapters before picking a character');
    for (const character of characters) {
      const button = section(page).getByRole('button', { name: new RegExp(`^${character.name}`) });
      await button.click();
      const expected = expectedChaptersFor(scenes, character.id);
      await page.getByText(new RegExp(`Showing ${expected.length} chapters? with ${character.name}`)).waitFor();
      expectEqual(await chapterCount(page), expected.length, `chapter count for ${character.name}`);
      expectEqual(await visibleChapterNames(page), expected, `chapters for ${character.name}`);
      expectEqual(await button.getAttribute('aria-pressed'), 'true', `${character.name} pressed`);
      // chapters hidden by the filter are not missing chapters
      expectEqual(await page.getByText(/^Missing \d+ chapters?$/).count(), 0, `"Missing chapters" for ${character.name}`);
      await button.click();
      await page.getByText(/Showing \d+ chapters? with/).waitFor({ state: 'detached' });
      expectEqual(await chapterCount(page), total, `chapters after unpicking ${character.name}`);
    }
    await closePage(page);
  });

  await check('scenes of one character, then all again; picking a character goes back to the chapters', async () => {
    const page = await openPage();
    await openSeries(page, moonlit);
    const panel = await openScenes(page);
    const mira = characters.find(({ name }) => name === 'Mira Vale');
    const expected = scenes.filter((scene) => scene.characters.some(({ id }) => id === mira.id)).length;
    const face = panel.getByRole('button', { name: 'Mira Vale' });
    const rowBox = await panel.getByRole('group', { name: 'Show only the scenes of a character' }).boundingBox();
    expect(rowBox.height >= (await face.boundingBox()).height, 'the faces above the scenes are cut off');
    await face.click();
    await panel.getByText(`Scenes with Mira Vale (${expected} of ${scenes.length})`).waitFor();
    expectEqual(await panel.getByRole('listitem').count(), expected, 'scenes with Mira Vale');
    await face.click();
    expectEqual(await panel.getByRole('listitem').count(), scenes.length, 'scenes after unpicking');
    await section(page).getByRole('button', { name: /^Mira Vale/ }).click();
    await chapterHeading(page).waitFor();
    await closePage(page);
  });

  for (const [what, viewport, colorScheme] of [
    ['light, desktop', DESKTOP, 'light'],
    ['dark, small window', SMALL, 'dark'],
  ]) {
    await check(`coloured lines show the characters next to the chapters (${what})`, async () => {
      const page = await openPage({ viewport: { ...viewport, height: 2400 }, colorScheme });
      await openSeries(page, moonlit);
      // chapters 3 to 5 are one scene with three characters, so their lines go on from card to card
      const buttons = page.getByRole('button', { name: 'Characters with scenes here: Chapters 3–5: Mira Vale, Tobin Ash, Elda Finch' });
      await buttons.first().waitFor();
      expectEqual(await buttons.count(), 3, 'chapters next to the scene in chapters 3–5');
      const lines = buttons.first().getByTestId('character-line');
      expectEqual(await lines.count(), 3, 'lines next to chapter 5');
      const colours = await lines.evaluateAll((all) => all.map((line) => getComputedStyle(line).backgroundColor));
      expectEqual(new Set(colours).size, 3, 'different colours');
      const dot = section(page).getByRole('button', { name: /^Mira Vale/ }).locator('span[aria-hidden]').first();
      expectEqual(await dot.evaluate((e) => getComputedStyle(e).backgroundColor), colours[0], 'the dot of Mira Vale');
      const boxes = await Promise.all([0, 1].map((i) => buttons.nth(i).boundingBox()));
      expect(Math.abs(boxes[0].y + boxes[0].height - boxes[1].y) < 1, 'the lines are interrupted between chapters');
      await assertNoHorizontalOverflow(page, 'the series page with lines');

      await buttons.first().focus();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Shift+Tab');
      await page.getByRole('tooltip').getByText('Tobin Ash').waitFor();
      await shot(page, `34-scene-lines-${colorScheme}`);
      await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog', { name: 'Scenes in chapter 5' });
      await dialog.getByText('The storm over the workshop').waitFor();
      await shot(page, `35-scene-lines-dialog-${colorScheme}`);
      await dialog.getByRole('button', { name: 'Open chapter 5' }).click();
      await page.waitForURL(/\/manga\/\d+\/chapter\/\d+/);
      await closePage(page);
    });
  }

  await check('lines stay with the chapters of a picked character, and an entry without characters has none', async () => {
    const page = await openPage();
    await openSeries(page, moonlit);
    await section(page).getByRole('button', { name: /^Sable Quinn/ }).click();
    await page.getByText(/Showing 1 chapter with Sable Quinn/).waitFor();
    await page.getByRole('button', { name: 'Characters with scenes here: Chapter 8: Mira Vale, Sable Quinn' }).waitFor();
    await openSeries(page, ids['Paper Cranes']);
    expectEqual(await page.getByTestId('character-line').count(), 0, 'lines without characters');
    await closePage(page);
  });

  await check('gallery: shows the page from its images on, without ads, and stays on the website', async () => {
    const page = await openPage();
    await openSeries(page, moonlit);
    await page.getByRole('tab', { name: 'Gallery' }).click();
    const canvas = page.getByRole('application', { name: 'Gallery page' });
    // the first time, the server may still have to download its browser
    await canvas.waitFor({ timeout: 300_000 });
    const pixelAt = (y) =>
      canvas.evaluate((element, top) => [...element.getContext('2d').getImageData(20, top, 1, 1).data.slice(0, 3)], y);
    const isColour = async (y, [r, g, b]) => {
      const colour = await pixelAt(y);
      return [r, g, b].every((value, i) => Math.abs(colour[i] - value) < 25);
    };
    const waitForColour = async (y, colour, what) => {
      for (let i = 0; i < 40; i += 1) {
        if (await isColour(y, colour)) return;
        await page.waitForTimeout(250);
      }
      throw new Error(`${what}: the colour at ${y} is ${await pixelAt(y)}`);
    };
    await waitForColour(30, [0, 0, 255], 'the page is not scrolled to its images');
    await shot(page, '36-gallery-light-desktop');

    await canvas.click({ position: { x: 100, y: 140 } });
    await page.waitForTimeout(1500);
    await waitForColour(140, [0, 170, 0], 'after clicking an ad');
    const requests = await (await fetch(`${standinUrl()}/__standin/page-requests`)).json();
    expect(requests.includes('127.0.0.1/pornhwa/101/moonlit-workshop/gallery'), 'the gallery page was not asked for');
    expect(requests.includes('127.0.0.1/easylist.txt'), 'the list of ad hosts was not asked for');
    expectEqual(requests.filter((r) => /^(ads|elsewhere)\./.test(r)), [], 'requests to ads and other websites');

    await page.mouse.move((await canvas.boundingBox()).x + 200, (await canvas.boundingBox()).y + 300);
    await page.mouse.wheel(0, 100);
    await waitForColour(30, [0, 170, 0], 'after scrolling down a bit with the wheel');
    await page.mouse.wheel(0, 600);
    await waitForColour(30, [170, 0, 0], 'after scrolling down with the wheel');

    // still there after another tab was shown
    await page.getByRole('tab', { name: 'Chapters' }).click();
    await chapterHeading(page).waitFor();
    await page.getByRole('tab', { name: 'Gallery' }).click();
    await waitForColour(30, [170, 0, 0], 'after coming back to the tab');
    await page.getByRole('button', { name: 'Load the gallery again' }).click();
    await waitForColour(30, [0, 0, 255], 'after loading again');
    await closePage(page);
  });

  await check('gallery: with ad blocking off the ads load, and it still stays on the website', async () => {
    const page = await openPage({ viewport: SMALL });
    await openSettings(page);
    const toggle = page.getByRole('switch', { name: 'Block ads in the gallery' });
    expect(await toggle.isChecked(), 'ad blocking is off at first');
    await toggle.click();
    await openSeries(page, moonlit);
    await page.getByRole('tab', { name: 'Gallery' }).click();
    const canvas = page.getByRole('application', { name: 'Gallery page' });
    await canvas.waitFor({ timeout: 60_000 });
    const asked = async () => (await (await fetch(`${standinUrl()}/__standin/page-requests`)).json());
    for (let i = 0; i < 40 && !(await asked()).some((r) => r.startsWith('ads.')); i += 1) {
      await page.waitForTimeout(250);
    }
    expect((await asked()).some((r) => r.startsWith('ads.')), 'no ads were asked for');
    expectEqual((await asked()).filter((r) => r.startsWith('elsewhere.')), [], 'requests to other websites');
    await assertNoHorizontalOverflow(page, 'the gallery with ads');
    await closePage(page);
  });

  await check('gallery: fits a small window; a series without one has no tab', async () => {
    const page = await openPage({ viewport: SMALL, colorScheme: 'dark' });
    await openSeries(page, moonlit);
    await page.getByRole('tab', { name: 'Gallery' }).click();
    await page.getByRole('application', { name: 'Gallery page' }).waitFor({ timeout: 60_000 });
    await assertNoHorizontalOverflow(page, 'the series page with the gallery');
    await openSeries(page, ids['Harbor Lights (Uncensored)']);
    await section(page).getByRole('link', { name: /Harbor Lights/ }).waitFor();
    expectEqual(await page.getByRole('tab', { name: 'Gallery' }).count(), 0, 'gallery tabs');
    await closePage(page);
  });

  await check('keyboard: the arrow keys switch between chapters and scenes', async () => {
    const page = await openPage();
    await openSeries(page, moonlit);
    await page.getByRole('tab', { name: 'Chapters' }).focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await page.getByRole('tabpanel', { name: /^Scenes/ }).waitFor();
    await closePage(page);
  });

  await check('picked character: banner, screenshots', async () => {
    const page = await openPage();
    await openSeries(page, moonlit);
    await section(page).getByRole('button', { name: /^Mira Vale/ }).click();
    await page.getByText(/Showing 8 chapters with Mira Vale/).waitFor();
    await page.mouse.move(0, 0);
    await page.getByRole('tooltip').waitFor({ state: 'detached' }).catch(() => {});
    await shot(page, '16-character-filter-light-desktop');
    await page.getByRole('button', { name: 'Show all', exact: true }).click();
    expectEqual(await chapterCount(page), 21, 'chapters after "Show all" in the banner');
    await closePage(page);
  });

  await check('keyboard: Enter picks a character and Space unpicks it (dark, small window)', async () => {
    const page = await openPage({ viewport: SMALL, colorScheme: 'dark' });
    await openSeries(page, moonlit);
    const button = section(page).getByRole('button', { name: /^Mira Vale/ });
    await button.focus();
    await page.keyboard.press('Enter');
    await page.getByText(/Showing 8 chapters with Mira Vale/).waitFor();
    expectEqual(await chapterCount(page), 8, 'chapters for Mira Vale');
    await assertNoHorizontalOverflow(page, 'the series page with a character picked');
    await scrollToTop(page, chapterHeading(page));
    // the character keeps the focus, but its enlarged portrait hides while the character is out of view
    await page.waitForTimeout(300);
    expect(!(await page.getByRole('tooltip').isVisible()), 'the enlarged portrait covers the page after scrolling');
    await shot(page, '17-character-filter-dark-small');
    await button.focus();
    await page.keyboard.press('Space');
    await page.getByText(/Showing \d+ chapters? with/).waitFor({ state: 'detached' });
    expectEqual(await chapterCount(page), 21, 'chapters after Space');
    await closePage(page);
  });

  await check('a picked character with a long description can show all of it', async () => {
    const page = await openPage({ viewport: MEDIUM, colorScheme: 'dark' });
    await openSeries(page, moonlit);
    await section(page).getByRole('button', { name: /^Tobin Ash/ }).click();
    const more = section(page).getByRole('button', { name: 'Show more' });
    await more.click();
    await section(page).getByText('stories of the people who brought them in').waitFor();
    await page.mouse.move(0, 0);
    await section(page).getByRole('button', { name: 'Show less' }).scrollIntoViewIfNeeded();
    await assertNoHorizontalOverflow(page, 'the series page with a long description');
    await shot(page, '18-character-description-dark-600');
    await closePage(page);
  });

  console.log('Matching');
  await check('"Harbor Lights (Uncensored)" matches "Harbor Lights"', async () => {
    const page = await openPage();
    await openSeries(page, ids['Harbor Lights (Uncensored)']);
    await section(page).getByRole('link', { name: /Harbor Lights/ }).waitFor();
    await section(page).getByRole('button', { name: /^Ned Harlow/ }).waitFor();
    await shot(page, '19-harbor-lights-auto-match-light-desktop');
    await closePage(page);
  });

  await check('"Twin Rivers": no match, Escape closes Find series', async () => {
    const page = await openPage({ colorScheme: 'dark' });
    await openSeries(page, ids['Twin Rivers']);
    await section(page).getByText("wasn't matched").waitFor();
    await shot(page, '20-twin-rivers-no-match-dark-desktop');
    const findButton = section(page).getByRole('button', { name: 'Find series' });
    await findButton.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Find series on PornhwaDB' });
    await dialog.waitFor();
    await dialog.getByRole('list', { name: 'Search results' }).waitFor();
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    await closePage(page);
  });

  await check('"Twin Rivers": Find series lists both, the keyboard picks one, then the match is removed', async () => {
    const page = await openPage({ viewport: SMALL, colorScheme: 'dark' });
    await openSeries(page, ids['Twin Rivers']);
    await section(page).getByRole('button', { name: 'Find series' }).click();
    const dialog = page.getByRole('dialog', { name: 'Find series on PornhwaDB' });
    const list = dialog.getByRole('list', { name: 'Search results' });
    await list.waitFor();
    const items = list.getByRole('button');
    expectEqual(await items.count(), 2, 'search results');
    const texts = await items.allInnerTexts();
    expect(texts.some((t) => t.includes('Ada Stone')) && texts.some((t) => t.includes('Ben Marsh')), `results: ${texts}`);
    await assertNoHorizontalOverflow(page, 'the Find series dialog');
    await shot(page, '21-find-series-results-dark-small');
    // the title field has focus; Tab goes to the search button, then to the results
    const second = items.filter({ hasText: 'Ben Marsh' });
    for (let i = 0; i < 5 && !(await second.evaluate((el) => el === document.activeElement)); i += 1) {
      await page.keyboard.press('Tab');
    }
    expect(await second.evaluate((el) => el === document.activeElement), 'Tab did not reach the second result');
    await page.keyboard.press('Enter');
    await dialog.waitFor({ state: 'detached' });
    await section(page).getByRole('button', { name: /^Willa Ford/ }).waitFor();
    await scrollToTop(page, section(page));
    await shot(page, '22-twin-rivers-picked-dark-small');

    await section(page).getByRole('button', { name: 'PornhwaDB options' }).click();
    await page.getByRole('menuitem', { name: 'Remove match' }).click();
    await section(page).getByText("wasn't matched").waitFor();
    await page.reload();
    await chapterHeading(page).waitFor();
    await section(page).getByText("wasn't matched").waitFor();
    await closePage(page);
  });

  await check('"Unknown Title": no match, Find series finds nothing', async () => {
    const page = await openPage();
    await openSeries(page, ids['Unknown Title']);
    await section(page).getByText("wasn't matched").waitFor();
    await section(page).getByRole('button', { name: 'Find series' }).click();
    const dialog = page.getByRole('dialog', { name: 'Find series on PornhwaDB' });
    await dialog.getByText('No series found').waitFor();
    await shot(page, '23-find-series-nothing-found-light-desktop');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await closePage(page);
  });

  await check('Find series while offline or rate limited says so', async () => {
    const page = await openPage({ viewport: SMALL });
    try {
      await openSeries(page, ids['Unknown Title']);
      await setStandinMode('offline');
      await section(page).getByRole('button', { name: 'Find series' }).click();
      const dialog = page.getByRole('dialog', { name: 'Find series on PornhwaDB' });
      await dialog.getByText("PornhwaDB can't be reached. Try again later.").waitFor();
      await shot(page, '24-find-series-offline-light-small');
      await setStandinMode('ratelimit');
      await dialog.getByRole('button', { name: 'Search' }).click();
      await dialog.getByText("can't take more requests right now").waitFor();
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
    } finally {
      await setStandinMode('normal');
      await closePage(page);
    }
    await new Promise((r) => setTimeout(r, 2500));
  });

  await check('Retry after being offline shows the real state again', async () => {
    await setStandinMode('offline');
    const page = await openPage();
    try {
      await openSeries(page, ids['Lantern Street']);
      await section(page).getByRole('button', { name: 'PornhwaDB options' }).click();
      await page.getByRole('menuitem', { name: 'Refresh' }).click();
      await section(page).getByText("PornhwaDB can't be reached.").waitFor();
      await setStandinMode('normal');
      await section(page).getByRole('button', { name: 'Retry' }).click();
      await section(page).getByText("PornhwaDB can't be reached.").waitFor({ state: 'detached' });
    } finally {
      await setStandinMode('normal');
      await closePage(page);
    }
  });

  console.log('Missing data');
  const emptyCases = [
    ['Quiet Garden', ['No scenes listed for this series.'], ['No characters listed']],
    ['Paper Cranes', ['No characters listed for this series.'], ['No scenes listed']],
    ['Lantern Street', ['No characters listed for this series.', 'No scenes listed for this series.'], []],
  ];
  for (const [index, [title, shown, notShown]] of emptyCases.entries()) {
    await check(`"${title}": ${shown.join(' ')}`, async () => {
      const colorScheme = index % 2 ? 'dark' : 'light';
      const page = await openPage({ colorScheme });
      await openSeries(page, ids[title]);
      await section(page).getByRole('link', { name: new RegExp(title) }).waitFor();
      const panel = await openScenes(page);
      for (const text of shown) {
        await section(page).or(panel).getByText(text).waitFor();
      }
      for (const text of notShown) {
        expectEqual(await section(page).or(panel).getByText(text).count(), 0, `"${text}" on ${title}`);
      }
      await shot(page, `${25 + index}-${title.toLowerCase().replace(/ /g, '-')}-${colorScheme}-desktop`);
      await closePage(page);
    });
  }

  console.log('Offline and rate limited with a stored copy');
  await check('offline with a stored copy shows the copy and a note', async () => {
    await setStandinMode('offline');
    const page = await openPage();
    try {
      await openSeries(page, moonlit);
      await section(page).getByRole('button', { name: 'PornhwaDB options' }).click();
      await page.getByRole('menuitem', { name: 'Refresh' }).click();
      await section(page).getByText("PornhwaDB can't be reached.").waitFor();
      await section(page).getByText(/Showing a copy from/).waitFor();
      await section(page).getByRole('button', { name: /^Mira Vale/ }).waitFor();
      await shot(page, '28-offline-stored-copy-light-desktop');
    } finally {
      await setStandinMode('normal');
      await closePage(page);
    }
  });
  await check('offline with a stored copy (dark, small window)', async () => {
    await setStandinMode('offline');
    const page = await openPage({ viewport: SMALL, colorScheme: 'dark' });
    try {
      await openSeries(page, ids['Harbor Lights (Uncensored)']);
      await section(page).getByRole('button', { name: 'PornhwaDB options' }).click();
      await page.getByRole('menuitem', { name: 'Refresh' }).click();
      await section(page).getByText(/Showing a copy from/).waitFor();
      await scrollToTop(page, section(page));
      await shot(page, '29-offline-stored-copy-dark-small');
    } finally {
      await setStandinMode('normal');
      await closePage(page);
    }
  });
  await check('rate limited shows its message and keeps the stored copy', async () => {
    await setStandinMode('ratelimit');
    const page = await openPage({ colorScheme: 'dark' });
    try {
      await openSeries(page, moonlit);
      await section(page).getByRole('button', { name: 'PornhwaDB options' }).click();
      await page.getByRole('menuitem', { name: 'Refresh' }).click();
      await section(page).getByText("can't take more requests right now").waitFor();
      await section(page).getByText(/Showing a copy from/).waitFor();
      await shot(page, '30-rate-limited-dark-desktop');
    } finally {
      await setStandinMode('normal');
      await closePage(page);
    }
    // the server waits for Retry-After (1 second in this test) before it asks again
    await new Promise((r) => setTimeout(r, 2500));
  });
  await check('back online, Refresh brings back fresh details without a note', async () => {
    const page = await openPage();
    await openSeries(page, moonlit);
    await section(page).getByRole('button', { name: 'PornhwaDB options' }).click();
    await page.getByRole('menuitem', { name: 'Refresh' }).click();
    await section(page).getByText(/Showing a copy from/).waitFor({ state: 'detached' });
    expectEqual(await section(page).getByText("can't be reached").count(), 0, 'offline message after going online');
    await closePage(page);
  });

  console.log('A key that stops working');
  await check('a saved key that PornhwaDB rejects later shows the rejected state', async () => {
    await setStandinMode('offline');
    try {
      expectEqual(await setApiKey('revoked-key'), 'UNCHECKED', 'saving a key while offline');
    } finally {
      await setStandinMode('normal');
    }
    const page = await openPage({ colorScheme: 'dark' });
    try {
      await openSeries(page, moonlit);
      await section(page).getByRole('button', { name: 'PornhwaDB options' }).click();
      await page.getByRole('menuitem', { name: 'Refresh' }).click();
      await section(page).getByText('PornhwaDB rejected your API key').waitFor();
      await shot(page, '31-key-rejected-later-dark-desktop');
      await section(page).getByRole('link', { name: 'Open PornhwaDB settings' }).click();
      await page.waitForURL(/\/settings\/pornhwadb$/);
    } finally {
      await closePage(page);
      expectEqual(await setApiKey(STANDIN_KEY), 'CONNECTED', 'saving the working key again');
    }
  });

  await check('series page when the key is removed shows the no-key state again', async () => {
    expectEqual(await setApiKey(''), 'REMOVED', 'removing the key');
    const page = await openPage({ viewport: MEDIUM, colorScheme: 'dark' });
    await openSeries(page, moonlit);
    await section(page).getByText('Add your PornhwaDB API key').waitFor();
    await shot(page, '32-series-no-key-dark-600');
    await closePage(page);
    expectEqual(await setApiKey(STANDIN_KEY), 'CONNECTED', 'saving the key again');
  });

  console.log('Pages without the feature, for comparing console errors');
  await check('library and settings pages load', async () => {
    const page = await openPage();
    await page.goto(`${serverUrl()}/library`);
    await page.waitForLoadState('networkidle');
    await page.goto(`${serverUrl()}/settings`);
    await page.getByText('PornhwaDB').first().waitFor();
    await shot(page, '33-settings-list-light-desktop');
    await closePage(page);
  });

}

// --- The test --------------------------------------------------------------------------------------------------

async function run() {
  console.log('Starting the stand-in and the server…');
  const env = await startEnvironment();
  console.log(`Data folder: ${env.dataDir}`);
  const ids = await addLocalMangaToLibrary();

  browser = await chromium.launch({ executablePath: config.chromePath, headless: true, args: CHROME_ARGS });

  const groups = new Set((process.env.DR_E2E_ONLY || 'first,pc').split(',').map((group) => group.trim()));
  if (groups.has('first')) {
    await firstVersionChecks(ids);
  }
  if (groups.has('pc')) {
    await runPcFeatureChecks(
      { check, expect, expectEqual, openPage, closePage, shot, scrollToTop, assertNoHorizontalOverflow, section },
      { ids, chapterHeading, chapterCount, visibleChapterNames, openSeries, openScenes, setApiKey, env },
    );
  }

  await browser.close();
  browser = undefined;

  console.log('The API key');
  await check('no response to the browser contained the API key', async () => {
    expect(inspectedFeatureResponses > 0, 'no PornhwaDB responses were inspected, so the check proves nothing');
    expectEqual(keyLeaks, [], 'responses containing the key');
  });
  // (the stand-in's own log names its made-up key when it starts, so only the server's logs are checked)
  await check('the key is not in the server logs', async () => {
    const files = [env.serverLog];
    const logDir = join(env.dataDir, 'logs');
    try {
      for (const file of readdirSync(logDir)) {
        if (statSync(join(logDir, file)).isFile()) {
          files.push(join(logDir, file));
        }
      }
    } catch {
      // no log folder
    }
    const found = files.filter((file) => readFileSync(file, 'latin1').includes(STANDIN_KEY));
    expectEqual(found, [], 'log files containing the key');
  });
}

// --- Main ------------------------------------------------------------------------------------------------------

let exitCode = 0;
const stopAll = async () => {
  await browser?.close().catch(() => {});
  await stopEnvironment();
};
process.on('SIGINT', async () => {
  await stopAll();
  process.exit(130);
});
process.on('SIGTERM', async () => {
  await stopAll();
  process.exit(143);
});

try {
  if (!config.chromePath) {
    throw new Error('Set DR_E2E_CHROME to the path of a Chrome or Chromium executable (see tests/e2e/README.md)');
  }
  await run();
} catch (e) {
  console.error(`The test stopped: ${e.stack ?? e}`);
  exitCode = 2;
} finally {
  await stopAll();
}

const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed.`);
failed.forEach((result) => console.log(`  FAIL  ${result.name}: ${result.error}`));
console.log(`${screenshots.length} screenshots in ${config.screenshotDir}`);
if (consoleErrors.length) {
  console.log(`\nConsole errors (${consoleErrors.length}):`);
  const seen = new Set();
  for (const { url, text } of consoleErrors) {
    const key = `${new URL(url || 'about:blank', 'http://x').pathname} ${text}`;
    if (!seen.has(key)) {
      seen.add(key);
      console.log(`  ${key}`);
    }
  }
}
process.exit(exitCode || (failed.length ? 1 : 0));
