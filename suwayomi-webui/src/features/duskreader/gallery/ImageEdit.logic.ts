/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.feature.saved.image.ImageEditing: EditHistory, toArea, toImageEdit, findContent, findColumns, countPlain;
// mihon.feature.pagecrop.PageCropState: grabAt, drag, mirror; mihon.domain.saved.model.ImageEdit).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

// Pure logic of the image editor. No imports on purpose, so the tests in tests/webui can run it with Node's built-in
// test runner.

/**
 * How the user changed an image, which stays as it is in its file. The part to keep is relative to the size of the
 * image, and is cut out before the image is flipped.
 */
export type ImageEdit = {
    left: number;
    top: number;
    right: number;
    bottom: number;
    isFlipped: boolean;
};

export const NO_EDIT: ImageEdit = { left: 0, top: 0, right: 1, bottom: 1, isFlipped: false };

export const isSameEdit = (a: ImageEdit, b: ImageEdit): boolean =>
    a.left === b.left && a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.isFlipped === b.isFlipped;

export const isCropped = (edit: ImageEdit): boolean =>
    edit.left > 0 || edit.top > 0 || edit.right < 1 || edit.bottom < 1;

type ServerImageEdit = { cropLeft: number; cropTop: number; cropRight: number; cropBottom: number; isFlipped: boolean };

export const fromServerImage = (image: ServerImageEdit): ImageEdit => ({
    left: image.cropLeft,
    top: image.cropTop,
    right: image.cropRight,
    bottom: image.cropBottom,
    isFlipped: image.isFlipped,
});

export const toServerEdit = (edit: ImageEdit): ServerImageEdit => ({
    cropLeft: edit.left,
    cropTop: edit.top,
    cropRight: edit.right,
    cropBottom: edit.bottom,
    isFlipped: edit.isFlipped,
});

// --- Undo and redo --------------------------------------------------------------------------------------------------

/** Everything the user did to an image, of which the step at [index] is shown. */
export type EditHistory = { readonly steps: readonly ImageEdit[]; readonly index: number };

export const createHistory = (edit: ImageEdit): EditHistory => ({ steps: [edit], index: 0 });

export const currentEdit = (history: EditHistory): ImageEdit => history.steps[history.index];

export const canUndo = (history: EditHistory): boolean => history.index > 0;

export const canRedo = (history: EditHistory): boolean => history.index < history.steps.length - 1;

/** What was undone before can't be redone any more. */
export const addEdit = (history: EditHistory, edit: ImageEdit): EditHistory => {
    if (isSameEdit(edit, currentEdit(history))) {
        return history;
    }
    const steps = [...history.steps.slice(0, history.index + 1), edit];
    return { steps, index: steps.length - 1 };
};

export const undo = (history: EditHistory): EditHistory =>
    canUndo(history) ? { ...history, index: history.index - 1 } : history;

export const redo = (history: EditHistory): EditHistory =>
    canRedo(history) ? { ...history, index: history.index + 1 } : history;

// --- Areas ----------------------------------------------------------------------------------------------------------

/** A part of the image, in its pixels, as it is seen: mirrored when the image is flipped. */
export type Area = { left: number; top: number; right: number; bottom: number };

export type Size = { width: number; height: number };

/** The part to keep of an image of [size], as it is seen when the image is flipped too. */
export const toArea = (edit: ImageEdit, size: Size): Area => ({
    left: (edit.isFlipped ? 1 - edit.right : edit.left) * size.width,
    top: edit.top * size.height,
    right: (edit.isFlipped ? 1 - edit.left : edit.right) * size.width,
    bottom: edit.bottom * size.height,
});

/** A place along the image relative to its length; within a pixel of either end it is at that end. */
const toRelative = (value: number, length: number): number => {
    if (value < 1) {
        return 0;
    }
    if (value > length - 1) {
        return 1;
    }
    return value / length;
};

/** The opposite of [toArea]. An edge within a pixel of that of the image is put there. */
export const toImageEdit = (area: Area, size: Size, isFlipped: boolean): ImageEdit => {
    const start = toRelative(area.left, size.width);
    const end = toRelative(area.right, size.width);
    return {
        left: isFlipped ? 1 - end : start,
        top: toRelative(area.top, size.height),
        right: isFlipped ? 1 - start : end,
        bottom: toRelative(area.bottom, size.height),
        isFlipped,
    };
};

/** Flips an edit: the same part of the image stays, and shows mirrored. */
export const flipEdit = (edit: ImageEdit): ImageEdit => ({ ...edit, isFlipped: !edit.isFlipped });

// --- Moving the crop ------------------------------------------------------------------------------------------------

/** Which edges of the area the pointer holds. It moves as a whole when it holds all of them. */
export type CropGrab = { left: boolean; top: boolean; right: boolean; bottom: boolean };

