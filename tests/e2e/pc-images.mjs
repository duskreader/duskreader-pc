// Browser checks for feature 6 of the pc-features branch: saved panels from the reader, the Images page (gallery) and
// the image editor. runPcFeatureChecks in pc-features.mjs runs them after the notes and images checks, whose images
// (one on chapter 20 and one on chapter 4 of Moonlit Workshop) they expect. Made-up data only, like the rest of the
// browser test.
//
// Copyright (C) Contributors to the Duskreader project
//
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { deflateSync } from 'node:zlib';

import { graphql, serverUrl } from './environment.mjs';
import { chaptersOf, crc32, DESKTOP, DESKTOP_TALL, makePng, SMALL } from './pc-features.mjs';

/**
 * @param t the test helpers of run.mjs (check, expect, openPage, shot…)
 * @param ctx the test library and page helpers (ids, openSeries…)
 */
export async function imagesChecks(t, ctx) {
  await galleryChecks(t, ctx);
  await readerCaptureChecks(t, ctx);
}

// --- 6. Gallery and image editor ----------------------------------------------------------------------------------

/**
 * A made-up picture with a plain white frame [border] pixels wide around a fine checkerboard, which a trim can find;
 * makePng's pictures are two plain parts, which have no border to trim.
 */
function makeFramedPng(width, height, border) {
  const chunk = (type, data) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // RGB
  const rows = [];
  for (let y = 0; y < height; y += 1) {
    const row = Buffer.alloc(1 + width * 3);
    for (let x = 0; x < width; x += 1) {
      const isFrame = x < border || y < border || x >= width - border || y >= height - border;
      const isDark = (Math.floor(x / 2) + Math.floor(y / 2)) % 2 === 0;
      let colour = [40, 60, 140];
      if (isFrame) {
        colour = [255, 255, 255];
      } else if (isDark) {
        colour = [20, 20, 40];
      }
      row.set(colour, 1 + x * 3);
    }
    rows.push(row);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Adds an image the way the web interface does, with GraphQL's multipart upload. Returns its id. */
async function addImage(mangaId, chapterNumber, png, page = null) {
  const form = new FormData();
  form.append(
    'operations',
    JSON.stringify({
      query: `mutation ($mangaId: Int!, $chapterNumber: Float!, $image: Upload!, $page: Int) {
        addDuskreaderChapterImage(input: { mangaId: $mangaId, chapterNumber: $chapterNumber, image: $image, page: $page }) {
          image { id }
        }
      }`,
      variables: { mangaId, chapterNumber, image: null, page },
    }),
  );
  form.append('map', JSON.stringify({ 0: ['variables.image'] }));
  form.append('0', new Blob([png], { type: 'image/png' }), 'made-up.png');
  const response = await fetch(`${serverUrl()}/api/graphql`, { method: 'POST', body: form });
  const body = await response.json();
  if (body.errors?.length) {
    throw new Error(body.errors.map((e) => e.message).join('; '));
  }
  return body.data.addDuskreaderChapterImage.image.id;
}

const GALLERY_QUERY = `{
  duskreaderGallery {
    mangaId title
    images { id chapterNumber page cropLeft cropTop cropRight cropBottom isFlipped }
  }
}`;

async function galleryOf() {
  return (await graphql(GALLERY_QUERY)).duskreaderGallery;
}

async function imageOf(id) {
  return (await galleryOf()).flatMap((series) => series.images).find((image) => image.id === id);
}

/** How many tiles are in the first row of a grid. */
async function tilesPerRow(grid) {
  const tops = await grid.locator(':scope > li').evaluateAll((items) => items.map((item) => item.getBoundingClientRect().top));
  return tops.filter((top) => Math.abs(top - tops[0]) < 2).length;
}

async function galleryChecks(t, ctx) {
  const { check, expect, expectEqual, openPage, closePage, shot, assertNoHorizontalOverflow } = t;
  const { ids } = ctx;
  console.log('Gallery and image editor');
  const moonlit = ids['Moonlit Workshop'];
  const twin = ids['Twin Rivers'];
  const lantern = ids['Lantern Street'];
  const twinChapters = await chaptersOf(twin);

  // newest last: Lantern Street's framed picture is the newest image of all
  const missingId = await addImage(moonlit, 99, makePng(300, 400, [120, 40, 90]));
  const twinId = await addImage(twin, 2, makePng(300, 400, [40, 90, 160]), 1);
  const framedId = await addImage(lantern, 1, makeFramedPng(300, 400, 30));
  const images = (page) => page.getByRole('list', { name: 'Images', exact: true });
  const albums = (page) => page.getByRole('list', { name: 'Albums', exact: true });
  const openGallery = async (page) => {
    await page.goto(`${serverUrl()}/images`);
    await page.getByRole('searchbox').waitFor();
  };

  await check('the Images item opens the gallery, with all images newest first', async () => {
    const page = await openPage({ viewport: DESKTOP });
    await page.goto(`${serverUrl()}/library`);
    await page.getByRole('link', { name: 'Images', exact: true }).click();
    await page.waitForURL((url) => url.pathname === '/images');
    const tiles = images(page).getByRole('button');
    await tiles.first().waitFor();
    expectEqual(
      (await tiles.evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')))).slice(0, 3),
      [
        'Open image: Lantern Street, chapter 1',
        'Open image: Twin Rivers, chapter 2, page 2',
        'Open image: Moonlit Workshop, chapter 99',
      ],
      'the newest tiles',
    );
    // every tile has loaded, and the text on them is there by default
    await page.waitForFunction(() =>
      [...document.querySelectorAll('ul[aria-label="Images"] img')].every((img) => img.complete && img.naturalWidth > 0),
    );
    await images(page).getByText('Twin Rivers').waitFor();
    await images(page).getByText('Ch 2', { exact: true }).waitFor();
    await assertNoHorizontalOverflow(page, 'the gallery');
    await shot(page, '60-gallery-all-light-desktop');
    await closePage(page);
  });

  await check('the search finds titles and chapters, and the series filter picks series', async () => {
    const page = await openPage({ viewport: DESKTOP, colorScheme: 'dark' });
    await openGallery(page);
    const search = page.getByRole('searchbox', { name: 'Search titles and chapters', exact: true });
    await search.fill('twin');
    await images(page).getByRole('button', { name: 'Open image: Twin Rivers, chapter 2, page 2', exact: true }).waitFor();
    expectEqual(await images(page).getByRole('button').count(), 1, 'tiles for "twin"');
    await search.fill('ch 4');
    await images(page).getByRole('button', { name: 'Open image: Moonlit Workshop, chapter 4', exact: true }).waitFor();
    expectEqual(await images(page).getByRole('button').count(), 1, 'tiles for "ch 4"');
    await search.fill('no such series');
    await page.getByText('No images match.').waitFor();
    await search.fill('');

    const filter = page.getByRole('list', { name: 'Series filter', exact: true });
    await filter.getByRole('button', { name: 'Series', exact: true }).click();
    const picker = page.getByRole('dialog', { name: 'Series', exact: true });
    await picker.getByRole('combobox', { name: 'Sort by' }).click();
    await page.getByRole('option', { name: 'Title', exact: true }).click();
    const rows = picker.getByRole('checkbox');
    expectEqual(
      (await rows.allInnerTexts()).map((text) => text.split('\n')[0]),
      ['Lantern Street', 'Moonlit Workshop', 'Twin Rivers'],
      'series by title',
    );
    await picker.getByRole('checkbox', { name: /Lantern Street/ }).click();
    expectEqual(await picker.getByRole('checkbox', { name: /Lantern Street/ }).getAttribute('aria-checked'), 'true', 'picked');
    await shot(page, '61-gallery-series-picker-dark-desktop');
    await picker.getByRole('button', { name: 'Done', exact: true }).click();
    await picker.waitFor({ state: 'hidden' });
    expectEqual(await images(page).getByRole('button').count(), 1, 'tiles of Lantern Street');
    // the chip of a picked series takes it away again
    await filter.getByRole('button', { name: 'Lantern Street' }).click();
    await images(page).getByRole('button').nth(3).waitFor();
    await closePage(page);
  });

  await check('grid size and text on images are kept in the browser', async () => {
    const page = await openPage({ viewport: DESKTOP });
    await openGallery(page);
    const before = await tilesPerRow(images(page));
    await page.getByRole('button', { name: 'Larger images', exact: true }).click();
    const after = await tilesPerRow(images(page));
    expect(after < before, `a larger size still shows ${after} tiles beside each other (was ${before})`);
    await page.getByRole('combobox', { name: 'Text on images' }).click();
    await page.getByRole('option', { name: 'None', exact: true }).click();
    expectEqual(await images(page).getByText('Ch 2', { exact: true }).count(), 0, 'chapter text with None');
    await page.reload();
    await images(page).getByRole('button').first().waitFor();
    expectEqual(await tilesPerRow(images(page)), after, 'tiles beside each other after a reload');
    expectEqual(await images(page).getByText('Ch 2', { exact: true }).count(), 0, 'chapter text after a reload');
    await page.getByRole('combobox', { name: 'Text on images' }).click();
    await page.getByRole('option', { name: 'Title and chapter', exact: true }).click();
    await page.getByRole('button', { name: 'Smaller images', exact: true }).click();
    await closePage(page);
  });

  await check('albums by series, newest image as the cover, with a way back (keyboard only, dark, small window)', async () => {
    const page = await openPage({ viewport: SMALL, colorScheme: 'dark' });
    await openGallery(page);
    await page.getByRole('button', { name: 'Albums', exact: true }).focus();
    await page.keyboard.press('Enter');
    const moonlitAlbum = albums(page).getByRole('button', { name: 'Open album: Moonlit Workshop, 3 images', exact: true });
    await moonlitAlbum.waitFor();
    expectEqual(
      await albums(page).getByRole('button').evaluateAll((buttons) => buttons.map((b) => b.getAttribute('aria-label'))),
      [
        'Open album: Lantern Street, 1 image',
        'Open album: Twin Rivers, 1 image',
        'Open album: Moonlit Workshop, 3 images',
      ],
      'albums, newest first',
    );
    await assertNoHorizontalOverflow(page, 'the albums');
    await shot(page, '62-gallery-albums-dark-small');
    // the choice is kept
    await page.reload();
    await moonlitAlbum.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('heading', { name: 'Moonlit Workshop', exact: true, level: 2 }).waitFor();
    expectEqual(await images(page).getByRole('button').count(), 3, 'images in the album');
    // inside an album the search finds chapters
    await page.getByRole('searchbox', { name: 'Search chapters', exact: true }).fill('20');
    expectEqual(await images(page).getByRole('button').count(), 1, 'images of chapter 20');
    await assertNoHorizontalOverflow(page, 'an album');
    await shot(page, '63-gallery-album-dark-small');
    await page.getByRole('button', { name: 'All albums', exact: true }).click();
    await moonlitAlbum.waitFor();
    // back to all images for the checks after this one
    await page.getByRole('button', { name: 'All images', exact: true }).click();
    await closePage(page);
  });

  await check('the viewer names the image and opens its chapter at its page', async () => {
    const page = await openPage({ viewport: DESKTOP });
    await openGallery(page);
    await images(page).getByRole('button', { name: 'Open image: Twin Rivers, chapter 2, page 2', exact: true }).click();
    const viewer = page.getByRole('dialog', { name: 'Twin Rivers, chapter 2, page 2', exact: true });
    await viewer.getByText(/^2 of \d+$/).waitFor();
    await shot(page, '64-gallery-viewer-light-desktop');
    await viewer.getByRole('link', { name: 'Open chapter', exact: true }).click();
    const chapter = twinChapters.find((c) => c.chapterNumber === 2);
    await page.waitForURL((url) => url.pathname === `/manga/${twin}/chapter/${chapter.sourceOrder}`);
    // the reader moved to the second page (counted from 0: 1), which it keeps as the last page read
    let lastPageRead = -1;
    for (let i = 0; i < 20 && lastPageRead !== 1; i += 1) {
      await page.waitForTimeout(250);
      const data = await graphql(`query ($id: Int!) { chapter(id: $id) { lastPageRead } }`, { id: chapter.id });
      lastPageRead = data.chapter.lastPageRead;
    }
    expectEqual(lastPageRead, 1, 'the page the reader opened');
    await closePage(page);
  });

  await check('an image whose chapter is gone says so, and a copy can be saved to the device', async () => {
    const page = await openPage({ viewport: DESKTOP, colorScheme: 'dark' });
    await openGallery(page);
    await images(page).getByRole('button', { name: 'Open image: Moonlit Workshop, chapter 99', exact: true }).click();
    const viewer = page.getByRole('dialog', { name: 'Moonlit Workshop, chapter 99', exact: true });
    await viewer.getByRole('button', { name: 'Open chapter', exact: true }).click();
    await viewer.getByRole('status').filter({ hasText: 'This chapter is no longer in the app' }).waitFor();
    expect(page.url().endsWith('/images'), `the page moved to ${page.url()}`);
    await shot(page, '65-gallery-no-chapter-dark-desktop');
    // the arrow keys still move between the images shown
    await page.keyboard.press('ArrowLeft');
    const twinViewer = page.getByRole('dialog', { name: 'Twin Rivers, chapter 2, page 2', exact: true });
    await twinViewer.waitFor();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      twinViewer.getByRole('button', { name: 'Save to device', exact: true }).click(),
    ]);
    expectEqual(download.suggestedFilename(), `Twin Rivers - 2 - ${twinId}.png`, 'the saved file name');
    await closePage(page);
  });

  await check('the editor crops with the keyboard, flips, undoes and saves (dark, small window)', async () => {
    const page = await openPage({ viewport: SMALL, colorScheme: 'dark' });
    await openGallery(page);
    await images(page).getByRole('button', { name: 'Open image: Twin Rivers, chapter 2, page 2', exact: true }).click();
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    const editor = page.getByRole('dialog', { name: 'Edit image', exact: true });
    const crop = editor.getByRole('group', { name: 'Crop area', exact: true });
    await crop.waitFor();
    await crop.focus();
    // ten steps of 1 % narrower, then five steps to the right
    for (let i = 0; i < 10; i += 1) {
      await page.keyboard.press('Shift+ArrowLeft');
    }
    for (let i = 0; i < 5; i += 1) {
      await page.keyboard.press('ArrowRight');
    }
    await editor.getByRole('status').filter({ hasText: 'Keeps 90% of the width and 100% of the height' }).waitFor();
    await editor.getByRole('button', { name: 'Flip', exact: true }).click();
    await editor.getByRole('button', { name: 'Undo', exact: true }).click();
    await editor.getByRole('button', { name: 'Redo', exact: true }).click();
    await assertNoHorizontalOverflow(page, 'the image editor');
    await shot(page, '66-image-editor-dark-small');
    await editor.getByRole('button', { name: 'Save', exact: true }).click();
    await editor.waitFor({ state: 'hidden' });
    const edited = await imageOf(twinId);
    expect(edited.isFlipped, 'the image is not flipped');
    expect(Math.abs(edited.cropRight - edited.cropLeft - 0.9) < 0.011, `width ${edited.cropRight - edited.cropLeft}`);
    expectEqual([edited.cropLeft, edited.cropTop, edited.cropBottom], [0.05, 0, 1], 'the crop');
    // the viewer shows the crop: 270 x 400 of the 300 x 400 picture, in a box of that shape
    const box = await page
      .getByRole('dialog')
      .getByRole('img', { name: 'Twin Rivers, chapter 2, page 2' })
      .evaluate((img) => img.parentElement.getBoundingClientRect().toJSON());
    expect(Math.abs(box.width / box.height - 0.675) < 0.02, `the shown crop is ${box.width} x ${box.height}`);
    await closePage(page);
  });

  await check('Trim borders takes off the frame, Original brings back the whole image', async () => {
    const page = await openPage({ viewport: DESKTOP });
    await openGallery(page);
    await images(page).getByRole('button', { name: 'Open image: Lantern Street, chapter 1', exact: true }).click();
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    const editor = page.getByRole('dialog', { name: 'Edit image', exact: true });
    await editor.getByRole('group', { name: 'Crop area', exact: true }).waitFor();
    expect(await editor.getByRole('button', { name: 'Original', exact: true }).isDisabled(), 'Original is enabled');
    await editor.getByRole('button', { name: 'Trim borders', exact: true }).click();
    // a second trim finds nothing more to take off
    await editor.getByRole('button', { name: 'Trim borders', exact: true }).click();
    await editor.getByRole('status').filter({ hasText: 'No borders to trim' }).waitFor();
    await shot(page, '67-image-editor-trim-light-desktop');
    await editor.getByRole('button', { name: 'Save', exact: true }).click();
    await editor.waitFor({ state: 'hidden' });
    const trimmed = await imageOf(framedId);
    expectEqual(
      [trimmed.cropLeft, trimmed.cropTop, trimmed.cropRight, trimmed.cropBottom],
      [0.1, 0.075, 0.9, 0.925],
      'the crop without the 30 px frame of a 300 x 400 picture',
    );
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await editor.getByRole('button', { name: 'Original', exact: true }).click();
    await editor.getByRole('button', { name: 'Save', exact: true }).click();
    await editor.waitFor({ state: 'hidden' });
    const original = await imageOf(framedId);
    expectEqual([original.cropLeft, original.cropRight, original.isFlipped], [0, 1, false], 'the original image');
    await closePage(page);
  });

  await check('deleting an image asks first, and the last one of a series takes its album away', async () => {
    const page = await openPage({ viewport: DESKTOP_TALL, colorScheme: 'dark' });
    await openGallery(page);
    const count = await images(page).getByRole('button').count();
    await images(page).getByRole('button', { name: 'Open image: Moonlit Workshop, chapter 99', exact: true }).click();
    const viewer = page.getByRole('dialog', { name: 'Moonlit Workshop, chapter 99', exact: true });
    await viewer.getByRole('button', { name: 'Delete', exact: true }).click();
    const confirm = page.getByRole('dialog', { name: 'Delete this image?', exact: true });
    await confirm.getByRole('button', { name: 'Delete', exact: true }).click();
    await confirm.waitFor({ state: 'hidden' });
    await page.keyboard.press('Escape');
    await page.waitForFunction(
      (expected) => document.querySelectorAll('ul[aria-label="Images"] > li').length === expected,
      count - 1,
    );
    expect(!(await imageOf(missingId)), 'the image is still on the server');

    await images(page).getByRole('button', { name: 'Open image: Lantern Street, chapter 1', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
    await confirm.getByRole('button', { name: 'Delete', exact: true }).click();
    await confirm.waitFor({ state: 'hidden' });
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Albums', exact: true }).click();
    await albums(page).getByRole('button').first().waitFor();
    expectEqual(
      await albums(page).getByRole('button', { name: /Lantern Street/ }).count(),
      0,
      'the album of a series without images',
    );
    expect(!(await galleryOf()).some((series) => series.mangaId === lantern), 'Lantern Street is still in the gallery');
    await page.getByRole('button', { name: 'All images', exact: true }).click();
    await closePage(page);
  });
}

// --- 6. Saved panels from the reader ------------------------------------------------------------------------------

const IMAGES_QUERY = `query ($id: Int!) { duskreaderSaved(mangaId: $id) { images { id chapterNumber page pageOffset url } } }`;

async function imagesOf(mangaId) {
  return (await graphql(IMAGES_QUERY, { id: mangaId })).duskreaderSaved.images;
}

/** Waits until the series has [count] images, and gives them. */
async function waitForImages(mangaId, count) {
  let images = [];
  for (let i = 0; i < 40; i += 1) {
    images = await imagesOf(mangaId);
    if (images.length >= count) {
      return images;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`${mangaId} has ${images.length} images, not ${count}`);
}

/** Where the reader shows the page images, top to bottom. */
const pageImages = (page) => page.locator('img[src*="/chapter/"][src*="/page/"]');

/** Scrolls the reader's pages by [y] pixels. */
async function scrollReader(page, y) {
  await pageImages(page).first().evaluate((image, distance) => {
    let element = image.parentElement;
    while (element && element.scrollHeight <= element.clientHeight + 1) {
      element = element.parentElement;
    }
    (element ?? document.scrollingElement).scrollBy({ top: distance });
  }, y);
  await page.waitForTimeout(400);
}

/** Shows the reader's menu (a click in the middle of the page), unless it is already on screen. */
async function showReaderMenu(page) {
  const exit = page.getByRole('button', { name: 'Exit reader', exact: true });
  for (let i = 0; i < 3; i += 1) {
    const box = (await exit.count()) ? await exit.boundingBox({ timeout: 1000 }).catch(() => null) : null;
    if (box && box.x >= 0 && box.y >= 0) {
      return;
    }
    const { width, height } = page.viewportSize();
    await page.mouse.click(width / 2, height / 2);
    await page.waitForTimeout(500);
  }
  throw new Error("the reader's menu doesn't show");
}

export async function readerCaptureChecks(t, ctx) {
  const { check, expect, expectEqual, openPage, closePage, shot, assertNoHorizontalOverflow } = t;
  const { ids } = ctx;
  console.log('Saved panels from the reader');
  const garden = ids['Quiet Garden'];
  const chapter1 = (await chaptersOf(garden)).find((c) => c.chapterNumber === 1);
  const readerPath = `/manga/${garden}/chapter/${chapter1.sourceOrder}`;
  const saved = (page) => page.getByRole('alert').filter({ hasText: 'Saved to the images of chapter 1' });
  const openReader = async (page) => {
    await page.goto(`${serverUrl()}${readerPath}`);
    await pageImages(page).first().waitFor();
    await page.waitForFunction(() =>
      [...document.querySelectorAll('img[src*="/page/"]')].some((img) => img.complete && img.naturalWidth > 0),
    );
  };
  let pageTwoImage;

  await check('the camera saves the whole page and what is on screen, each with its page (continuous vertical)', async () => {
    const page = await openPage({ viewport: DESKTOP });
    await openReader(page);
    await showReaderMenu(page);
    await page.getByRole('button', { name: 'Reading mode', exact: true }).click();
    await page.getByRole('button', { name: 'Continuous vertical', exact: true }).click();
    await page.getByRole('button', { name: 'More ways to save an image', exact: true }).click();
    const menu = page.getByRole('menu', { name: 'Save an image of this page', exact: true });
    expectEqual(
      await menu.getByRole('menuitem').allInnerTexts(),
      ["Save what's on screen", 'Crop and save', 'Save whole page'],
      'the camera menu',
    );
    await shot(page, '70-reader-camera-menu-light-desktop');
    await menu.getByRole('menuitem', { name: 'Save whole page', exact: true }).click();
    await saved(page).first().waitFor();
    const [whole] = await waitForImages(garden, 1);
    expectEqual([whole.chapterNumber, whole.page, whole.pageOffset], [1, 0, 0], 'the whole page');
    // the original file, 480 x 720
    const file = await fetch(`${serverUrl()}${whole.url}`);
    expectEqual(file.headers.get('content-type'), 'image/png', 'the type of the whole page');

    // the middle of the second page in the middle of the screen (pages are 720 px high, 900 px on screen)
    await scrollReader(page, 725 + 360 - 450);
    await showReaderMenu(page);
    await page.getByRole('button', { name: "Save what's on screen", exact: true }).click();
    await saved(page).nth(1).waitFor();
    const images = await waitForImages(garden, 2);
    pageTwoImage = images.find((image) => image.id !== whole.id);
    expectEqual(pageTwoImage.page, 1, 'the page of what was on screen');
    expect(Math.abs(pageTwoImage.pageOffset - 0.5) < 0.05, `the offset is ${pageTwoImage.pageOffset}`);
    await closePage(page);
  });

  await check('the crop dialog saves a panel with the keyboard only (dark, small window)', async () => {
    const page = await openPage({ viewport: SMALL, colorScheme: 'dark' });
    await openReader(page);
    await showReaderMenu(page);
    const camera = page.getByRole('button', { name: 'More ways to save an image', exact: true });
    await camera.focus();
    await page.keyboard.press('Enter');
    const menu = page.getByRole('menu', { name: 'Save an image of this page', exact: true });
    await menu.getByRole('menuitem', { name: 'Crop and save', exact: true }).waitFor();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Crop and save', exact: true });
    const canvas = dialog.getByRole('img', { name: 'Part of the page to save' }).or(dialog.locator('canvas'));
    await canvas.first().waitFor();
    await page.waitForFunction(() => document.activeElement?.tagName === 'CANVAS');
    // smaller, then a little further down
    for (let i = 0; i < 6; i += 1) {
      await page.keyboard.press('Shift+ArrowUp');
    }
    await page.keyboard.press('ArrowDown');
    await assertNoHorizontalOverflow(page, 'the crop dialog');
    await shot(page, '71-reader-crop-dark-small');
    // full screen on a large window too, where the theme limits the height of other dialogs
    await page.setViewportSize({ width: 1920, height: 950 });
    const paper = await dialog.boundingBox();
    expectEqual([paper.x, paper.y, paper.width, paper.height], [0, 0, 1920, 950], 'the crop dialog on a large window');
    await shot(page, '71-reader-crop-dark-large');
    await page.setViewportSize(SMALL);
    await page.keyboard.press('Enter');
    await dialog.waitFor({ state: 'hidden' });
    await saved(page).first().waitFor();
    const images = await waitForImages(garden, 3);
    const crop = images.find((image) => image.page !== null && image.id !== pageTwoImage.id && image.pageOffset !== 0);
    expect(!!crop, `no crop among ${JSON.stringify(images)}`);
    expectEqual(crop.chapterNumber, 1, 'the chapter of the crop');
    await closePage(page);
  });

  await check('saved panels show their page on the Images page and open the reader there', async () => {
    // lower than a page, so the reader has to scroll to bring the middle of page 2 to the middle of the screen
    const page = await openPage({ viewport: { width: 1440, height: 500 }, colorScheme: 'dark' });
    await page.goto(`${serverUrl()}/images`);
    const tiles = page.getByRole('list', { name: 'Images', exact: true });
    await tiles.getByRole('button', { name: 'Open image: Quiet Garden, chapter 1, page 1', exact: true }).first().waitFor();
    await tiles.getByRole('button', { name: 'Open image: Quiet Garden, chapter 1, page 2', exact: true }).first().waitFor();
    await shot(page, '72-gallery-saved-panels-dark-desktop');
    // the image of what was on screen: the middle of page 2
    await tiles
      .getByRole('button', { name: 'Open image: Quiet Garden, chapter 1, page 2', exact: true })
      .filter({ has: page.locator(`img[src*="${pageTwoImage.url}?"]`) })
      .click();
    const viewer = page.getByRole('dialog', { name: 'Quiet Garden, chapter 1, page 2', exact: true });
    await viewer.getByRole('link', { name: 'Open chapter', exact: true }).click();
    await page.waitForURL((url) => url.pathname === readerPath);
    // continuous vertical: the middle of page 2 comes to the middle of the screen once the page is loaded
    await page.waitForFunction(
      (path) => {
        const second = document.querySelector(`img[src*="${path}/page/1?"]`);
        if (!second?.complete || !second.naturalWidth) {
          return false;
        }
        const rect = second.getBoundingClientRect();
        return Math.abs(rect.top + rect.height / 2 - window.innerHeight / 2) < 40;
      },
      `/api/v1${readerPath}`,
      { timeout: 10_000 },
    );
    await shot(page, '73-reader-opened-at-panel-dark-desktop');
    // the page is used once: the route state no longer asks for it, so a reload resumes as usual
    const state = await page.evaluate(() => JSON.stringify(window.history.state?.usr ?? {}));
    expect(!state.includes('duskreaderPage'), `the route state still has the page: ${state}`);
    await closePage(page);
  });

  await check("a chapter's images dialog opens a saved panel's page too", async () => {
    const page = await openPage({ viewport: { width: 1440, height: 1600 } });
    await ctx.openSeries(page, garden);
    await page.getByRole('button', { name: /^Images of chapter 1 \(\d+\)$/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Chapter 1', exact: true });
    await dialog
      .getByRole('button', { name: 'Open image: Chapter 1, page 2', exact: true })
      .filter({ has: page.locator(`img[src*="${pageTwoImage.url}?"]`) })
      .click();
    const viewer = page.getByRole('dialog', { name: 'Chapter 1, page 2', exact: true });
    await viewer.getByRole('link', { name: 'Open chapter', exact: true }).waitFor();
    await shot(page, '74-chapter-image-open-chapter-light-desktop');
    await closePage(page);
  });

  await check("the series page lists the series' images and opens them (dark, small window)", async () => {
    const page = await openPage({ viewport: SMALL, colorScheme: 'dark' });
    await ctx.openSeries(page, garden);
    await page.getByRole('tab', { name: 'Images' }).click();
    const panel = page.getByRole('region', { name: 'Images (3)', exact: true });
    const grid = panel.getByRole('list', { name: 'Images of Quiet Garden', exact: true });
    await grid.getByRole('button').first().waitFor();
    await page.waitForFunction(() =>
      [...document.querySelectorAll('ul[aria-label="Images of Quiet Garden"] img')].every(
        (img) => img.complete && img.naturalWidth > 0,
      ),
    );
    expectEqual(await grid.getByRole('button').count(), 3, 'tiles of Quiet Garden');
    await panel.getByRole('searchbox', { name: 'Search chapters', exact: true }).fill('2');
    await panel.getByText('No images match.').waitFor();
    await panel.getByRole('searchbox', { name: 'Search chapters', exact: true }).fill('');
    await panel.evaluate((element) => element.scrollIntoView({ block: 'start' }));
    await assertNoHorizontalOverflow(page, "the series' images");
    await shot(page, '75-series-images-dark-small');
    await grid
      .getByRole('button', { name: 'Open image: Quiet Garden, chapter 1, page 2', exact: true })
      .filter({ has: page.locator(`img[src*="${pageTwoImage.url}?"]`) })
      .click();
    const viewer = page.getByRole('dialog', { name: 'Quiet Garden, chapter 1, page 2', exact: true });
    await viewer.getByRole('link', { name: 'Open chapter', exact: true }).waitFor();
    await viewer.getByRole('button', { name: 'Edit', exact: true }).waitFor();
    await closePage(page);
    // a series without images says so
    const other = await openPage({ viewport: DESKTOP });
    await ctx.openSeries(other, ids['Paper Cranes']);
    await other.getByRole('tab', { name: 'Images' }).click();
    await other.getByRole('region', { name: 'Images (0)' }).waitFor();
    expectEqual(await other.getByRole('list', { name: 'Images of Paper Cranes' }).count(), 0, 'images of Paper Cranes');
    await closePage(other);
  });

  await check('the reader goes back to the default reading mode', async () => {
    const page = await openPage({ viewport: DESKTOP });
    await openReader(page);
    await showReaderMenu(page);
    await page.getByRole('button', { name: 'Reading mode', exact: true }).click();
    await page.getByRole('button', { name: 'Default', exact: true }).click();
    await page.getByRole('button', { name: 'Reading mode', exact: true }).filter({ hasText: 'Single page' }).waitFor();
    await closePage(page);
  });
}
