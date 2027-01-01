/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.feature.pagecrop.PageStrip, mihon.feature.pagecrop.PageCropState, ReaderPage.withNeighbours,
// mihon.feature.saved.image.ImageEditing: findContent, findColumns, countPlain, withoutSides).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

// Pure logic for saving panels from the reader. No imports on purpose, so the tests in tests/webui can run it with
// Node's built-in test runner.

export type Rect = { left: number; top: number; right: number; bottom: number };
export type Point = { x: number; y: number };
export type Size = { width: number; height: number };

export const rectWidth = (rect: Rect): number => rect.right - rect.left;
export const rectHeight = (rect: Rect): number => rect.bottom - rect.top;
export const isEmptyRect = (rect: Rect): boolean => rect.left >= rect.right || rect.top >= rect.bottom;
export const rectCenter = (rect: Rect): Point => ({ x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2 });

export const intersectRects = (a: Rect, b: Rect): Rect => ({
    left: Math.max(a.left, b.left),
    top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right),
    bottom: Math.min(a.bottom, b.bottom),
});

export const inflateRect = (rect: Rect, by: number): Rect => ({
    left: rect.left - by,
    top: rect.top - by,
    right: rect.right + by,
    bottom: rect.bottom + by,
});

export const containsPoint = (rect: Rect, point: Point): boolean =>
    point.x >= rect.left && point.x < rect.right && point.y >= rect.top && point.y < rect.bottom;

export const translateRect = (rect: Rect, dx: number, dy: number): Rect => ({
    left: rect.left + dx,
    top: rect.top + dy,
    right: rect.right + dx,
    bottom: rect.bottom + dy,
});

export const coerceIn = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), max);

export const lerp = (from: number, to: number, fraction: number): number => from + (to - from) * fraction;

export const lerpRect = (from: Rect, to: Rect, fraction: number): Rect => ({
    left: lerp(from.left, to.left, fraction),
    top: lerp(from.top, to.top, fraction),
    right: lerp(from.right, to.right, fraction),
    bottom: lerp(from.bottom, to.bottom, fraction),
});

// ---------------------------------------------------------------------------------------------------------------------
// Which pages a crop can run on into

/** As on Android: up to 3 pages on each side, stopping at the first one that isn't loaded. */
export const MAX_NEIGHBOURS = 3;

/** The indexes of the loaded pages right around [index], in order, as a panel can be cut off at the end of a page. */
export const getNeighbours = (
    index: number,
    pageCount: number,
    isLoaded: (index: number) => boolean,
    maxNeighbours: number = MAX_NEIGHBOURS,
): number[] => {
    if (index < 0 || index >= pageCount) {
        return [];
    }
    const before: number[] = [];
    for (let i = index - 1; i >= Math.max(0, index - maxNeighbours) && isLoaded(i); i -= 1) {
        before.unshift(i);
    }
    const after: number[] = [];
    for (let i = index + 1; i <= Math.min(pageCount - 1, index + maxNeighbours) && isLoaded(i); i += 1) {
        after.push(i);
    }
    return [...before, index, ...after];
};

// ---------------------------------------------------------------------------------------------------------------------
// The strip: pages below each other as if they were one picture

/** Where a page is in a strip, with [scale] pixels of the strip for each of its own. */
export type StripPart = { width: number; height: number; top: number; scale: number; bottom: number };

/** A part of a page, in its own pixels, and where it goes, in pixels from the top left of what is cut out. */
export type StripSlice = { index: number; source: Rect; target: Rect };

/** Puts pages with these sizes below each other, all as wide as [width]. */
export const layOutStrip = (width: number, sizes: readonly Size[]): StripPart[] => {
    let top = 0;
    return sizes.map((size) => {
        const scale = width / size.width;
        const part = { width: size.width, height: size.height, top, scale, bottom: top + size.height * scale };
        top = part.bottom;
        return part;
    });
};

export const getStripWidth = (parts: readonly StripPart[]): number =>
    parts.length ? parts[0].width * parts[0].scale : 0;

export const getStripHeight = (parts: readonly StripPart[]): number =>
    parts.length ? parts[parts.length - 1].bottom : 0;