export const WHOLE_GRAB: CropGrab = { left: true, top: true, right: true, bottom: true };

export const isWholeGrab = (grab: CropGrab): boolean => grab.left && grab.top && grab.right && grab.bottom;

/**
 * What the pointer at [x], [y] takes hold of: edges within [reach] of it, or the whole area inside of it. Null away
 * from the area.
 */
export const grabAt = (area: Area, x: number, y: number, reach: number): CropGrab | null => {
    if (x < area.left - reach || x > area.right + reach || y < area.top - reach || y > area.bottom + reach) {
        return null;
    }
    const edges = {
        left: x < area.left + reach,
        top: y < area.top + reach,
        right: x > area.right - reach,
        bottom: y > area.bottom - reach,
    };
    // in a very small area both edges are in reach; the nearer one is held
    if (edges.left && edges.right) {
        const isLeft = Math.abs(x - area.left) <= Math.abs(x - area.right);
        edges.left = isLeft;
        edges.right = !isLeft;
    }
    if (edges.top && edges.bottom) {
        const isTop = Math.abs(y - area.top) <= Math.abs(y - area.bottom);
        edges.top = isTop;
        edges.bottom = !isTop;
    }
    const isInside = !edges.left && !edges.top && !edges.right && !edges.bottom;
    return isInside ? WHOLE_GRAB : edges;
};

/** The mouse cursor over a grab. */
export const getGrabCursor = (grab: CropGrab | null): string => {
    if (!grab) {
        return 'default';
    }
    if (isWholeGrab(grab)) {
        return 'move';
    }
    const horizontal = grab.left || grab.right;
    const vertical = grab.top || grab.bottom;
    if (horizontal && vertical) {
        return (grab.left && grab.top) || (grab.right && grab.bottom) ? 'nwse-resize' : 'nesw-resize';
    }
    return horizontal ? 'ew-resize' : 'ns-resize';
};

const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), Math.max(min, max));

/**
 * Moves the held edges by [dx], [dy], or the whole area, inside an image of [size]. The area stays at least [minSize]
 * wide and high.
 */
export const dragCrop = (area: Area, grab: CropGrab, dx: number, dy: number, size: Size, minSize: Size): Area => {
    if (isWholeGrab(grab)) {
        const moveX = clamp(dx, -area.left, size.width - area.right);
        const moveY = clamp(dy, -area.top, size.height - area.bottom);
        return {
            left: area.left + moveX,
            top: area.top + moveY,
            right: area.right + moveX,
            bottom: area.bottom + moveY,
        };
    }
    return {
        left: grab.left ? clamp(area.left + dx, 0, area.right - minSize.width) : area.left,
        top: grab.top ? clamp(area.top + dy, 0, area.bottom - minSize.height) : area.top,
        right: grab.right ? clamp(area.right + dx, area.left + minSize.width, size.width) : area.right,
        bottom: grab.bottom ? clamp(area.bottom + dy, area.top + minSize.height, size.height) : area.bottom,
    };
};

/** How far one press of an arrow key moves or resizes the crop: this part of the image's width or height. */
export const KEY_STEP = 0.01;

/** The smallest crop, as a part of the image's width and height. */
export const MIN_CROP = 0.02;

export const getMinCropSize = (size: Size): Size => ({
    width: Math.max(size.width * MIN_CROP, 1),
    height: Math.max(size.height * MIN_CROP, 1),
});

/**
 * What an arrow key does to the crop: it moves the area, or with Shift it moves the right or bottom edge, so that
 * Shift with Right or Down makes it larger and Shift with Left or Up smaller. Null for other keys.
 */
export const moveCropByKey = (area: Area, key: string, isResizing: boolean, size: Size): Area | null => {
    const stepX = size.width * KEY_STEP;
    const stepY = size.height * KEY_STEP;
    const moves: Record<string, [number, number]> = {
        ArrowLeft: [-stepX, 0],
        ArrowRight: [stepX, 0],
        ArrowUp: [0, -stepY],
        ArrowDown: [0, stepY],
    };
    const move = moves[key];
    if (!move) {
        return null;
    }
    const grab = isResizing ? { left: false, top: false, right: move[0] !== 0, bottom: move[1] !== 0 } : WHOLE_GRAB;
    return dragCrop(area, grab, move[0], move[1], size, getMinCropSize(size));
};

/** The area in percent of the image, for showing it over the image and for screen readers. */
export const toPercent = (area: Area, size: Size): Area => ({
    left: (area.left / size.width) * 100,
    top: (area.top / size.height) * 100,
    right: (area.right / size.width) * 100,
    bottom: (area.bottom / size.height) * 100,
});

// --- Trimming borders -----------------------------------------------------------------------------------------------

