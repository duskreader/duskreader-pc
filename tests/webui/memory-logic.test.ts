/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Tests for the logic of notes and images on chapters, with made-up data.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
    getCropLayout,
    getImageFileProblem,
    isWholeImage,
    MAX_IMAGE_BYTES,
} from '../../suwayomi-webui/src/features/duskreader/saved/memory/Memory.logic.ts';

describe('image files', () => {
    test('only image types the server keeps, up to 30 MB', () => {
        assert.equal(getImageFileProblem({ type: 'image/png', size: 1000 }), null);
        assert.equal(getImageFileProblem({ type: 'image/avif', size: MAX_IMAGE_BYTES }), null);
        assert.equal(getImageFileProblem({ type: 'image/svg+xml', size: 10 }), 'type');
        assert.equal(getImageFileProblem({ type: '', size: 10 }), 'type');
        assert.equal(getImageFileProblem({ type: 'image/jpeg', size: MAX_IMAGE_BYTES + 1 }), 'size');
    });
});

describe('crop', () => {
    test('the whole image fills its box', () => {
        const whole = { cropLeft: 0, cropTop: 0, cropRight: 1, cropBottom: 1 };
        assert.ok(isWholeImage(whole));
        assert.deepEqual(getCropLayout(whole, 800, 1200), { aspectRatio: 800 / 1200, width: 100, height: 100, left: -0, top: -0 });
    });

    test('a crop makes the image larger and moves it so the part is in the box', () => {
        const crop = { cropLeft: 0.25, cropTop: 0.5, cropRight: 0.75, cropBottom: 1 };
        assert.ok(!isWholeImage(crop));
        const layout = getCropLayout(crop, 800, 1200);
        // the part is 400 by 600
        assert.equal(layout.aspectRatio, 400 / 600);
        assert.equal(layout.width, 200);
        assert.equal(layout.height, 200);
        assert.equal(layout.left, -50);
        assert.equal(layout.top, -100);
    });
});
