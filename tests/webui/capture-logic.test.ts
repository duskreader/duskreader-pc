/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Tests for saving panels from the reader, with made-up data. The strip tests are those of the Android app's
// PageStripTest.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
    animateStep,
    countPlain,
    dragArea,
    findColumns,
    findContent,
    fitCanvasSize,
    getContainedRect,
    getFitTarget,
    getMaxScale,
    getMinScale,
    getNeighbours,
    getPageArea,
    getPageAtScreenY,
    getPosition,
    getRegion,
    getScrollToOffset,
    getStripHeight,
    getStripTop,
    getVisibleSource,
    getWheelZoom,
    grabAt,
    layOutStrip,
    MIN_AREA_SIZE,
    nudgeArea,
    parseObjectPosition,
    readPageTarget,
    resizeArea,
    resizeCropView,
    screenToStrip,
    screenYToStrip,
    showPageArea,
    sliceStrip,
    startCropView,
    toPageArea,
    toPixelRegion,
    toStrip,
    transformPage,
    WHOLE_GRAB,
    withoutSides,
} from '../../suwayomi-webui/src/features/duskreader/capture/Capture.logic.ts';
import type { CropView, PixelsLike, Rect } from '../../suwayomi-webui/src/features/duskreader/capture/Capture.logic.ts';

const rect = (left: number, top: number, right: number, bottom: number): Rect => ({ left, top, right, bottom });

const assertClose = (actual: number, expected: number, message?: string) =>
    assert.ok(Math.abs(actual - expected) < 1e-6, message ?? `${actual} is not ${expected}`);

const assertRectClose = (actual: Rect, expected: Rect) => {
    assertClose(actual.left, expected.left, `left ${actual.left} is not ${expected.left}`);
    assertClose(actual.top, expected.top, `top ${actual.top} is not ${expected.top}`);
    assertClose(actual.right, expected.right, `right ${actual.right} is not ${expected.right}`);
    assertClose(actual.bottom, expected.bottom, `bottom ${actual.bottom} is not ${expected.bottom}`);
};

describe('neighbours', () => {
    test('takes up to three loaded pages on each side', () => {
        assert.deepEqual(
            getNeighbours(5, 20, () => true),
            [2, 3, 4, 5, 6, 7, 8],
        );
    });

    test('stops at the first page that is not loaded', () => {
        const loaded = new Set([0, 1, 3, 4, 6, 8]);
        assert.deepEqual(
            getNeighbours(4, 10, (index) => loaded.has(index)),
            [3, 4],
        );
        assert.deepEqual(
            getNeighbours(7, 10, (index) => loaded.has(index)),
            [6, 7, 8],
        );
    });

    test('stays inside the chapter', () => {
        assert.deepEqual(
            getNeighbours(0, 2, () => true),
            [0, 1],
        );
        assert.deepEqual(
            getNeighbours(3, 2, () => true),
            [],
        );
    });
});

