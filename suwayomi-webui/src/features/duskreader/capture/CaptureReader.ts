/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// What saving panels needs to know about Suwayomi's reader: which page images it shows and where, the current chapter,
// its pages and which of them are loaded. Suwayomi's ReaderPage.tsx tells us its image elements (one line marked
// Duskreader); everything else is read from the reader's own stores, without changing them.

import { ReadingMode } from '@/features/reader/Reader.types.ts';
import {
    getReaderAutoScrollStore,
    getReaderChaptersStore,
    getReaderPagesStore,
    getReaderSettingsStore,
    getReaderStore,
} from '@/features/reader/stores/ReaderStore.ts';
import type { Rect } from '@/features/duskreader/capture/Capture.logic.ts';
import { getContainedRect, parseObjectPosition } from '@/features/duskreader/capture/Capture.logic.ts';

// ---------------------------------------------------------------------------------------------------------------------
// The page images the reader shows, by the address of their page

const elementsByUrl = new Map<string, HTMLElement>();

/**
 * The reader's page images have the server's full address as their source, while its store keeps the page addresses
 * the server sent ("/api/v1/manga/…"); both are compared by what follows the server's address.
 */
const API_PATH = '/api/v1/';
export const toPageKey = (url: string): string => {
    const index = url.indexOf(API_PATH);
    return index >= 0 ? url.slice(index) : url;
};
const urlsByElement = new WeakMap<Element, string>();

const MAX_KEPT = 400;

/**
 * Called by Suwayomi's ReaderPage with the element of a page image, or null when it goes. A null doesn't say which
 * element went, so elements that left the page are only dropped when they are looked up, or when there are many.
 */
export const setReaderPageElement = (url: string, element: HTMLElement | null) => {
    if (!url) {
        return;
    }
    const key = toPageKey(url);
    if (element) {
        elementsByUrl.set(key, element);
        urlsByElement.set(element, url);
    } else if (elementsByUrl.get(key)?.isConnected === false) {
        elementsByUrl.delete(key);
    }
    if (elementsByUrl.size > MAX_KEPT) {
        elementsByUrl.forEach((kept, keptUrl) => {
            if (!kept.isConnected) {
                elementsByUrl.delete(keptUrl);
            }
        });
    }
};

/** The image shown for the page at [url], once its picture is there. */
export const getShownImage = (url: string): HTMLImageElement | null => {
    const element = elementsByUrl.get(toPageKey(url));
    if (!element?.isConnected || !(element instanceof HTMLImageElement)) {
        return null;
    }
    if (!element.complete || !element.naturalWidth || !element.naturalHeight) {
        return null;
    }
    return element;
};

/** The address of the page whose image is [element] or holds it, for a right click or a long press. */
export const getPageUrlOf = (element: Element | null): string | null => {
    let current: Element | null = element;
    for (let depth = 0; current && depth < 4; depth += 1) {
        const url = urlsByElement.get(current);
        if (url) {
            return url;
        }
        current = current.parentElement;
    }
    return null;
};

export const toRect = (domRect: DOMRect): Rect => ({
    left: domRect.left,
    top: domRect.top,
    right: domRect.right,
    bottom: domRect.bottom,
});

/**
 * Where the picture of a page image is on the screen. The reader's images keep their shape in their box (object-fit:
 * contain), so the box can be larger than the picture.
 */
export const getImageRect = (image: HTMLImageElement): Rect => {
    const box = toRect(image.getBoundingClientRect());
    const style = getComputedStyle(image);
    if (style.objectFit !== 'contain' || !image.naturalWidth || !image.naturalHeight) {
        return box;
    }
    const [x, y] = style.objectPosition.split(/\s+/);
    return getContainedRect(
        box,
        { width: image.naturalWidth, height: image.naturalHeight },
        parseObjectPosition(x),
        parseObjectPosition(y),
    );
};

// ---------------------------------------------------------------------------------------------------------------------
// The reader's state

/** Suwayomi's page addresses: /api/v1/manga/{mangaId}/chapter/{sourceOrder}/page/{index}, maybe with a query. */
const PAGE_URL = /\/manga\/(\d+)\/chapter\/(\d+)\/page\/(\d+)(?:[?#]|$)/;

export const parsePageUrl = (url: string): { mangaId: number; sourceOrder: number; page: number } | null => {
    const match = PAGE_URL.exec(url);
    return match ? { mangaId: Number(match[1]), sourceOrder: Number(match[2]), page: Number(match[3]) } : null;
};

export type ReaderChapterPages = {
    mangaId: number;
    chapterId: number;
    chapterNumber: number;
    /** the chapter's page addresses, in order */
    urls: string[];
    isLoaded: (index: number) => boolean;
};

/** The chapter the reader is in now and its pages, or null while it is loading. */
export const getCurrentChapterPages = (): ReaderChapterPages | null => {
    const { manga } = getReaderStore();
    const { currentChapter: chapter } = getReaderChaptersStore();
    const { pageUrls, pageLoadStates, totalPages } = getReaderPagesStore();
    if (!manga || !chapter || !totalPages || pageUrls.length !== totalPages) {
        return null;
    }
    return {
        mangaId: manga.id,
        chapterId: chapter.id,
        chapterNumber: chapter.chapterNumber,
        urls: pageUrls,
        isLoaded: (index) => !!pageLoadStates[index]?.loaded,
    };
};

/** The chapter a page address belongs to, when the reader knows it; the current chapter's pages are known best. */
export const findPage = (
    url: string,
): { pages: ReaderChapterPages | null; chapterNumber: number; index: number } | null => {
    const current = getCurrentChapterPages();
    const key = toPageKey(url);
    const indexInCurrent = current?.urls.findIndex((pageUrl) => toPageKey(pageUrl) === key) ?? -1;
    if (current && indexInCurrent >= 0) {
        return { pages: current, chapterNumber: current.chapterNumber, index: indexInCurrent };
    }
    // a page of the chapter before or after, shown in a continuous mode
    const parsed = parsePageUrl(url);
    const chapter = parsed
        ? getReaderChaptersStore().chapters.find((candidate) => candidate.sourceOrder === parsed.sourceOrder)
        : undefined;
    if (!parsed || !chapter) {
        return null;
    }
    return { pages: null, chapterNumber: chapter.chapterNumber, index: parsed.page };
};

export const getCurrentPageIndex = (): number => getReaderPagesStore().currentPageIndex;

/** Pages below each other that can be scrolled through, so a panel can run on into the next one. */
export const isVerticalStripMode = (): boolean =>
    [ReadingMode.CONTINUOUS_VERTICAL, ReadingMode.WEBTOON].includes(getReaderSettingsStore().readingMode.value);

/** Whether the reader shows pages with their plain borders cut off, so they aren't shown as they are in their file. */
export const areBordersCropped = (): boolean => !!getReaderSettingsStore().shouldCropBorders.value;

/** The part of the window where the reader shows pages. */
export const getViewport = (): Rect => {
    const scrollElement = getReaderAutoScrollStore().scrollRef?.current;
    const windowRect = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
    if (!scrollElement) {
        return windowRect;
    }
    const rect = scrollElement.getBoundingClientRect();
    // without the scroll bars
    return {
        left: Math.max(rect.left, 0),
        top: Math.max(rect.top, 0),
        right: Math.min(rect.left + scrollElement.clientWidth, windowRect.right),
        bottom: Math.min(rect.top + scrollElement.clientHeight, windowRect.bottom),
    };
};

export const getScrollElement = (): HTMLElement | null => getReaderAutoScrollStore().scrollRef?.current ?? null;
