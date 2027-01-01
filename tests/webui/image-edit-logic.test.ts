/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Tests for the logic of the image editor, with made-up pixels.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
    addEdit,
    canRedo,
    canUndo,
    createHistory,
    currentEdit,
    dragCrop,
    findContent,
    flipEdit,
    fromServerImage,
    getGrabCursor,
    getTrimRegion,
    grabAt,
    isCropped,
    moveCropByKey,
    NO_EDIT,
    redo,
    toArea,
    toImageEdit,
    toServerEdit,
    trimEdit,
    undo,
    WHOLE_GRAB,
} from '../../suwayomi-webui/src/features/duskreader/gallery/ImageEdit.logic.ts';

const size = { width: 200, height: 100 };
const edit = (left: number, top: number, right: number, bottom: number, isFlipped = false) => ({
    left,
    top,
    right,
    bottom,
    isFlipped,
});

describe('edit history', () => {
    test('undo and redo', () => {
        let history = createHistory(NO_EDIT);
        assert.equal(canUndo(history), false);
        history = addEdit(history, edit(0.1, 0, 1, 1));
        history = addEdit(history, flipEdit(currentEdit(history)));
        assert.deepEqual(currentEdit(history), edit(0.1, 0, 1, 1, true));
        history = undo(history);
        assert.deepEqual(currentEdit(history), edit(0.1, 0, 1, 1));
        assert.equal(canRedo(history), true);
        history = redo(history);
        assert.deepEqual(currentEdit(history), edit(0.1, 0, 1, 1, true));
        assert.equal(redo(history), history);
    });

    test('a new edit after undoing drops what was undone', () => {
        let history = addEdit(addEdit(createHistory(NO_EDIT), edit(0.1, 0, 1, 1)), edit(0.2, 0, 1, 1));
        history = undo(undo(history));
        history = addEdit(history, edit(0, 0.5, 1, 1));
        assert.equal(history.steps.length, 2);
        assert.equal(canRedo(history), false);
    });

    test('the same edit again is no step', () => {
        const history = createHistory(edit(0.1, 0, 1, 1));
        assert.equal(addEdit(history, edit(0.1, 0, 1, 1)), history);
    });

    test('server fields', () => {
        const image = { cropLeft: 0.1, cropTop: 0.2, cropRight: 0.9, cropBottom: 0.8, isFlipped: true };
        assert.deepEqual(toServerEdit(fromServerImage(image)), image);
        assert.equal(isCropped(NO_EDIT), false);
        assert.equal(isCropped(edit(0, 0, 1, 0.9)), true);
    });
});

describe('areas', () => {
    test('a flipped edit is mirrored as it is seen', () => {
        assert.deepEqual(toArea(edit(0.1, 0.2, 0.5, 1), size), { left: 20, top: 20, right: 100, bottom: 100 });
        assert.deepEqual(toArea(edit(0.1, 0.2, 0.5, 1, true), size), { left: 100, top: 20, right: 180, bottom: 100 });
    });

    test('back to an edit, with edges within a pixel put at those of the image', () => {
        assert.deepEqual(toImageEdit({ left: 20, top: 20, right: 100, bottom: 100 }, size, false), edit(0.1, 0.2, 0.5, 1));
        assert.deepEqual(
            toImageEdit({ left: 100, top: 20, right: 180, bottom: 100 }, size, true),
            edit(0.09999999999999998, 0.2, 0.5, 1, true),
        );
        assert.deepEqual(toImageEdit({ left: 0.6, top: 0.2, right: 199.5, bottom: 99.2 }, size, false), NO_EDIT);
    });
});

describe('moving the crop', () => {
    const area = { left: 50, top: 20, right: 150, bottom: 80 };
    const min = { width: 4, height: 2 };

    test('what the pointer takes hold of', () => {
        assert.deepEqual(grabAt(area, 100, 50, 6), WHOLE_GRAB);
        assert.deepEqual(grabAt(area, 48, 50, 6), { left: true, top: false, right: false, bottom: false });
        assert.deepEqual(grabAt(area, 152, 83, 6), { left: false, top: false, right: true, bottom: true });
        assert.equal(grabAt(area, 10, 50, 6), null);
        // in a tiny area the nearer edge is held
        assert.deepEqual(grabAt({ left: 50, top: 20, right: 54, bottom: 80 }, 53, 50, 6), {
            left: false,
            top: false,
            right: true,
            bottom: false,
        });
    });

    test('cursors', () => {
        assert.equal(getGrabCursor(null), 'default');
        assert.equal(getGrabCursor(WHOLE_GRAB), 'move');
        assert.equal(getGrabCursor({ left: true, top: true, right: false, bottom: false }), 'nwse-resize');
        assert.equal(getGrabCursor({ left: false, top: true, right: true, bottom: false }), 'nesw-resize');
        assert.equal(getGrabCursor({ left: false, top: false, right: false, bottom: true }), 'ns-resize');
    });

    test('the whole area moves but stays in the image', () => {
        assert.deepEqual(dragCrop(area, WHOLE_GRAB, 10, -5, size, min), { left: 60, top: 15, right: 160, bottom: 75 });
        assert.deepEqual(dragCrop(area, WHOLE_GRAB, 500, 500, size, min), { left: 100, top: 40, right: 200, bottom: 100 });
    });

    test('edges stop at the image and at the smallest size', () => {
        const left = { left: true, top: false, right: false, bottom: false };
        assert.deepEqual(dragCrop(area, left, -80, 0, size, min), { ...area, left: 0 });
        assert.deepEqual(dragCrop(area, left, 200, 0, size, min), { ...area, left: 146 });
    });

    test('arrow keys move, and with Shift resize', () => {
        // a step is 1 % of the image: 2 px across, 1 px down
        assert.deepEqual(moveCropByKey(area, 'ArrowRight', false, size), { left: 52, top: 20, right: 152, bottom: 80 });
        assert.deepEqual(moveCropByKey(area, 'ArrowUp', false, size), { left: 50, top: 19, right: 150, bottom: 79 });
        assert.deepEqual(moveCropByKey(area, 'ArrowRight', true, size), { ...area, right: 152 });
        assert.deepEqual(moveCropByKey(area, 'ArrowUp', true, size), { ...area, bottom: 79 });
        assert.equal(moveCropByKey(area, 'Enter', false, size), null);
        // it doesn't leave the image
        const atEdge = { left: 0, top: 0, right: 200, bottom: 100 };
        assert.deepEqual(moveCropByKey(atEdge, 'ArrowLeft', false, size), atEdge);
        assert.deepEqual(moveCropByKey(atEdge, 'ArrowRight', true, size), atEdge);
    });
});