/** Where [area] of a page is in the strip; [area] is from the page's top left and in widths of the page. */
export const toStrip = (part: StripPart, area: Rect): Rect => {
    const shownWidth = part.width * part.scale;
    return {
        left: area.left * shownWidth,
        top: part.top + area.top * shownWidth,
        right: area.right * shownWidth,
        bottom: part.top + area.bottom * shownWidth,
    };
};

/** What each page has of [region], which is in pixels of the strip. Pages that only touch it are left out. */
export const sliceStrip = (parts: readonly StripPart[], region: Rect): StripSlice[] =>
    parts.flatMap((part, index) => {
        if (part.bottom <= region.top || part.top >= region.bottom) {
            return [];
        }
        const left = coerceIn(Math.floor(region.left / part.scale), 0, part.width);
        const right = coerceIn(Math.ceil(region.right / part.scale), 0, part.width);
        const top = coerceIn(Math.floor((region.top - part.top) / part.scale), 0, part.height);
        const bottom = coerceIn(Math.ceil((region.bottom - part.top) / part.scale), 0, part.height);
        if (left >= right || top >= bottom) {
            return [];
        }
        return [
            {
                index,
                source: { left, top, right, bottom },
                target: {
                    left: left * part.scale - region.left,
                    top: top * part.scale + part.top - region.top,
                    right: right * part.scale - region.left,
                    bottom: bottom * part.scale + part.top - region.top,
                },
            },
        ];
    });

/** How far down the strip the point at [offset] (0 to 1) of page [index] is. */
export const getStripTop = (parts: readonly StripPart[], index: number, offset: number): number => {
    const part = parts[index];
    return part.top + (part.bottom - part.top) * offset;
};

/** The page at [top] of the strip, and how far down that page it is, from 0 to 1. */
export const getPosition = (parts: readonly StripPart[], top: number): { index: number; offset: number } => {
    const found = parts.findIndex((part) => top < part.bottom);
    const index = found >= 0 ? found : parts.length - 1;
    const part = parts[index];
    const height = part.bottom - part.top;
    return { index, offset: height > 0 ? coerceIn((top - part.top) / height, 0, 1) : 0 };
};

/** A region of the strip in whole pixels, inside it. */
export const toPixelRegion = (region: Rect, width: number, height: number): Rect => ({
    left: coerceIn(Math.round(region.left), 0, Math.round(width)),
    top: coerceIn(Math.round(region.top), 0, Math.round(height)),
    right: coerceIn(Math.round(region.right), 0, Math.round(width)),
    bottom: coerceIn(Math.round(region.bottom), 0, Math.round(height)),
});

// ---------------------------------------------------------------------------------------------------------------------
// From what the reader shows to the strip

/**
 * How far down the strip the line [y] of the screen is, from where the pages of the strip are shown ([rects], in screen
 * pixels, in the order of [parts]). A line in the gap between two pages is put at the end of the first one; lines
 * above the first page or below the last one go on at the scale of that page, so they can be clamped later.
 */
export const screenYToStrip = (y: number, rects: readonly Rect[], parts: readonly StripPart[]): number => {
    const along = (index: number) => {
        const rect = rects[index];
        const part = parts[index];
        const shown = rectHeight(rect);
        return part.top + (shown > 0 ? (y - rect.top) / shown : 0) * (part.bottom - part.top);
    };
    if (!rects.length) {
        return 0;
    }
    if (y < rects[0].top) {
        return along(0);
    }
    for (let index = 0; index < rects.length; index += 1) {
        if (y <= rects[index].bottom) {
            return along(index);
        }
        const next = rects[index + 1];
        if (next && y < next.top) {
            return parts[index].bottom;
        }
    }
    return along(rects.length - 1);
};

/**
 * The part of the strip that [screen] shows, in pixels of the strip and not clamped. Sideways it follows the page
 * [mainIndex], as all pages are scaled to its width.
 */
