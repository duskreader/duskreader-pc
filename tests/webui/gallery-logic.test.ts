/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Tests for the logic of the gallery, with made-up data.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
    canGrow,
    canShrink,
    clampGridSize,
    DEFAULT_GRID_SIZE,
    filterAlbumImages,
    filterAlbums,
    filterAllImages,
    findChapter,
    formatChapterNumber,
    getAllImages,
    getColumns,
    getCoverLayout,
    getDownloadName,
    getFilterChips,
    getGridSizes,
    getImageTitleParts,
    getTileLines,
    getTileRatio,
    hasRoomForText,
    isImageText,
    isOfChapter,
    isSeriesSort,
    NO_CHAPTER,
    parseChapterQuery,
    sortSeries,
    toggleId,
} from '../../suwayomi-webui/src/features/duskreader/gallery/Gallery.logic.ts';

const image = (id: number, mangaId: number, chapterNumber: number, page: number | null = null) => ({
    id,
    mangaId,
    chapterNumber,
    page,
});

// the server sends each series' images newest first, and the series with the newest image first
const moonlit = { mangaId: 1, title: 'Moonlit Workshop', images: [image(9, 1, 7.5, 0), image(4, 1, 3), image(1, 1, 1)] };
const harbor = { mangaId: 2, title: 'Harbor Lights', images: [image(8, 2, 2, 3)] };
const garden = { mangaId: 3, title: 'quiet Garden', images: [image(6, 3, 12), image(5, 3, 12), image(3, 3, 1)] };
const series = [moonlit, harbor, garden];

describe('sorting series', () => {
    test('latest image, most images and title', () => {
        assert.deepEqual(
            sortSeries([garden, harbor, moonlit], 'latestImage').map((s) => s.mangaId),
            [1, 2, 3],
        );
        assert.deepEqual(
            sortSeries(series, 'mostImages').map((s) => s.mangaId),
            [1, 3, 2],
        );
        assert.deepEqual(
            sortSeries(series, 'title').map((s) => s.title),
            ['Harbor Lights', 'Moonlit Workshop', 'quiet Garden'],
        );
    });

    test('keeps the original list as it is', () => {
        const list = [garden, moonlit];
        sortSeries(list, 'title');
        assert.deepEqual(
            list.map((s) => s.mangaId),
            [3, 1],
        );
    });

    test('stored values are checked', () => {
        assert.equal(isSeriesSort('mostImages'), true);
        assert.equal(isSeriesSort('newest'), false);
        assert.equal(isImageText('chapter'), true);
        assert.equal(isImageText(null), false);
    });
});

describe('searching', () => {
    test('chapter searches', () => {
        assert.equal(parseChapterQuery('7.5'), 7.5);
        assert.equal(parseChapterQuery(' ch 12 '), 12);
        assert.equal(parseChapterQuery('Chapter 07.50'), 7.5);
        assert.equal(parseChapterQuery('ch.3'), 3);
        assert.equal(parseChapterQuery('Moonlit'), null);
        assert.equal(parseChapterQuery(''), null);
        assert.equal(isOfChapter(image(1, 1, 7.5), '7.5'), true);
        assert.equal(isOfChapter(image(1, 1, 7.5), '7'), false);
        assert.equal(isOfChapter(image(1, 1, NO_CHAPTER), '2'), false);
    });

    test('all images are newest first, with their series', () => {
        const items = getAllImages(series);
        assert.deepEqual(
            items.map((item) => item.image.id),
            [9, 8, 6, 5, 4, 3, 1],
        );
        assert.equal(items[1].series.title, 'Harbor Lights');
    });

    test('the All images grid finds titles and chapters, in the picked series only', () => {
        const items = getAllImages(series);
        const ids = (selected: number[], query: string) =>
            filterAllImages(items, selected, query).map((item) => item.image.id);
        assert.deepEqual(ids([], ''), [9, 8, 6, 5, 4, 3, 1]);
        assert.deepEqual(ids([], 'GARDEN'), [6, 5, 3]);
        // a chapter number finds that chapter in every series, and titles holding it
        assert.deepEqual(ids([], '1'), [3, 1]);
        assert.deepEqual(ids([], '12'), [6, 5]);
        assert.deepEqual(ids([1], '1'), [1]);
        assert.deepEqual(ids([1, 2], ''), [9, 8, 4, 1]);
        // a picked series without images any more no longer filters
        assert.deepEqual(ids([42], 'harbor'), [8]);
        assert.deepEqual(ids([], 'nothing like it'), []);
    });

    test('albums match by title, newest first', () => {
        assert.deepEqual(
            filterAlbums([garden, harbor, moonlit], '').map((s) => s.mangaId),
            [1, 2, 3],
        );
        assert.deepEqual(
            filterAlbums(series, 'lights').map((s) => s.mangaId),
            [2],
        );
    });

    test('inside an album the search finds chapters only', () => {
        assert.deepEqual(
            filterAlbumImages(moonlit.images, '').map((i) => i.id),
            [9, 4, 1],
        );
        assert.deepEqual(
            filterAlbumImages(moonlit.images, 'ch 3').map((i) => i.id),
            [4],
        );
        assert.deepEqual(filterAlbumImages(moonlit.images, 'Moonlit'), []);
    });
});