/** A made-up picture: [background] all over, with a block of [color] from (x0, y0) up to (x1, y1). */
const picture = (
    width: number,
    height: number,
    background: number[],
    block?: { x0: number; y0: number; x1: number; y1: number; color: number[] },
) => {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            const inside = block && x >= block.x0 && x < block.x1 && y >= block.y0 && y < block.y1;
            data.set([...(inside ? block.color : background), 255], (y * width + x) * 4);
        }
    }
    return { data, width, height };
};

/** A checkerboard of single pixels, which no row or column of is plain. */
const checkerboard = (width: number, height: number) => {
    const pixels = picture(width, height, WHITE);
    for (let y = 0; y < height; y += 1) {
        for (let x = y % 2; x < width; x += 2) {
            pixels.data.set([...INK, 255], (y * width + x) * 4);
        }
    }
    return pixels;
};

const WHITE = [250, 250, 250];
const INK = [30, 30, 60];

describe('trimming borders', () => {
    test('finds what is inside a plain border', () => {
        const pixels = picture(40, 30, WHITE, { x0: 5, y0: 3, x1: 30, y1: 28, color: INK });
        assert.deepEqual(findContent(pixels), { left: 5, top: 3, right: 30, bottom: 28 });
    });

    test('a plain picture has no content', () => {
        assert.equal(findContent(picture(10, 10, WHITE)), null);
    });

    test('a plain block is a border too, like the one around it', () => {
        // the block's own rows are plain, so they are trimmed with the white ones, as on Android
        const pixels = picture(40, 20, WHITE, { x0: 0, y0: 10, x1: 40, y1: 20, color: INK });
        assert.equal(findContent(pixels), null);
    });

    test('two plain parts side by side have no content, rather than an empty crop', () => {
        // like makePng of the browser test: a lighter band on the left quarter
        const pixels = picture(40, 30, WHITE, { x0: 10, y0: 0, x1: 40, y1: 30, color: INK });
        assert.equal(findContent(pixels), null);
    });

    test('colours close to the border count as plain, as do a few specks', () => {
        const pixels = picture(400, 20, WHITE, { x0: 100, y0: 10, x1: 300, y1: 20, color: INK });
        // a slightly different shade (within 24) and one speck in the first row
        pixels.data.set([230, 240, 250, 255], (2 * 400 + 7) * 4);
        pixels.data.set([0, 0, 0, 255], 9 * 4);
        assert.deepEqual(findContent(pixels), { left: 100, top: 10, right: 300, bottom: 20 });
    });

    test('three specks in a row of 400 are too many', () => {
        const pixels = picture(400, 20, WHITE, { x0: 100, y0: 10, x1: 300, y1: 20, color: INK });
        [3, 9, 15].forEach((x) => pixels.data.set([0, 0, 0, 255], x * 4));
        assert.equal(findContent(pixels)?.top, 0);
    });

    test('a trim keeps the flip and maps the copy back to the image', () => {
        const imageSize = { width: 40, height: 30 };
        const region = getTrimRegion(edit(0, 0, 1, 1, true), imageSize);
        assert.deepEqual(
            [region.left, region.top, region.width, region.height, region.shrink],
            [0, 0, 40, 30, 1],
        );
        const pixels = picture(40, 30, WHITE, { x0: 4, y0: 3, x1: 36, y1: 27, color: INK });
        assert.deepEqual(trimEdit(edit(0, 0, 1, 1, true), imageSize, region, pixels), edit(0.1, 0.1, 0.9, 0.9, true));
    });

    test('a trim looks only at the part that is kept', () => {
        const imageSize = { width: 40, height: 30 };
        const cropped = edit(0.5, 0, 1, 1);
        const region = getTrimRegion(cropped, imageSize);
        assert.deepEqual([region.left, region.width], [20, 20]);
        // the copy is of the right half: content in its columns 2 to 18
        const pixels = picture(20, 30, WHITE, { x0: 2, y0: 0, x1: 18, y1: 30, color: INK });
        assert.deepEqual(trimEdit(cropped, imageSize, region, pixels), edit(0.55, 0, 0.95, 1));
    });

    test('no borders gives the same edit, and a plain part null', () => {
        const imageSize = { width: 20, height: 20 };
        const region = getTrimRegion(NO_EDIT, imageSize);
        assert.equal(trimEdit(NO_EDIT, imageSize, region, checkerboard(20, 20)), NO_EDIT);
        assert.equal(trimEdit(NO_EDIT, imageSize, region, picture(20, 20, WHITE)), null);
    });

    test('a large image is looked at as a smaller copy', () => {
        const region = getTrimRegion(NO_EDIT, { width: 4000, height: 3000 });
        assert.ok(region.shrink > 2);
        assert.ok(region.smallWidth * region.smallHeight <= 1_500_000 + 4000);
    });
});
