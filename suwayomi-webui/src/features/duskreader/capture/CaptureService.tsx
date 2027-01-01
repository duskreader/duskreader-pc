/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (ReaderActivity.capture, openCapture, openCrop, onChapterImagesAdded; ReaderViewModel.saveCapture, saveCrop,
// savePageToChapter; mihon.feature.pagecrop.PageStrip.cut).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

// Saves panels and pages from the reader to the images of their chapter. Page images come from the same Suwayomi
// server as the web interface, so a canvas can read them.

import Button from '@mui/material/Button';
import { closeSnackbar } from 'notistack';
import { t } from '@lingui/core/macro';
import { requestManager } from '@/lib/requests/RequestManager.ts';
import { Notifications } from '@/base/notification/Notifications.ts';
import { defaultPromiseErrorHandler } from '@/lib/DefaultPromiseErrorHandler.ts';
import { formatChapter } from '@/features/pornhwadb/PornhwaDb.logic.ts';
import { SavedRequests } from '@/features/duskreader/saved/Saved.requests.ts';
import { ACCEPTED_IMAGE_TYPES, MAX_IMAGE_BYTES } from '@/features/duskreader/saved/memory/Memory.logic.ts';
import type { Rect, Size, StripPart } from '@/features/duskreader/capture/Capture.logic.ts';
import {
    coerceIn,
    fitCanvasSize,
    getNeighbours,
    getPageAtScreenY,
    getPosition,
    getStripHeight,
    getStripWidth,
    getVisibleSource,
    isEmptyRect,
    JPEG_QUALITY,
    layOutStrip,
    rectHeight,
    rectWidth,
    screenToStrip,
    screenYToStrip,
    sliceStrip,
    toPageArea,
    toPixelRegion,
    withoutSides,
} from '@/features/duskreader/capture/Capture.logic.ts';
import type { ReaderChapterPages } from '@/features/duskreader/capture/CaptureReader.ts';
import {
    areBordersCropped,
    findPage,
    getCurrentChapterPages,
    getCurrentPageIndex,
    getImageRect,
    getShownImage,
    getViewport,
    isVerticalStripMode,
} from '@/features/duskreader/capture/CaptureReader.ts';
import type { PageCrop } from '@/features/duskreader/capture/CaptureStore.ts';
import { CaptureStore } from '@/features/duskreader/capture/CaptureStore.ts';

/** An image ready to be drawn on a canvas, with what gives it back once it isn't needed. */
export type LoadedImage = { image: CanvasImageSource; width: number; height: number; cleanup: () => void };

const showNotLoaded = () => Notifications.warn(t`Wait for the page to load first`);
const showSaveError = (error: unknown) => {
    defaultPromiseErrorHandler('CaptureService::save')(error);
    Notifications.error(t`Couldn't save the image`);
};

// ---------------------------------------------------------------------------------------------------------------------
// Images and canvases

/** Loads the page at [url] as it is in its file, through Suwayomi's image requests (with its log-in and cache). */
export const loadPageImage = async (url: string): Promise<LoadedImage> => {
    const request = await requestManager.requestImage(url, { ignoreQueue: true });
    try {
        const source = await request.response;
        const image = new Image();
        image.crossOrigin = 'anonymous';
        image.src = source;
        await image.decode();
        return { image, width: image.naturalWidth, height: image.naturalHeight, cleanup: request.cleanup };
    } catch (error) {
        request.cleanup();
        throw error;
    }
};

const createCanvas = ({ width, height }: Size): HTMLCanvasElement => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
};

const get2d = (canvas: HTMLCanvasElement): CanvasRenderingContext2D => {
    const context = canvas.getContext('2d', { willReadFrequently: false });
    if (!context) {
        throw new Error('CaptureService: no 2d canvas');
    }
    return context;
};

/**
 * Draws [region] of a strip of [images] laid out as [parts], like PageStrip.cut. Drawing is done at once, so the
 * images can be given back as soon as this returns. What is very large is scaled down to fit a canvas.
 */