describe('strip', () => {
    // The second page has twice the resolution of the others
    const parts = layOutStrip(100, [
        { width: 100, height: 300 },
        { width: 200, height: 400 },
        { width: 100, height: 50 },
    ]);

    test('puts pages of different sizes below each other', () => {
        assert.deepEqual(
            parts.map((part) => [part.top, part.bottom]),
            [
                [0, 300],
                [300, 500],
                [500, 550],
            ],
        );
        assert.equal(getStripHeight(parts), 550);
    });

    test('cuts from a single page', () => {
        const slices = sliceStrip(parts, rect(10, 20, 60, 120));
        assert.equal(slices.length, 1);
        assert.equal(slices[0].index, 0);
        assert.deepEqual(slices[0].source, rect(10, 20, 60, 120));
        assert.deepEqual(slices[0].target, rect(0, 0, 50, 100));
    });

    test('cuts across the end of a page', () => {
        const slices = sliceStrip(parts, rect(0, 250, 100, 350));
        assert.deepEqual(
            slices.map((slice) => slice.index),
            [0, 1],
        );
        assert.deepEqual(
            slices.map((slice) => slice.source),
            [rect(0, 250, 100, 300), rect(0, 0, 200, 100)],
        );
        assert.deepEqual(
            slices.map((slice) => slice.target),
            [rect(0, 0, 100, 50), rect(0, 50, 100, 100)],
        );
    });

    test('finds what the screen shows in the strip', () => {
        // The second page is as wide as the others here, whatever its resolution
        assertRectClose(toStrip(parts[1], rect(-0.1, -0.5, 1.1, 1)), rect(-10, 250, 110, 400));
    });

    test('leaves out pages that only touch the selection', () => {
        assert.deepEqual(
            sliceStrip(parts, rect(0, 300, 100, 500)).map((slice) => slice.index),
            [1],
        );
    });

    test('finds the page and how far down it a line of the strip is', () => {
        assert.deepEqual(getPosition(parts, 150), { index: 0, offset: 0.5 });
        assert.deepEqual(getPosition(parts, 300), { index: 1, offset: 0 });
        assert.deepEqual(getPosition(parts, 450), { index: 1, offset: 0.75 });
        // past the end, the end of the last page
        assert.deepEqual(getPosition(parts, 900), { index: 2, offset: 1 });
        assert.equal(getStripTop(parts, 1, 0.75), 450);
    });

    test('keeps regions in whole pixels inside the strip', () => {
        assert.deepEqual(toPixelRegion(rect(-3.2, 10.4, 120, 560.6), 100, 550), rect(0, 10, 100, 550));
    });
});

describe('from the screen to the strip', () => {
    const parts = layOutStrip(800, [
        { width: 800, height: 1600 },
        { width: 400, height: 1000 },
    ]);
    // both pages shown 400 px wide, with a gap of 10 px between them
    const rects = [rect(100, -300, 500, 500), rect(100, 510, 500, 1510)];

    test('maps lines on a page by that page', () => {
        assertClose(screenYToStrip(100, rects, parts), 800);
        assertClose(screenYToStrip(760, rects, parts), 1600 + 500);
    });

    test('puts lines in a gap at the end of the page above', () => {
        assertClose(screenYToStrip(505, rects, parts), 1600);
    });

    test('goes on above the first page and below the last one', () => {
        assertClose(screenYToStrip(-400, rects, parts), -200);
        assertClose(screenYToStrip(1610, rects, parts), 1600 + 2000 + 200);
    });

    test('maps the screen sideways by the main page', () => {
        assertRectClose(screenToStrip(rect(0, 0, 600, 800), rects, parts, 0), rect(-200, 600, 1000, 1600 + 580));
    });

    test('finds the page shown at a line of the screen', () => {
        assert.equal(getPageAtScreenY(0, rects), 0);
        assert.equal(getPageAtScreenY(600, rects), 1);
        assert.equal(getPageAtScreenY(506, rects), 1);
        assert.equal(getPageAtScreenY(0, []), -1);
    });

    test('keeps what the screen shows in widths of the page, as Android does', () => {
        assertRectClose(toPageArea(rect(0, 0, 600, 800), rects[0]), rect(-0.25, 0.75, 1.25, 2.75));
    });

    test('finds the part of an image that the screen shows', () => {
        assert.deepEqual(getVisibleSource(rect(0, 0, 600, 800), rects[0], { width: 800, height: 1600 }), rect(0, 600, 800, 1600));
        assert.equal(getVisibleSource(rect(0, 0, 600, 400), rects[1], { width: 400, height: 1000 }), null);
    });
});

describe('pictures that keep their shape in their box', () => {
    test('finds the picture in a box of another shape', () => {
        // a 100 x 200 picture in a 400 x 400 box is 200 x 400, in the middle
        assert.deepEqual(getContainedRect(rect(0, 0, 400, 400), { width: 100, height: 200 }), rect(100, 0, 300, 400));
        // at the right, as the left page of two
        assert.deepEqual(getContainedRect(rect(0, 0, 400, 400), { width: 100, height: 200 }, 1), rect(200, 0, 400, 400));
        // a box of the picture's own shape is the picture
        assert.deepEqual(getContainedRect(rect(10, 20, 110, 220), { width: 50, height: 100 }), rect(10, 20, 110, 220));
    });

    test('reads CSS object-position values', () => {
        assert.equal(parseObjectPosition('left'), 0);
        assert.equal(parseObjectPosition('right'), 1);
        assert.equal(parseObjectPosition('50%'), 0.5);
        assert.equal(parseObjectPosition('100%'), 1);
        assert.equal(parseObjectPosition('12px'), 0.5);
        assert.equal(parseObjectPosition(undefined), 0.5);
    });
});

