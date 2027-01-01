/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.feature.images: ImagesScreen, ImagesViewModel, ImagePreferences, ImageTile, SeriesPicker, ZoomSizes;
// mihon.feature.saved.components.ScreenshotViewerViewModel).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

// Pure logic of the gallery. No imports on purpose, so the tests in tests/webui can run it with Node's built-in test
// runner.

/** An image as the gallery needs it. */
export type GalleryImageLike = {
    id: number;
    mangaId: number;
    chapterNumber: number;
    page?: number | null;
};

export type GalleryChapterLike = { chapterNumber: number; sourceOrder: number };

/** An entry with images; the server sends its images newest first. */
export type GallerySeriesLike<Image extends GalleryImageLike = GalleryImageLike> = {
    mangaId: number;
    title: string;
    images: readonly Image[];
};

/** An image of the "All images" grid, with the series it belongs to. */
export type GalleryItem<Series extends GallerySeriesLike> = {
    image: Series['images'][number];
    series: Series;
};

/** The chapter number of an image that belongs only to an entry, as the Android app keeps it. */
export const NO_CHAPTER = -2;

export const hasChapter = (image: Pick<GalleryImageLike, 'chapterNumber'>): boolean =>
    image.chapterNumber !== NO_CHAPTER;

export const normalizeChapterNumber = (chapterNumber: number): number => Math.round(chapterNumber * 10_000) / 10_000;

/** "3" or "7.5", like PornhwaDb.logic's formatChapter. */
export const formatChapterNumber = (chapterNumber: number): string =>
    Number.isInteger(chapterNumber) ? chapterNumber.toString() : Number(chapterNumber.toFixed(3)).toString();

/** What is written on the images in a grid. */
export type ImageText = 'none' | 'title' | 'chapter' | 'titleAndChapter';

export const IMAGE_TEXTS: readonly ImageText[] = ['none', 'title', 'chapter', 'titleAndChapter'];

export const DEFAULT_IMAGE_TEXT: ImageText = 'titleAndChapter';

export const isImageText = (value: unknown): value is ImageText => IMAGE_TEXTS.includes(value as ImageText);

export type SeriesSort = 'latestImage' | 'mostImages' | 'title';

export const SERIES_SORTS: readonly SeriesSort[] = ['latestImage', 'mostImages', 'title'];

export const isSeriesSort = (value: unknown): value is SeriesSort => SERIES_SORTS.includes(value as SeriesSort);

const newestId = (series: GallerySeriesLike): number => series.images[0]?.id ?? 0;

const compareTitles = (a: string, b: string): number => a.localeCompare(b, undefined, { sensitivity: 'base' });

/** Like the Android app's sortSeries, without pinned entries. Ties keep their order. */
export const sortSeries = <Series extends GallerySeriesLike>(series: readonly Series[], sort: SeriesSort): Series[] => {
    const sorted = [...series];
    switch (sort) {
        case 'latestImage':
            return sorted.sort((a, b) => newestId(b) - newestId(a));
        case 'mostImages':
            return sorted.sort((a, b) => b.images.length - a.images.length);
        case 'title':
            return sorted.sort((a, b) => compareTitles(a.title, b.title));
        default:
            return sorted;
    }
};

/** Whether the series' title holds the query, ignoring case; an empty query matches all. */
export const seriesMatches = (series: Pick<GallerySeriesLike, 'title'>, query: string): boolean =>
    series.title.toLowerCase().includes(query.trim().toLowerCase());

/**
 * The chapter a search asks for: "7.5", "ch 7.5" or "chapter 7.5". Null when the search isn't a chapter number. The
 * Android app compares the written number only; "07.50" finding chapter 7.5 is new.
 */
export const parseChapterQuery = (query: string): number | null => {
    const match = /^(?:ch(?:apter)?\.?\s*)?(\d+(?:\.\d+)?)$/i.exec(query.trim());
    return match ? normalizeChapterNumber(Number(match[1])) : null;
};

export const isOfChapter = (image: Pick<GalleryImageLike, 'chapterNumber'>, query: string): boolean => {
    const chapter = parseChapterQuery(query);
    return chapter !== null && hasChapter(image) && normalizeChapterNumber(image.chapterNumber) === chapter;
};