export const drawStripRegion = (
    images: readonly Pick<LoadedImage, 'image'>[],
    parts: readonly StripPart[],
    region: Rect,
): HTMLCanvasElement => {
    const size = fitCanvasSize(rectWidth(region), rectHeight(region));
    const canvas = createCanvas(size);
    const context = get2d(canvas);
    // a JPEG has no see-through parts: those of a page come out white, as on paper
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, size.width, size.height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    sliceStrip(parts, region).forEach(({ index, source, target }) => {
        context.drawImage(
            images[index].image,
            source.left,
            source.top,
            rectWidth(source),
            rectHeight(source),
            target.left * size.scale,
            target.top * size.scale,
            rectWidth(target) * size.scale,
            rectHeight(target) * size.scale,
        );
    });
    return canvas;
};

/** The canvas without its plain sides, like Android's Bitmap.withoutSides. */
const trimSides = (canvas: HTMLCanvasElement): HTMLCanvasElement => {
    const pixels = get2d(canvas).getImageData(0, 0, canvas.width, canvas.height);
    const columns = withoutSides(pixels);
    if (!columns) {
        return canvas;
    }
    const trimmed = createCanvas({ width: columns.right - columns.left, height: canvas.height });
    get2d(trimmed).drawImage(canvas, -columns.left, 0);
    return trimmed;
};

const toJpeg = (canvas: HTMLCanvasElement): Promise<Blob> =>
    new Promise((resolve, reject) => {
        canvas.toBlob(
            (blob) => (blob ? resolve(blob) : reject(new Error('CaptureService: the canvas gave no image'))),
            'image/jpeg',
            JPEG_QUALITY,
        );
    });

const toFile = (blob: Blob, name: string) => new File([blob], name, { type: blob.type || 'image/jpeg' });

// ---------------------------------------------------------------------------------------------------------------------
// Saving

type SaveTarget = { mangaId: number; chapterNumber: number; page: number; pageOffset: number };

/** Keeps [blob] with the images of its chapter, then says so with a way to take it back. */
const save = async (blob: Blob | Promise<Blob>, { mangaId, chapterNumber, page, pageOffset }: SaveTarget) => {
    try {
        const file = toFile(await blob, `page-${page + 1}.jpg`);
        const image = await SavedRequests.addImage(mangaId, chapterNumber, file, {
            page,
            pageOffset: coerceIn(pageOffset, 0, 1),
        });
        const chapter = formatChapter(chapterNumber);
        Notifications.success(t`Saved to the images of chapter ${chapter}`, {
            app: {
                autoHideDuration: 5000,
                action: (key) => (
                    <Button
                        color="inherit"
                        size="small"
                        onClick={() => {
                            closeSnackbar(key);
                            SavedRequests.deleteImage(image.id).catch(
                                defaultPromiseErrorHandler('CaptureService::undo'),
                            );
                        }}
                    >
                        {t`Undo`}
                    </Button>
                ),
            },
        });
    } catch (error) {
        showSaveError(error);
    }
};

// ---------------------------------------------------------------------------------------------------------------------
// What the reader shows

/** The pages of the current chapter that the reader shows now, with where, and the one in the middle of the screen. */
type ShownPages = {
    pages: ReaderChapterPages;
    viewport: Rect;
    /** indexes in the chapter, in order */
    indexes: number[];
    images: HTMLImageElement[];
    rects: Rect[];
    /** which of them is in the middle of the screen */
    main: number;
    /** whether they are below each other, so what is saved can run from one into the next */
    isStrip: boolean;
};