export const screenToStrip = (
    screen: Rect,
    rects: readonly Rect[],
    parts: readonly StripPart[],
    mainIndex: number,
): Rect => {
    const main = rects[mainIndex];
    const width = getStripWidth(parts);
    const shownWidth = rectWidth(main) || 1;
    return {
        left: ((screen.left - main.left) / shownWidth) * width,
        top: screenYToStrip(screen.top, rects, parts),
        right: ((screen.right - main.left) / shownWidth) * width,
        bottom: screenYToStrip(screen.bottom, rects, parts),
    };
};

/** The page shown at the line [y] of the screen, or the nearest one; -1 without pages. */
export const getPageAtScreenY = (y: number, rects: readonly Rect[]): number => {
    let best = -1;
    let bestDistance = Number.POSITIVE_INFINITY;
    rects.forEach((rect, index) => {
        const distance = Math.max(rect.top - y, y - rect.bottom, 0);
        if (distance < bestDistance) {
            best = index;
            bestDistance = distance;
        }
    });
    return best;
};

/**
 * Where the picture of an image is in its element's box when the picture keeps its shape (CSS object-fit: contain), with
 * [alignX] and [alignY] from 0 (left, top) to 1 (right, bottom), like CSS object-position.
 */
export const getContainedRect = (box: Rect, natural: Size, alignX: number = 0.5, alignY: number = 0.5): Rect => {
    const boxWidth = rectWidth(box);
    const boxHeight = rectHeight(box);
    if (boxWidth <= 0 || boxHeight <= 0 || natural.width <= 0 || natural.height <= 0) {
        return box;
    }
    const scale = Math.min(boxWidth / natural.width, boxHeight / natural.height);
    const width = natural.width * scale;
    const height = natural.height * scale;
    const left = box.left + (boxWidth - width) * alignX;
    const top = box.top + (boxHeight - height) * alignY;
    return { left, top, right: left + width, bottom: top + height };
};

/** One value of CSS object-position as a fraction, for keywords and percentages; anything else is the middle. */
export const parseObjectPosition = (value: string | undefined): number => {
    const token = (value ?? '').trim();
    if (token === 'left' || token === 'top') {
        return 0;
    }
    if (token === 'right' || token === 'bottom') {
        return 1;
    }
    const percent = /^(-?\d+(?:\.\d+)?)%$/.exec(token);
    return percent ? coerceIn(Number(percent[1]) / 100, 0, 1) : 0.5;
};

/** All that [screen] shows, from the top left of the page shown at [rect] and in widths of it, as Android keeps it. */
export const toPageArea = (screen: Rect, rect: Rect): Rect => {
    const width = rectWidth(rect) || 1;
    return {
        left: (screen.left - rect.left) / width,
        top: (screen.top - rect.top) / width,
        right: (screen.right - rect.left) / width,
        bottom: (screen.bottom - rect.top) / width,
    };
};

/** The part of an image shown at [rect] that [screen] shows, in pixels of the image; null when none of it shows. */
export const getVisibleSource = (screen: Rect, rect: Rect, natural: Size): Rect | null => {
    const visible = intersectRects(screen, rect);
    if (isEmptyRect(visible)) {
        return null;
    }
    const scaleX = natural.width / (rectWidth(rect) || 1);
    const scaleY = natural.height / (rectHeight(rect) || 1);
    const source = toPixelRegion(
        {
            left: (visible.left - rect.left) * scaleX,
            top: (visible.top - rect.top) * scaleY,
            right: (visible.right - rect.left) * scaleX,
            bottom: (visible.bottom - rect.top) * scaleY,
        },
        natural.width,
        natural.height,
    );
    return isEmptyRect(source) ? null : source;
};

// ---------------------------------------------------------------------------------------------------------------------
// The size of what is saved

/** What every current browser can still draw: at most 16384 pixels a side and 16.7 million in all (Safari). */
export const MAX_CANVAS_SIDE = 16_384;
export const MAX_CANVAS_AREA = 16_777_216;