describe('canvas size', () => {
    test('keeps sizes that fit', () => {
        assert.deepEqual(fitCanvasSize(800, 1200), { width: 800, height: 1200, scale: 1 });
    });

    test('scales down what is too tall or too large, keeping its shape', () => {
        const tall = fitCanvasSize(800, 40_000);
        assert.ok(tall.height <= 16_384);
        assert.ok(Math.abs(tall.width / tall.height - 800 / 40_000) < 0.001, 'shape');
        const large = fitCanvasSize(8000, 8000);
        assert.ok(large.width * large.height <= 16_777_216);
    });
});

/** An image of [width] by [height] in one colour, with [paint] changing some pixels. */
const makePixels = (
    width: number,
    height: number,
    color: [number, number, number],
    paint: (x: number, y: number) => [number, number, number] | null = () => null,
): PixelsLike => {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            const [r, g, b] = paint(x, y) ?? color;
            const offset = (y * width + x) * 4;
            data[offset] = r;
            data[offset + 1] = g;
            data[offset + 2] = b;
            data[offset + 3] = 255;
        }
    }
    return { width, height, data };
};

describe('plain sides', () => {
    const WHITE: [number, number, number] = [255, 255, 255];
    const INK: [number, number, number] = [20, 20, 30];

    test('finds the columns between plain white sides', () => {
        const pixels = makePixels(50, 20, WHITE, (x, y) => (x >= 10 && x < 40 && y >= 5 && y < 15 ? INK : null));
        assert.deepEqual(findColumns(pixels), { left: 10, right: 40 });
        assert.deepEqual(withoutSides(pixels), { left: 10, right: 40 });
    });

    test('finds the content inside plain borders', () => {
        const pixels = makePixels(50, 20, WHITE, (x, y) => (x >= 10 && x < 40 && y >= 5 && y < 15 ? INK : null));
        assert.deepEqual(findContent(pixels), rect(10, 5, 40, 15));
    });

    test('keeps everything when there are no plain sides', () => {
        // the outer columns change colour from row to row, so they aren't plain
        const pixels = makePixels(20, 10, WHITE, (x, y) => ((x === 0 || x === 19) && y % 2 ? INK : null));
        assert.equal(withoutSides(pixels), null);
    });

    test('keeps everything when it is plain all over', () => {
        const pixels = makePixels(20, 10, WHITE);
        assert.equal(findColumns(pixels), null);
        assert.equal(findContent(pixels), null);
        assert.equal(withoutSides(pixels), null);
    });

    test('allows colours that are nearly the same, and a few specks', () => {
        // 400 rows, so one speck in each plain column is allowed, and off-white counts as white
        const pixels = makePixels(30, 400, WHITE, (x, y) => {
            if (x >= 5 && x < 25) {
                return INK;
            }
            if (y === 7) {
                return INK;
            }
            return x % 2 ? [240, 244, 250] : null;
        });
        assert.deepEqual(withoutSides(pixels), { left: 5, right: 25 });
    });

    test('counts plain lines of the colour of the first one', () => {
        const pixels = makePixels(10, 4, [0, 0, 0], (_, y) => (y >= 2 ? [200, 0, 0] : null));
        const offsetOf = (y: number, x: number) => (y * 10 + x) * 4;
        assert.equal(countPlain(pixels, 0, 3, 1, 10, offsetOf), 2);
        assert.equal(countPlain(pixels, 3, 0, -1, 10, offsetOf), 2);
    });
});