/** Every image, newest first, with its series. */
export const getAllImages = <Series extends GallerySeriesLike>(series: readonly Series[]): GalleryItem<Series>[] =>
    series
        .flatMap((entry) => entry.images.map((image) => ({ image, series: entry })))
        .sort((a, b) => b.image.id - a.image.id);

/**
 * The "All images" grid: only the picked series (all when none is picked, or when none of them has images any more),
 * and of those the ones whose title matches the search, or images of the chapter it names.
 */
export const filterAllImages = <Series extends GallerySeriesLike>(
    items: readonly GalleryItem<Series>[],
    selectedIds: readonly number[],
    query: string,
): GalleryItem<Series>[] => {
    const present = new Set(items.map((item) => item.series.mangaId));
    const picked = new Set(selectedIds.filter((id) => present.has(id)));
    return items.filter(
        ({ image, series }) =>
            (!picked.size || picked.has(series.mangaId)) && (seriesMatches(series, query) || isOfChapter(image, query)),
    );
};

/** The "Albums" grid: the series whose title matches, the one with the newest image first. */
export const filterAlbums = <Series extends GallerySeriesLike>(series: readonly Series[], query: string): Series[] =>
    sortSeries(
        series.filter((entry) => seriesMatches(entry, query)),
        'latestImage',
    );

/** Inside an album the search only finds chapters, since the title is the album's. */
export const filterAlbumImages = <Image extends GalleryImageLike>(images: readonly Image[], query: string): Image[] =>
    query.trim() ? images.filter((image) => isOfChapter(image, query)) : [...images];

/** How many series the filter row suggests before any is picked, as on Android. */
export const MAX_SERIES_SUGGESTIONS = 5;

/** Beside the "Series" button: the picked series, or else the ones with the newest images. */
export const getFilterChips = <Series extends GallerySeriesLike>(
    series: readonly Series[],
    selectedIds: readonly number[],
): Series[] => {
    const picked = series.filter((entry) => selectedIds.includes(entry.mangaId));
    return picked.length ? picked : sortSeries(series, 'latestImage').slice(0, MAX_SERIES_SUGGESTIONS);
};

export const toggleId = (ids: readonly number[], id: number): number[] =>
    ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id];

// --- Grid sizes ---------------------------------------------------------------------------------------------------

/**
 * The sizes a grid can have, from the smallest tiles to the largest, as tiles beside each other. The Android app
 * pinches between them; here the Smaller and Larger buttons step through them.
 */
export type GridSizes = { columns: readonly number[]; getRatio: (size: number) => number };

const IMAGE_RATIO = 3 / 4;

export const GRID_SIZES = {
    images: { columns: [8, 5, 3, 2, 1], getRatio: () => IMAGE_RATIO },
    wideImages: { columns: [12, 8, 5, 3, 2], getRatio: () => IMAGE_RATIO },
    albums: { columns: [4, 3, 2, 1], getRatio: (size: number) => (size === 3 ? 4 / 3 : 1) },
    wideAlbums: { columns: [8, 6, 4, 2], getRatio: (size: number) => (size === 3 ? 4 / 3 : 1) },
} as const satisfies Record<string, GridSizes>;

/** Where a grid starts. */
export const DEFAULT_GRID_SIZE = 2;

/** A grid at least this wide, in CSS pixels, has more tiles beside each other at every size. */
export const WIDE_GRID_WIDTH = 600;

export const getGridSizes = (kind: 'images' | 'albums', gridWidth: number): GridSizes => {
    const isWide = gridWidth >= WIDE_GRID_WIDTH;
    if (kind === 'albums') {
        return isWide ? GRID_SIZES.wideAlbums : GRID_SIZES.albums;
    }
    return isWide ? GRID_SIZES.wideImages : GRID_SIZES.images;
};

export const clampGridSize = (sizes: GridSizes, size: number): number => {
    const whole = Number.isFinite(size) ? Math.round(size) : DEFAULT_GRID_SIZE;
    return Math.min(Math.max(whole, 0), sizes.columns.length - 1);
};

export const getColumns = (sizes: GridSizes, size: number): number => sizes.columns[clampGridSize(sizes, size)];

/** The width of a tile by its height. */
export const getTileRatio = (sizes: GridSizes, size: number): number => sizes.getRatio(clampGridSize(sizes, size));