/** A size that fits a canvas, smaller by the same factor in both directions when it has to be. */
export const fitCanvasSize = (
    width: number,
    height: number,
    maxSide: number = MAX_CANVAS_SIDE,
    maxArea: number = MAX_CANVAS_AREA,
): Size & { scale: number } => {
    const scale = Math.min(1, maxSide / width, maxSide / height, Math.sqrt(maxArea / (width * height)));
    return {
        width: Math.max(1, Math.floor(width * scale)),
        height: Math.max(1, Math.floor(height * scale)),
        scale,
    };
};

/** As Android saves what it captures. */
export const JPEG_QUALITY = 0.95;

// ---------------------------------------------------------------------------------------------------------------------
// Plain sides

/** Pixels as a canvas gives them: 4 bytes (red, green, blue, alpha) each, row by row. */
export type PixelsLike = { width: number; height: number; data: ArrayLike<number> };

/** One in so many pixels of a border can be different, such as those that compressing the image left. */
const MAX_SPECKS = 200;
const SIMILAR_CHANNEL = 24;

const isSimilar = (data: ArrayLike<number>, a: number, b: number): boolean =>
    Math.abs(data[a] - data[b]) <= SIMILAR_CHANNEL &&
    Math.abs(data[a + 1] - data[b + 1]) <= SIMILAR_CHANNEL &&
    Math.abs(data[a + 2] - data[b + 2]) <= SIMILAR_CHANNEL;

/**
 * How many of the lines from [start] to [end] (both included, in steps of [step]) are as plain as the first one, and of
 * the same color. A line is [length] pixels long, and [offsetOf] gives where a pixel of a line is in the data.
 */
export const countPlain = (
    pixels: PixelsLike,
    start: number,
    end: number,
    step: 1 | -1,
    length: number,
    offsetOf: (line: number, position: number) => number,
): number => {
    const color = offsetOf(start, 0);
    const allowed = Math.floor(length / MAX_SPECKS);
    let count = 0;
    for (let line = start; step > 0 ? line <= end : line >= end; line += step) {
        let different = 0;
        for (let position = 0; position < length && different <= allowed; position += 1) {
            if (!isSimilar(pixels.data, offsetOf(line, position), color)) {
                different += 1;
            }
        }
        if (different > allowed) {
            break;
        }
        count += 1;
    }
    return count;
};

/**
 * The columns of an image between its plain sides, looking only at rows [rowStart] to [rowEnd] (excluded), or null when
 * all of them are plain. [right] is excluded.
 */
export const findColumns = (
    pixels: PixelsLike,
    rowStart: number = 0,
    rowEnd: number = pixels.height,
): { left: number; right: number } | null => {
    const { width } = pixels;
    const rows = rowEnd - rowStart;
    if (width <= 0 || rows <= 0) {
        return null;
    }
    const offsetOf = (x: number, y: number) => ((rowStart + y) * width + x) * 4;
    const left = countPlain(pixels, 0, width - 1, 1, rows, offsetOf);
    if (left === width) {
        return null;
    }
    const right = width - countPlain(pixels, width - 1, left, -1, rows, offsetOf);
    return { left, right };
};

/** The part of an image without the plain borders around it, or null when it is plain all over. */
export const findContent = (pixels: PixelsLike): Rect | null => {
    const { width, height } = pixels;
    if (width <= 0 || height <= 0) {
        return null;
    }
    const offsetOf = (y: number, x: number) => (y * width + x) * 4;
    const top = countPlain(pixels, 0, height - 1, 1, width, offsetOf);
    if (top === height) {
        return null;
    }
    const bottom = height - countPlain(pixels, height - 1, top, -1, width, offsetOf);
    const columns = findColumns(pixels, top, bottom);
    if (!columns) {
        return null;
    }
    return { left: columns.left, top, right: columns.right, bottom };
};

/** The columns to keep of a capture without its plain sides; null to keep it all (no sides, or plain all over). */
export const withoutSides = (pixels: PixelsLike): { left: number; right: number } | null => {
    const columns = findColumns(pixels);
    if (!columns || (columns.left === 0 && columns.right === pixels.width)) {
        return null;
    }
    return columns;
};

// ---------------------------------------------------------------------------------------------------------------------
// Picking a part of the strip (PageCropState)

