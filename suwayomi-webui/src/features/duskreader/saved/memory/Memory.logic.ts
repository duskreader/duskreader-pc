/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Pure logic for notes and images on chapters. No imports on purpose, so the tests in tests/webui can run it with
// Node's built-in test runner.

/** The image types the server keeps, which every current browser shows. */
export const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'] as const;

export const MAX_IMAGE_BYTES = 30 * 1024 * 1024;

export type ImageFileProblem = 'type' | 'size';

/** Why a file can't be added, checked before it is sent; the server checks again by its content. */
export const getImageFileProblem = (file: { type: string; size: number }): ImageFileProblem | null => {
    if (!(ACCEPTED_IMAGE_TYPES as readonly string[]).includes(file.type)) {
        return 'type';
    }
    if (file.size > MAX_IMAGE_BYTES) {
        return 'size';
    }
    return null;
};

export type ImageCrop = { cropLeft: number; cropTop: number; cropRight: number; cropBottom: number };

export const isWholeImage = (crop: ImageCrop): boolean =>
    crop.cropLeft <= 0 && crop.cropTop <= 0 && crop.cropRight >= 1 && crop.cropBottom >= 1;

/**
 * How to show the cropped part of an image in a box of its own shape: the box's width to height, and the image's size
 * and place in the box in percent of the box.
 */
export const getCropLayout = (crop: ImageCrop, naturalWidth: number, naturalHeight: number) => {
    const width = Math.max(crop.cropRight - crop.cropLeft, 0.001);
    const height = Math.max(crop.cropBottom - crop.cropTop, 0.001);
    return {
        aspectRatio: (width * naturalWidth) / (height * naturalHeight || 1),
        width: 100 / width,
        height: 100 / height,
        left: -(crop.cropLeft / width) * 100,
        top: -(crop.cropTop / height) * 100,
    };
};

/** How many of the images a quick look shows, as on Android. */
export const QUICK_LOOK_IMAGES = 6;