describe('picking a part of the strip', () => {
    const view = { width: 400, height: 600 };
    const image = { width: 800, height: 4000 };

    const start = (): CropView => startCropView(view, image, { startCenter: 2000, startSize: 0.8, screenRatio: 2 });

    test('starts with a part of what a screen shows, in the middle of the view', () => {
        const state = start();
        // a screen shows 800 x 1600 of the strip; 80 % of it is 640 x 1280 around the middle
        assertRectClose(getPageArea(state), rect(80, 1360, 720, 2640));
        assertClose((state.area.left + state.area.right) / 2, 200);
        assertClose((state.area.top + state.area.bottom) / 2, 300);
        // and takes up 80 % of the view
        assertClose(state.area.bottom - state.area.top, 480);
    });

    test('starts with a known part when there is one, inside the strip', () => {
        const state = startCropView(view, image, {
            startCenter: 0,
            startSize: 1,
            screenRatio: 2,
            startArea: rect(-100, 500, 900, 1500),
        });
        assertRectClose(getPageArea(state), rect(0, 500, 800, 1500));
        assert.deepEqual(getRegion(state), rect(0, 500, 800, 1500));
    });

    test('keeps the start inside the strip', () => {
        const state = startCropView(view, image, { startCenter: 0, startSize: 1, screenRatio: 2 });
        assertRectClose(getPageArea(state), rect(0, 0, 800, 1600));
    });

    test('keeps the picked part when the view changes size', () => {
        const state = resizeCropView(start(), { width: 1000, height: 700 });
        assertRectClose(getPageArea(state), rect(80, 1360, 720, 2640));
    });

    test('grabs edges, corners and the whole area', () => {
        const area = rect(100, 100, 300, 400);
        assert.deepEqual(grabAt(area, { x: 200, y: 250 }), WHOLE_GRAB);
        assert.deepEqual(grabAt(area, { x: 95, y: 250 }), { left: true, top: false, right: false, bottom: false });
        assert.deepEqual(grabAt(area, { x: 305, y: 405 }), { left: false, top: false, right: true, bottom: true });
        assert.equal(grabAt(area, { x: 20, y: 20 }), null);
    });

    test('grabs the nearer edge of a small area', () => {
        const area = rect(100, 100, 140, 140);
        assert.deepEqual(grabAt(area, { x: 135, y: 105 }), { left: false, top: true, right: true, bottom: false });
    });

    test('moves the whole area only inside the view', () => {
        const state = { ...start(), area: rect(100, 100, 300, 400) };
        assert.deepEqual(dragArea(state, WHOLE_GRAB, { x: 500, y: -500 }).area, rect(200, 0, 400, 300));
    });

    test('keeps the area at least as large as the smallest size', () => {
        const state = { ...start(), area: rect(100, 100, 300, 400) };
        const dragged = dragArea(state, { left: true, top: false, right: false, bottom: false }, { x: 500, y: 0 });
        assert.equal(dragged.area.left, 300 - MIN_AREA_SIZE);
        const corner = dragArea(state, { left: false, top: false, right: true, bottom: true }, { x: 900, y: 900 });
        assert.deepEqual(corner.area, rect(100, 100, 400, 600));
    });

    test('zooms within its limits, keeping the point under the pointer', () => {
        const state = start();
        const point = { x: 100, y: 150 };
        const before = getPageArea({ ...state, area: rect(point.x, point.y, point.x + 1, point.y + 1) });
        const zoomed = transformPage(state, point, { x: 0, y: 0 }, 2);
        assertClose(zoomed.scale, state.scale * 2);
        const after = getPageArea({ ...zoomed, area: rect(point.x, point.y, point.x + 1, point.y + 1) });
        assertClose(after.left, before.left);
        assertClose(after.top, before.top);
        assert.equal(transformPage(state, point, { x: 0, y: 0 }, 1000).scale, getMaxScale(state));
        assert.equal(transformPage(state, point, { x: 0, y: 0 }, 0.0001).scale, getMinScale(state));
    });

    test('shows at most five widths of a long strip when zoomed out', () => {
        assertClose(getMinScale({ view, image }), Math.min(400 / 800, 600 / 4000));
        assertClose(getMinScale({ view, image: { width: 800, height: 40_000 } }), Math.min(400 / 800, 600 / 4000));
    });

    test('moves the strip under a pointer outside of the area, keeping its middle on the strip', () => {
        const state = start();
        const moved = transformPage(state, { x: 10, y: 10 }, { x: 0, y: -100 }, 1);
        assertClose(moved.center.y, state.center.y + 100 / state.scale);
        const far = transformPage(state, { x: 10, y: 10 }, { x: 0, y: 1e9 }, 1);
        assert.equal(far.center.y, 0);
    });

    test('moves back to the picked part inside the strip', () => {
        const state = { ...start(), area: rect(0, 0, 400, 600) };
        const target = getFitTarget(state);
        assert.ok(target);
        const done = animateStep(state, target, 1);
        assertRectClose(getPageArea(done), target);
        assertRectClose(done.area, showPageArea(view, image, target).area);
        const halfway = animateStep(state, target, 0.5);
        assert.ok(halfway.scale > Math.min(state.scale, done.scale) - 1e-9);
    });

    test('has nothing to move back to outside of the strip', () => {
        const state = transformPage(start(), { x: 0, y: 0 }, { x: 0, y: 1e9 }, 1);
        const outside = { ...state, area: rect(0, 0, 10, 10) };
        assert.equal(getFitTarget(outside), null);
    });

    test('nudges the area with the keyboard, and the strip once the area meets the view', () => {
        const state = { ...start(), area: rect(100, 100, 300, 400) };
        assert.deepEqual(nudgeArea(state, 10, 0).area, rect(110, 100, 310, 400));
        const atEdge = { ...state, area: rect(200, 100, 400, 400) };
        const nudged = nudgeArea(atEdge, 10, 0);
        assert.deepEqual(nudged.area, atEdge.area);
        assertClose(nudged.center.x, atEdge.center.x + 10 / atEdge.scale);
    });

    test('resizes the area with the keyboard by its right and bottom edges', () => {
        const state = { ...start(), area: rect(100, 100, 300, 400) };
        assert.deepEqual(resizeArea(state, 10, 0).area, rect(100, 100, 310, 400));
        assert.deepEqual(resizeArea(state, 0, -1000).area, rect(100, 100, 300, 100 + MIN_AREA_SIZE));
    });

    test('zooms in for a wheel turned up and out for one turned down', () => {
        assert.ok(getWheelZoom(-100) > 1);
        assert.ok(getWheelZoom(100) < 1);
        assertClose(getWheelZoom(100) * getWheelZoom(-100), 1);
    });
});