/** How much of the view what is picked takes up at first. */
export const INITIAL_SIZE = 0.8;
export const MAX_ZOOM = 8;
/** Zoomed out, the strip shows at most this many of its widths at once, or it gets too narrow to see anything. */
export const MAX_VISIBLE_RATIO = 5;
/** In CSS pixels, like Android's 48 dp and 28 dp. */
export const MIN_AREA_SIZE = 48;
export const GRAB_REACH = 28;

/**
 * Where the strip is in the view: the point of it in the middle of the view, its scale, and the [area] of the view to
 * keep, in pixels of the view.
 */
export type CropView = {
    view: Size;
    image: Size;
    center: Point;
    scale: number;
    area: Rect;
};

/** Which edges of the area a pointer holds. It moves as a whole when it holds all of them. */
export type CropGrab = { left: boolean; top: boolean; right: boolean; bottom: boolean };

export const WHOLE_GRAB: CropGrab = { left: true, top: true, right: true, bottom: true };
export const isWholeGrab = (grab: CropGrab): boolean => grab.left && grab.top && grab.right && grab.bottom;

/** Shows all of the strip at once, unless that would make it too narrow to see anything. */
export const getMinScale = ({ view, image }: Pick<CropView, 'view' | 'image'>): number => {
    const height = Math.min(image.height, image.width * MAX_VISIBLE_RATIO);
    return Math.min(view.width / image.width, view.height / height);
};

export const getMaxScale = (state: Pick<CropView, 'view' | 'image'>): number =>
    Math.max(MAX_ZOOM, getMinScale(state) * MAX_ZOOM);

export const toPage = ({ view, center, scale }: Pick<CropView, 'view' | 'center' | 'scale'>, point: Point): Point => ({
    x: center.x + (point.x - view.width / 2) / scale,
    y: center.y + (point.y - view.height / 2) / scale,
});

export const toView = ({ view, center, scale }: Pick<CropView, 'view' | 'center' | 'scale'>, point: Point): Point => ({
    x: (point.x - center.x) * scale + view.width / 2,
    y: (point.y - center.y) * scale + view.height / 2,
});

const rectToView = (state: Pick<CropView, 'view' | 'center' | 'scale'>, rect: Rect): Rect => {
    const topLeft = toView(state, { x: rect.left, y: rect.top });
    const bottomRight = toView(state, { x: rect.right, y: rect.bottom });
    return { left: topLeft.x, top: topLeft.y, right: bottomRight.x, bottom: bottomRight.y };
};

/** The part of the strip in the area, in pixels of the strip. */
export const getPageArea = (state: CropView): Rect => {
    const topLeft = toPage(state, { x: state.area.left, y: state.area.top });
    const bottomRight = toPage(state, { x: state.area.right, y: state.area.bottom });
    return { left: topLeft.x, top: topLeft.y, right: bottomRight.x, bottom: bottomRight.y };
};

/** The part of the strip in the area, in whole pixels inside the strip: what is saved. */
export const getRegion = (state: CropView): Rect =>
    toPixelRegion(getPageArea(state), state.image.width, state.image.height);

/** The part of the strip the view shows, in pixels of the strip. */
export const getVisiblePageArea = (state: CropView): Rect => {
    const topLeft = toPage(state, { x: 0, y: 0 });
    const bottomRight = toPage(state, { x: state.view.width, y: state.view.height });
    return { left: topLeft.x, top: topLeft.y, right: bottomRight.x, bottom: bottomRight.y };
};

const getFittingScale = (state: Pick<CropView, 'view' | 'image'>, pageArea: Rect): number =>
    Math.min(
        (state.view.width * INITIAL_SIZE) / (rectWidth(pageArea) || 1),
        (state.view.height * INITIAL_SIZE) / (rectHeight(pageArea) || 1),
        getMaxScale(state),
    );

/** Shows [pageArea] of the strip in the middle of the view, picked. */
export const showPageArea = (view: Size, image: Size, pageArea: Rect): CropView => {
    const inside = intersectRects(pageArea, { left: 0, top: 0, right: image.width, bottom: image.height });
    const shown = isEmptyRect(inside) ? pageArea : inside;
    const scale = getFittingScale({ view, image }, shown);
    const center = rectCenter(shown);
    return { view, image, center, scale, area: rectToView({ view, center, scale }, shown) };
};