/** Like Android's getVisiblePosition; null when the page in the middle isn't loaded yet. */
const getShownPages = (): ShownPages | null => {
    const pages = getCurrentChapterPages();
    if (!pages) {
        return null;
    }
    const viewport = getViewport();
    const current = getCurrentPageIndex();
    if (!isVerticalStripMode()) {
        // pages that are turned rather than scrolled through don't continue each other
        const image = pages.isLoaded(current) ? getShownImage(pages.urls[current]) : null;
        if (!image) {
            return null;
        }
        return {
            pages,
            viewport,
            indexes: [current],
            images: [image],
            rects: [getImageRect(image)],
            main: 0,
            isStrip: false,
        };
    }

    const shown: { index: number; image: HTMLImageElement; rect: Rect }[] = [];
    pages.urls.forEach((url, index) => {
        const image = pages.isLoaded(index) ? getShownImage(url) : null;
        const rect = image ? getImageRect(image) : null;
        if (image && rect && rect.bottom > viewport.top && rect.top < viewport.bottom && rectHeight(rect) > 0) {
            shown.push({ index, image, rect });
        }
    });
    const centerY = (viewport.top + viewport.bottom) / 2;
    const main = getPageAtScreenY(
        centerY,
        shown.map(({ rect }) => rect),
    );
    if (main < 0) {
        return null;
    }
    // only pages that follow each other without one missing in between
    let first = main;
    while (first > 0 && shown[first - 1].index === shown[first].index - 1) {
        first -= 1;
    }
    let last = main;
    while (last < shown.length - 1 && shown[last + 1].index === shown[last].index + 1) {
        last += 1;
    }
    const run = shown.slice(first, last + 1);
    return {
        pages,
        viewport,
        indexes: run.map(({ index }) => index),
        images: run.map(({ image }) => image),
        rects: run.map(({ rect }) => rect),
        main: main - first,
        isStrip: true,
    };
};

const getSize = (image: HTMLImageElement): Size => ({ width: image.naturalWidth, height: image.naturalHeight });

export class CaptureService {
    /**
     * "Save what's on screen": the part of the page images that the reader shows, without plain sides. In a
     * continuous mode that can be several pages, in the others it is the current page.
     */
    static async captureScreen(): Promise<void> {
        const shown = getShownPages();
        if (!shown) {
            showNotLoaded();
            return;
        }
        const { pages, viewport, indexes, images, rects, main, isStrip } = shown;
        try {
            // drawn from the images the reader shows, so it is what the screen shows, borders cut off or not
            const parts = layOutStrip(images[main].naturalWidth, images.map(getSize));
            const width = getStripWidth(parts);
            const height = getStripHeight(parts);
            let region: Rect;
            let centerY: number;
            if (isStrip) {
                region = toPixelRegion(screenToStrip(viewport, rects, parts, main), width, height);
                centerY = screenYToStrip((viewport.top + viewport.bottom) / 2, rects, parts);
            } else {
                const source = getVisibleSource(viewport, rects[0], getSize(images[0]));
                if (!source) {
                    showNotLoaded();
                    return;
                }
                region = source;
                centerY = (source.top + source.bottom) / 2;
            }
            if (isEmptyRect(region)) {
                showNotLoaded();
                return;
            }
            const canvas = trimSides(
                drawStripRegion(
                    images.map((image) => ({ image })),
                    parts,
                    region,
                ),
            );
            const position = getPosition(parts, coerceIn(centerY, 0, height));
            await save(toJpeg(canvas), {
                mangaId: pages.mangaId,
                chapterNumber: pages.chapterNumber,
                page: indexes[position.index],
                pageOffset: position.offset,
            });
        } catch (error) {
            showSaveError(error);
        }
    }

    /** "Crop and save" from the top bar: starts with all that the screen shows, like Android's openCapture. */
    static openCropOfScreen(): void {
        const shown = getShownPages();
        if (!shown) {
            showNotLoaded();
            return;
        }
        const { pages, viewport, indexes, rects, main, isStrip } = shown;
        const index = indexes[main];
        const rect = rects[main];
        const offset = coerceIn(((viewport.top + viewport.bottom) / 2 - rect.top) / (rectHeight(rect) || 1), 0, 1);
        CaptureService.openCrop(pages, index, offset, {
            startsWithScreen: true,
            // the crop shows pages as they are in their files, so what the screen shows is only known without borders
            // cut off
            area: areBordersCropped() ? null : toPageArea(viewport, rect),
            canRunOn: isStrip,
        });
    }