describe('the series filter', () => {
    test('picked series, or else the ones with the newest images', () => {
        const many = Array.from({ length: 7 }, (_, i) => ({
            mangaId: i + 1,
            title: `Series ${i + 1}`,
            images: [image(i + 1, i + 1, 1)],
        }));
        assert.deepEqual(
            getFilterChips(many, []).map((s) => s.mangaId),
            [7, 6, 5, 4, 3],
        );
        assert.deepEqual(
            getFilterChips(many, [2, 1]).map((s) => s.mangaId),
            [1, 2],
        );
    });

    test('toggling a series', () => {
        assert.deepEqual(toggleId([1, 2], 2), [1]);
        assert.deepEqual(toggleId([1], 3), [1, 3]);
    });
});

describe('grid sizes', () => {
    test('narrow and wide grids, as on Android', () => {
        const images = getGridSizes('images', 390);
        const wide = getGridSizes('images', 1200);
        assert.equal(getColumns(images, DEFAULT_GRID_SIZE), 3);
        assert.equal(getColumns(wide, DEFAULT_GRID_SIZE), 5);
        assert.equal(getColumns(images, 0), 8);
        assert.equal(getColumns(images, 4), 1);
        assert.equal(getTileRatio(images, 1), 3 / 4);
        const albums = getGridSizes('albums', 599);
        assert.equal(getColumns(albums, DEFAULT_GRID_SIZE), 2);
        assert.equal(getTileRatio(albums, 3), 4 / 3);
        assert.equal(getTileRatio(albums, 2), 1);
        assert.equal(getColumns(getGridSizes('albums', 600), 0), 8);
    });

    test('sizes stay in range', () => {
        const albums = getGridSizes('albums', 800);
        assert.equal(clampGridSize(albums, 9), 3);
        assert.equal(clampGridSize(albums, -1), 0);
        assert.equal(clampGridSize(albums, Number.NaN), DEFAULT_GRID_SIZE);
        assert.equal(canShrink(albums, 0), false);
        assert.equal(canGrow(albums, 3), false);
        assert.equal(canGrow(albums, 2), true);
    });

    test('text needs room', () => {
        assert.equal(hasRoomForText(104), false);
        assert.equal(hasRoomForText(105), true);
    });

    test('tile lines follow the text setting', () => {
        assert.deepEqual(getTileLines('titleAndChapter', image(1, 1, 7.5), 'Moonlit'), {
            title: 'Moonlit',
            chapter: '7.5',
        });
        assert.deepEqual(getTileLines('chapter', image(1, 1, 7.5), 'Moonlit'), { title: null, chapter: '7.5' });
        assert.deepEqual(getTileLines('title', image(1, 1, 7.5), 'Moonlit'), { title: 'Moonlit', chapter: null });
        assert.deepEqual(getTileLines('none', image(1, 1, 7.5), 'Moonlit'), { title: null, chapter: null });
        // inside an album the title is clear, and an image without a chapter has none
        assert.deepEqual(getTileLines('titleAndChapter', image(1, 1, 2), null), { title: null, chapter: '2' });
        assert.deepEqual(getTileLines('titleAndChapter', image(1, 1, NO_CHAPTER), 'Moonlit'), {
            title: 'Moonlit',
            chapter: null,
        });
    });
});

describe('filling a tile', () => {
    const whole = { cropLeft: 0, cropTop: 0, cropRight: 1, cropBottom: 1 };

    test('a tall image in a square tile is cut at the top and bottom', () => {
        assert.deepEqual(getCoverLayout(whole, 100, 200, 1), { width: 100, height: 200, left: 0, top: -50 });
    });

    test('a wide image in a 3:4 tile is cut at the sides', () => {
        const layout = getCoverLayout(whole, 400, 300, 3 / 4);
        assert.ok(Math.abs(layout.width - 177.777) < 0.01);
        assert.equal(layout.height, 100);
        assert.ok(Math.abs(layout.left - -38.888) < 0.01);
    });

    test('a crop fills the tile with its own part', () => {
        // the right half of a 200 x 100 image is square
        const layout = getCoverLayout({ cropLeft: 0.5, cropTop: 0, cropRight: 1, cropBottom: 1 }, 200, 100, 1);
        assert.deepEqual(layout, { width: 200, height: 100, left: -100, top: 0 });
    });
});

describe('the viewer', () => {
    const chapters = [
        { chapterNumber: 2, sourceOrder: 2 },
        { chapterNumber: 2, sourceOrder: 5 },
        { chapterNumber: 7.0999999, sourceOrder: 3 },
    ];

    test('an image opens the first chapter with its exact number', () => {
        assert.equal(findChapter(chapters, 2)?.sourceOrder, 2);
        assert.equal(findChapter(chapters, 7.1)?.sourceOrder, 3);
        assert.equal(findChapter(chapters, 3), null);
        assert.equal(findChapter([], 1), null);
    });

    test('title parts', () => {
        assert.deepEqual(getImageTitleParts(image(1, 1, 7.5, 0)), { chapter: '7.5', page: 1 });
        assert.deepEqual(getImageTitleParts(image(1, 1, 3)), { chapter: '3', page: null });
        assert.deepEqual(getImageTitleParts(image(1, 1, NO_CHAPTER, 2)), { chapter: null, page: null });
    });

    test('chapter numbers are written without noise', () => {
        assert.equal(formatChapterNumber(7), '7');
        assert.equal(formatChapterNumber(7.0999999), '7.1');
    });

    test('names of saved copies', () => {
        assert.equal(getDownloadName('Moonlit Workshop', image(12, 1, 3), 'image/png'), 'Moonlit Workshop - 3 - 12.png');
        assert.equal(getDownloadName('A/B: "C"?', image(5, 1, 7.5), 'image/jpeg'), 'A_B_ _C_ - 7.5 - 5.jpg');
        assert.equal(getDownloadName('Garden', image(5, 1, NO_CHAPTER), 'image/unknown'), 'Garden - 5.png');
    });
});