/**
 * The first view: [startArea] of the strip when it is known, or otherwise [startSize] of what a screen shows, centred
 * [startCenter] down the strip.
 *
 * @param screenRatio the height of the screen by its width; the crop view itself has less room
 */
export const startCropView = (
    view: Size,
    image: Size,
    {
        startCenter,
        startSize,
        screenRatio,
        startArea,
    }: { startCenter: number; startSize: number; screenRatio: number; startArea?: Rect | null },
): CropView => {
    const known = startArea
        ? intersectRects(startArea, { left: 0, top: 0, right: image.width, bottom: image.height })
        : null;
    if (known && !isEmptyRect(known)) {
        return showPageArea(view, image, known);
    }
    const screenHeight = image.width * screenRatio;
    const height = Math.min(image.height, screenHeight) * startSize;
    const top = coerceIn(startCenter - height / 2, 0, Math.max(0, image.height - height));
    const width = image.width * startSize;
    const left = (image.width - width) / 2;
    return showPageArea(view, image, { left, top, right: left + width, bottom: top + height });
};

/** The view got another size; the part that was picked stays picked. */
export const resizeCropView = (state: CropView, view: Size): CropView =>
    showPageArea(view, state.image, getPageArea(state));

/** Null outside of the area (widened by [reach]), where a pointer moves the strip instead. */
export const grabAt = (area: Rect, point: Point, reach: number = GRAB_REACH): CropGrab | null => {
    if (!containsPoint(inflateRect(area, reach), point)) {
        return null;
    }
    const edges = {
        left: point.x < area.left + reach,
        top: point.y < area.top + reach,
        right: point.x > area.right - reach,
        bottom: point.y > area.bottom - reach,
    };
    // a small area is all edges: the nearer one of two opposite edges wins, so it can still be made larger
    if (edges.left && edges.right) {
        const isLeft = point.x - area.left < area.right - point.x;
        edges.left = isLeft;
        edges.right = !isLeft;
    }
    if (edges.top && edges.bottom) {
        const isTop = point.y - area.top < area.bottom - point.y;
        edges.top = isTop;
        edges.bottom = !isTop;
    }
    const isInside = !edges.left && !edges.top && !edges.right && !edges.bottom;
    return isInside ? WHOLE_GRAB : edges;
};

/** Moves the edges of the area that [grab] holds by [pan], keeping it at least [minSize] and inside the view. */
export const dragArea = (state: CropView, grab: CropGrab, pan: Point, minSize: number = MIN_AREA_SIZE): CropView => {
    const { area, view } = state;
    if (isWholeGrab(grab)) {
        return {
            ...state,
            area: translateRect(
                area,
                coerceIn(pan.x, Math.min(-area.left, 0), Math.max(view.width - area.right, 0)),
                coerceIn(pan.y, Math.min(-area.top, 0), Math.max(view.height - area.bottom, 0)),
            ),
        };
    }
    const minWidth = Math.min(minSize, view.width);
    const minHeight = Math.min(minSize, view.height);
    return {
        ...state,
        area: {
            left: grab.left ? coerceIn(area.left + pan.x, 0, Math.max(0, area.right - minWidth)) : area.left,
            top: grab.top ? coerceIn(area.top + pan.y, 0, Math.max(0, area.bottom - minHeight)) : area.top,
            right: grab.right
                ? coerceIn(area.right + pan.x, Math.min(view.width, area.left + minWidth), view.width)
                : area.right,
            bottom: grab.bottom
                ? coerceIn(area.bottom + pan.y, Math.min(view.height, area.top + minHeight), view.height)
                : area.bottom,
        },
    };
};

/**
 * Zooms by [zoom] around [centroid] of the view and moves the strip by [pan]; the area stays where it is on the view.
 */
