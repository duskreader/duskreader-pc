/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Which crop is open in the reader, if any. A tiny store of its own, so Suwayomi's reader stores stay as they are.

import { useSyncExternalStore } from 'react';
import type { Rect } from '@/features/duskreader/capture/Capture.logic.ts';

/** What to crop from, like Android's PageCrop: a page, where it was open, and the pages a selection can run on into. */
export type PageCrop = {
    mangaId: number;
    chapterNumber: number;
    /** the addresses of the pages of the strip, in order */
    urls: string[];
    /** the index in its chapter of each page of the strip, counted from 0 */
    pageIndexes: number[];
    /** which page of the strip it was opened on */
    mainIndex: number;
    /** how far down that page to start, from 0 to 1 */
    offset: number;
    /** whether to start with all that a screen shows, rather than 80 % of it */
    startsWithScreen: boolean;
    /** what to start with instead, from the top left of the page and in widths of it */
    area?: Rect | null;
};

let openCrop: PageCrop | null = null;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

export const CaptureStore = {
    openCrop: (crop: PageCrop) => {
        openCrop = crop;
        listeners.forEach((listener) => listener());
    },
    closeCrop: () => {
        openCrop = null;
        listeners.forEach((listener) => listener());
    },
    getCrop: () => openCrop,
};

export const useOpenCrop = (): PageCrop | null => useSyncExternalStore(subscribe, CaptureStore.getCrop);