describe('opening the page of a saved image', () => {
    test('reads the page and offset from the route state', () => {
        assert.deepEqual(readPageTarget({ duskreaderPage: 4, duskreaderPageOffset: 0.25 }), { page: 4, offset: 0.25 });
        assert.deepEqual(readPageTarget({ duskreaderPage: 0, duskreaderPageOffset: 3 }), { page: 0, offset: 1 });
        assert.deepEqual(readPageTarget({ duskreaderPage: 2 }), { page: 2, offset: null });
    });

    test('ignores states without a usable page', () => {
        assert.equal(readPageTarget(undefined), null);
        assert.equal(readPageTarget({ resumeMode: 2 }), null);
        assert.equal(readPageTarget({ duskreaderPage: -1 }), null);
        assert.equal(readPageTarget({ duskreaderPage: 1.5 }), null);
        assert.equal(readPageTarget({ duskreaderPage: '3' }), null);
    });

    test('scrolls the point of the page to the middle of the screen', () => {
        // the page starts at the top of an 800 px screen and is 3000 px tall; 0.5 down it is 1500
        assert.equal(getScrollToOffset(rect(0, 0, 400, 3000), 0.5, rect(0, 0, 400, 800)), 1100);
    });

    test('keeps the top of the page from coming below the top of the screen', () => {
        assert.equal(getScrollToOffset(rect(0, 0, 400, 3000), 0.05, rect(0, 0, 400, 800)), 0);
        assert.equal(getScrollToOffset(rect(0, 200, 400, 3200), 0, rect(0, 0, 400, 800)), 200);
    });
});