export const transformPage = (state: CropView, centroid: Point, pan: Point, zoom: number): CropView => {
    const fixed = toPage(state, centroid);
    const scale = coerceIn(state.scale * zoom, getMinScale(state), getMaxScale(state));
    const center = {
        x: coerceIn(fixed.x - (centroid.x + pan.x - state.view.width / 2) / scale, 0, state.image.width),
        y: coerceIn(fixed.y - (centroid.y + pan.y - state.view.height / 2) / scale, 0, state.image.height),
    };
    return { ...state, scale, center };
};

/** Zoom for a turn of the mouse wheel, by its [deltaY] in pixels. */
export const getWheelZoom = (deltaY: number): number => Math.exp(-coerceIn(deltaY, -200, 200) * 0.002);

/** What to move to after a change: the picked part inside the strip, in the middle again; null when nothing is. */
export const getFitTarget = (state: CropView): Rect | null => {
    const inside = intersectRects(getPageArea(state), {
        left: 0,
        top: 0,
        right: state.image.width,
        bottom: state.image.height,
    });
    return isEmptyRect(inside) ? null : inside;
};

/** A step of moving from [from] to [pageArea] of the strip, [fraction] of the way, as Android animates it. */
export const animateStep = (from: CropView, pageArea: Rect, fraction: number): CropView => {
    const target = showPageArea(from.view, from.image, pageArea);
    const oldArea = getPageArea(from);
    const scale = lerp(from.scale, target.scale, fraction);
    const center = {
        x: lerp(from.center.x, target.center.x, fraction),
        y: lerp(from.center.y, target.center.y, fraction),
    };
    const next = { ...from, scale, center };
    return { ...next, area: rectToView(next, lerpRect(oldArea, pageArea, fraction)) };
};

/**
 * Moves the area with the keyboard by [dx] and [dy] view pixels. Where it meets the end of the view, the strip moves
 * under it instead, so the keyboard reaches all of the strip.
 */
export const nudgeArea = (state: CropView, dx: number, dy: number): CropView => {
    const moved = dragArea(state, WHOLE_GRAB, { x: dx, y: dy });
    const restX = dx - (moved.area.left - state.area.left);
    const restY = dy - (moved.area.top - state.area.top);
    if (Math.abs(restX) < 0.5 && Math.abs(restY) < 0.5) {
        return moved;
    }
    // moving the strip the other way moves the area over it
    return transformPage(moved, rectCenter(moved.area), { x: -restX, y: -restY }, 1);
};

/** Makes the area larger or smaller with the keyboard, by its right and bottom edges. */
export const resizeArea = (state: CropView, dx: number, dy: number, minSize: number = MIN_AREA_SIZE): CropView =>
    dragArea(state, { left: false, top: false, right: dx !== 0, bottom: dy !== 0 }, { x: dx, y: dy }, minSize);

// ---------------------------------------------------------------------------------------------------------------------
// Opening the page a saved image came from (WebtoonViewer.setChapters and onImageLoaded)

/** What a saved image puts in the reader's route state to open at its page. */
export type PageTargetState = { duskreaderPage?: unknown; duskreaderPageOffset?: unknown };

/** The page (from 0) and how far down it (0 to 1, or null) that the reader was asked to open at, if any. */
export const readPageTarget = (state: unknown): { page: number; offset: number | null } | null => {
    if (!state || typeof state !== 'object') {
        return null;
    }
    const { duskreaderPage, duskreaderPageOffset } = state as PageTargetState;
    if (typeof duskreaderPage !== 'number' || !Number.isInteger(duskreaderPage) || duskreaderPage < 0) {
        return null;
    }
    const offset =
        typeof duskreaderPageOffset === 'number' && Number.isFinite(duskreaderPageOffset)
            ? coerceIn(duskreaderPageOffset, 0, 1)
            : null;
    return { page: duskreaderPage, offset };
};

/**
 * How far to scroll down so that the point [offset] down [page] is in the middle of [viewport], as Android does once
 * the page is loaded; but never so far up that the top of the page comes below the top of the screen.
 */
export const getScrollToOffset = (page: Rect, offset: number, viewport: Rect): number => {
    const middle = (viewport.top + viewport.bottom) / 2;
    return Math.max(page.top + rectHeight(page) * offset - middle, page.top - viewport.top);
};