    /** "Crop and save" for the page at [url], from a right click or a long press on it, around [offset] down it. */
    static openCropOfPage(url: string, offset: number = 0.5): void {
        const found = findPage(url);
        if (!found) {
            Notifications.error(t`This page can't be cropped`);
            return;
        }
        if (found.pages) {
            if (!found.pages.isLoaded(found.index)) {
                showNotLoaded();
                return;
            }
            CaptureService.openCrop(found.pages, found.index, offset, {
                startsWithScreen: false,
                canRunOn: isVerticalStripMode(),
            });
            return;
        }
        // a page of the chapter before or after: only that page
        const mangaId = getCurrentChapterPages()?.mangaId;
        if (mangaId === undefined) {
            showNotLoaded();
            return;
        }
        CaptureStore.openCrop({
            mangaId,
            chapterNumber: found.chapterNumber,
            urls: [url],
            pageIndexes: [found.index],
            mainIndex: 0,
            offset,
            startsWithScreen: false,
        });
    }

    private static openCrop(
        pages: ReaderChapterPages,
        index: number,
        offset: number,
        { startsWithScreen, area, canRunOn }: { startsWithScreen: boolean; area?: Rect | null; canRunOn: boolean },
    ): void {
        const pageIndexes = canRunOn ? getNeighbours(index, pages.urls.length, pages.isLoaded) : [index];
        CaptureStore.openCrop({
            mangaId: pages.mangaId,
            chapterNumber: pages.chapterNumber,
            urls: pageIndexes.map((pageIndex) => pages.urls[pageIndex]),
            pageIndexes,
            mainIndex: pageIndexes.indexOf(index),
            offset,
            startsWithScreen,
            area,
        });
    }

    /**
     * Saves [region] of the crop's strip, like Android's saveCrop: the page is the one under the middle of the region
     * and the offset how far down that page the middle is. The images can be given back once this returns.
     */
    static saveCrop(crop: PageCrop, images: readonly LoadedImage[], parts: readonly StripPart[], region: Rect): void {
        if (isEmptyRect(region)) {
            return;
        }
        let canvas: HTMLCanvasElement;
        try {
            canvas = drawStripRegion(images, parts, region);
        } catch (error) {
            showSaveError(error);
            return;
        }
        const position = getPosition(parts, (region.top + region.bottom) / 2);
        save(toJpeg(canvas), {
            mangaId: crop.mangaId,
            chapterNumber: crop.chapterNumber,
            page: crop.pageIndexes[position.index],
            pageOffset: position.offset,
        }).catch(defaultPromiseErrorHandler('CaptureService::saveCrop'));
    }

    /**
     * "Save to chapter images" (Android's savePageToChapter): the whole page as it is in its file, at offset 0. The
     * page at [url], or the current one.
     */
    static async saveWholePage(url?: string): Promise<void> {
        const current = getCurrentChapterPages();
        const pageUrl = url ?? current?.urls[getCurrentPageIndex()];
        const found = pageUrl ? findPage(pageUrl) : null;
        const mangaId = current?.mangaId;
        if (!pageUrl || !found || mangaId === undefined || (found.pages && !found.pages.isLoaded(found.index))) {
            showNotLoaded();
            return;
        }
        await save(CaptureService.getOriginal(pageUrl), {
            mangaId,
            chapterNumber: found.chapterNumber,
            page: found.index,
            pageOffset: 0,
        });
    }

    /** The file of a page; one the server wouldn't keep (another type, or too large) is saved as a JPEG instead. */
    private static async getOriginal(url: string): Promise<Blob> {
        const request = await requestManager.requestImage(url, { useFetchApi: true, ignoreQueue: true });
        try {
            const blob = await (await fetch(await request.response)).blob();
            const isKept =
                (ACCEPTED_IMAGE_TYPES as readonly string[]).includes(blob.type) && blob.size <= MAX_IMAGE_BYTES;
            if (isKept) {
                return blob;
            }
        } catch (error) {
            defaultPromiseErrorHandler('CaptureService::getOriginal')(error);
        } finally {
            request.cleanup();
        }
        const loaded = await loadPageImage(url);
        try {
            const size = { width: loaded.width, height: loaded.height };
            const parts = layOutStrip(size.width, [size]);
            return await toJpeg(
                drawStripRegion([loaded], parts, { left: 0, top: 0, right: size.width, bottom: size.height }),
            );
        } finally {
            loaded.cleanup();
        }
    }
}
