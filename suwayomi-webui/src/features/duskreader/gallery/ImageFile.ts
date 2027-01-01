/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Reading the file of a saved image in the browser: for the editor, which looks at its pixels, and for saving a copy to
// the device with the crop and flip applied, like the Android app's ScreenshotViewerViewModel.save.

import { requestManager } from '@/lib/requests/RequestManager.ts';
import type { DuskreaderChapterImage } from '@/features/duskreader/saved/Saved.types.ts';
import { getDownloadName } from '@/features/duskreader/gallery/Gallery.logic.ts';
import type { ImageEdit } from '@/features/duskreader/gallery/ImageEdit.logic.ts';
import { fromServerImage, isCropped } from '@/features/duskreader/gallery/ImageEdit.logic.ts';

export type LoadedImage = {
    /** decoded, from a local copy, so a canvas can read its pixels */
    element: HTMLImageElement;
    blob: Blob;
    width: number;
    height: number;
    /** lets the local copy go */
    release: () => void;
};

/**
 * Fetches the file with the signed-in user's credentials, as Suwayomi fetches pages when it asks for them, into a
 * local copy. A page of the same origin can then read its pixels.
 */
export const loadSavedImage = async (
    image: Pick<DuskreaderChapterImage, 'url' | 'createdAt'>,
): Promise<LoadedImage> => {
    const request = await requestManager.requestImage(
        requestManager.getValidImgUrlFor(`${image.url}?v=${image.createdAt}`),
        { useFetchApi: true, ignoreQueue: true },
    );
    const objectUrl = await request.response;
    try {
        const blob = await (await fetch(objectUrl)).blob();
        const element = new Image();
        element.src = objectUrl;
        await element.decode();
        return {
            element,
            blob,
            width: element.naturalWidth,
            height: element.naturalHeight,
            release: () => request.cleanup(),
        };
    } catch (e) {
        request.cleanup();
        throw e;
    }
};

/** Draws the part of the image that [edit] keeps, flipped when it says so. */
export const drawEdited = (loaded: LoadedImage, edit: ImageEdit): HTMLCanvasElement => {
    const sx = Math.round(edit.left * loaded.width);
    const sy = Math.round(edit.top * loaded.height);
    const width = Math.max(Math.round(edit.right * loaded.width) - sx, 1);
    const height = Math.max(Math.round(edit.bottom * loaded.height) - sy, 1);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) {
        throw new Error('The browser could not draw the image');
    }
    if (edit.isFlipped) {
        context.translate(width, 0);
        context.scale(-1, 1);
    }
    context.drawImage(loaded.element, sx, sy, width, height, 0, 0, width, height);
    return canvas;
};

const toBlob = (canvas: HTMLCanvasElement, type: string): Promise<Blob> =>
    new Promise((resolve, reject) => {
        canvas.toBlob(
            (blob) => (blob ? resolve(blob) : reject(new Error('The browser could not save the image'))),
            type,
            0.95,
        );
    });

const download = (blob: Blob, name: string) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    // the browser has taken the file by the time the click returns, but some need a moment
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
};

/**
 * Saves a copy to the device: the file as it is, or, once the user edited the image, what the edit shows, as a JPEG
 * when the file is one and as a PNG otherwise (like the Android app).
 */
export const saveImageToDevice = async (image: DuskreaderChapterImage, seriesTitle: string): Promise<void> => {
    const loaded = await loadSavedImage(image);
    try {
        const edit = fromServerImage(image);
        if (!isCropped(edit) && !edit.isFlipped) {
            download(loaded.blob, getDownloadName(seriesTitle, image, loaded.blob.type));
            return;
        }
        const type = loaded.blob.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
        const blob = await toBlob(drawEdited(loaded, edit), type);
        download(blob, getDownloadName(seriesTitle, image, type));
    } finally {
        loaded.release();
    }
};

/**
 * The pixels of [region] of the image, drawn [smallWidth] by [smallHeight] so a large image is looked at as a smaller
 * copy, as the Android app's trim does.
 */
export const readPixels = (
    loaded: LoadedImage,
    region: { left: number; top: number; width: number; height: number; smallWidth: number; smallHeight: number },
): ImageData => {
    const canvas = document.createElement('canvas');
    canvas.width = region.smallWidth;
    canvas.height = region.smallHeight;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) {
        throw new Error('The browser could not read the image');
    }
    context.drawImage(
        loaded.element,
        region.left,
        region.top,
        region.width,
        region.height,
        0,
        0,
        region.smallWidth,
        region.smallHeight,
    );
    return context.getImageData(0, 0, region.smallWidth, region.smallHeight);
};