/** One in so many pixels of a border can be different, such as those that compressing the image left. */
const MAX_SPECKS = 200;

/** How far each of red, green and blue may be from the border's colour. */
const COLOR_TOLERANCE = 24;

/** Trimming looks at a copy of at most this many pixels. */
export const MAX_TRIM_PIXELS = 1_500_000;

/** Pixels as a canvas gives them: red, green, blue and alpha for each, row after row. */
export type Pixels = { data: ArrayLike<number>; width: number; height: number };

const isSimilar = (data: ArrayLike<number>, a: number, b: number): boolean =>
    Math.abs(data[a] - data[b]) <= COLOR_TOLERANCE &&
    Math.abs(data[a + 1] - data[b + 1]) <= COLOR_TOLERANCE &&
    Math.abs(data[a + 2] - data[b + 2]) <= COLOR_TOLERANCE;

/**
 * How many of [lines] are as plain as the first one, and of the same colour.
 *
 * @param getOffset where in the data the pixel at a place of a line starts
 */
const countPlain = (
    data: ArrayLike<number>,
    lines: readonly number[],
    length: number,
    getOffset: (line: number, position: number) => number,
): number => {
    if (!lines.length) {
        return 0;
    }
    const color = getOffset(lines[0], 0);
    const allowed = Math.floor(length / MAX_SPECKS);
    let count = 0;
    for (const line of lines) {
        let different = 0;
        for (let position = 0; position < length && different <= allowed; position += 1) {
            if (!isSimilar(data, getOffset(line, position), color)) {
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

const range = (from: number, to: number): number[] =>
    from <= to
        ? Array.from({ length: to - from + 1 }, (_, i) => from + i)
        : Array.from({ length: from - to + 1 }, (_, i) => from - i);

/** The part of an image without the plain borders around it, in its pixels, or null when it is plain all over. */
export const findContent = ({ data, width, height }: Pixels): Area | null => {
    if (width < 1 || height < 1) {
        return null;
    }
    const rowOffset = (y: number, x: number) => (y * width + x) * 4;
    const top = countPlain(data, range(0, height - 1), width, rowOffset);
    if (top === height) {
        return null;
    }
    const bottom = height - countPlain(data, range(height - 1, top), width, rowOffset);
    const rows = bottom - top;
    const columnOffset = (x: number, y: number) => ((top + y) * width + x) * 4;
    const left = countPlain(data, range(0, width - 1), rows, columnOffset);
    if (left === width) {
        return null;
    }
    const right = width - countPlain(data, range(width - 1, left), rows, columnOffset);
    // two plain parts side by side leave nothing between them (the Android app would crop to nothing)
    if (right <= left || bottom <= top) {
        return null;
    }
    return { left, top, right, bottom };
};

/**
 * The part of an image of [size] that a trim looks at, for [edit]: what it keeps, unflipped, in whole pixels, and how
 * much smaller the copy that is looked at is made.
 */
export const getTrimRegion = (edit: ImageEdit, size: Size) => {
    const area = toArea({ ...edit, isFlipped: false }, size);
    const left = clamp(Math.round(area.left), 0, size.width - 1);
    const top = clamp(Math.round(area.top), 0, size.height - 1);
    const width = clamp(Math.round(area.right - area.left), 1, size.width - left);
    const height = clamp(Math.round(area.bottom - area.top), 1, size.height - top);
    const shrink = Math.max(Math.sqrt((width * height) / MAX_TRIM_PIXELS), 1);
    return {
        left,
        top,
        width,
        height,
        shrink,
        smallWidth: Math.max(Math.round(width / shrink), 1),
        smallHeight: Math.max(Math.round(height / shrink), 1),
    };
};

/**
 * Takes the plain borders off what [edit] keeps, given the pixels of the copy that [getTrimRegion] describes. Null
 * when it is plain all over; the same edit when there are no borders.
 */
export const trimEdit = (
    edit: ImageEdit,
    size: Size,
    region: ReturnType<typeof getTrimRegion>,
    pixels: Pixels,
): ImageEdit | null => {
    const content = findContent(pixels);
    if (!content) {
        return null;
    }
    const scaleX = region.width / pixels.width;
    const scaleY = region.height / pixels.height;
    const trimmed = toImageEdit(
        {
            left: region.left + content.left * scaleX,
            top: region.top + content.top * scaleY,
            right: region.left + content.right * scaleX,
            bottom: region.top + content.bottom * scaleY,
        },
        size,
        false,
    );
    // nothing to trim keeps the edit exactly as it was, rounding included
    const isUntouched =
        content.left === 0 && content.top === 0 && content.right === pixels.width && content.bottom === pixels.height;
    return isUntouched ? edit : { ...trimmed, isFlipped: edit.isFlipped };
};