export const canShrink = (sizes: GridSizes, size: number): boolean => clampGridSize(sizes, size) > 0;

export const canGrow = (sizes: GridSizes, size: number): boolean =>
    clampGridSize(sizes, size) < sizes.columns.length - 1;

/** Tiles narrower than this, in CSS pixels, have no room for text. */
export const MIN_TEXT_WIDTH = 105;

export const hasRoomForText = (tileWidth: number): boolean => tileWidth >= MIN_TEXT_WIDTH;

/** Which lines an image tile shows at its bottom. */
export const getTileLines = (
    text: ImageText,
    image: Pick<GalleryImageLike, 'chapterNumber'>,
    title: string | null,
): { title: string | null; chapter: string | null } => ({
    title: title !== null && (text === 'title' || text === 'titleAndChapter') ? title : null,
    chapter:
        (text === 'chapter' || text === 'titleAndChapter') && hasChapter(image)
            ? formatChapterNumber(image.chapterNumber)
            : null,
});

// --- Showing an image in a tile -------------------------------------------------------------------------------------

export type CropLike = { cropLeft: number; cropTop: number; cropRight: number; cropBottom: number };

/**
 * How to fill a tile of [tileRatio] (width by height) with the cropped part of an image, cutting off what sticks out
 * on two sides: the image's size and place in the tile, in percent of the tile.
 */
export const getCoverLayout = (crop: CropLike, naturalWidth: number, naturalHeight: number, tileRatio: number) => {
    const fractionWidth = Math.max(crop.cropRight - crop.cropLeft, 0.001);
    const fractionHeight = Math.max(crop.cropBottom - crop.cropTop, 0.001);
    const cropRatio = (fractionWidth * naturalWidth) / (fractionHeight * naturalHeight || 1);
    const isWider = cropRatio >= tileRatio;
    const boxWidth = isWider ? (cropRatio / tileRatio) * 100 : 100;
    const boxHeight = isWider ? 100 : (tileRatio / cropRatio) * 100;
    const width = boxWidth / fractionWidth;
    const height = boxHeight / fractionHeight;
    return {
        width,
        height,
        left: (100 - boxWidth) / 2 - crop.cropLeft * width,
        top: (100 - boxHeight) / 2 - crop.cropTop * height,
    };
};

// --- The viewer -----------------------------------------------------------------------------------------------------

/**
 * The chapter an image opens: the first with exactly its number, as the Android app finds it. Null when the entry
 * has no such chapter any more.
 */
export const findChapter = <Chapter extends GalleryChapterLike>(
    chapters: readonly Chapter[],
    chapterNumber: number,
): Chapter | null => {
    const number = normalizeChapterNumber(chapterNumber);
    return chapters.find((chapter) => normalizeChapterNumber(chapter.chapterNumber) === number) ?? null;
};

/** The parts of an image's title: "Series", "Series, chapter 3" or "Series, chapter 3, page 2". */
export const getImageTitleParts = (
    image: Pick<GalleryImageLike, 'chapterNumber' | 'page'>,
): { chapter: string | null; page: number | null } => {
    if (!hasChapter(image)) {
        return { chapter: null, page: null };
    }
    const page = image.page === null || image.page === undefined ? null : image.page + 1;
    return { chapter: formatChapterNumber(image.chapterNumber), page };
};

const FILE_EXTENSIONS: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/avif': 'avif',
};

/**
 * The name of a saved copy: "Series - 3 - 12.png", like the Android app's "title - chapter - id", without characters
 * that file systems refuse.
 */
export const getDownloadName = (
    title: string,
    image: Pick<GalleryImageLike, 'id' | 'chapterNumber'>,
    mimeType: string,
): string => {
    const chapter = hasChapter(image) ? formatChapterNumber(image.chapterNumber) : null;
    const name = [title.trim(), chapter, String(image.id)]
        .filter((part): part is string => !!part)
        .join(' - ')
        // oxlint-disable-next-line no-control-regex
        .replaceAll(/[\u0000-\u001f<>:"/\\|?*]+/g, '_')
        .slice(0, 180);
    return `${name}.${FILE_EXTENSIONS[mimeType] ?? 'png'}`;
};
