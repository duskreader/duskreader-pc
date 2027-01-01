/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (WebtoonViewer.setChapters, pendingPosition and onImageLoaded).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

// Opening the reader at the page a saved image came from. The route state says which page and how far down it;
// Suwayomi's useReaderSetPagesState starts the first chapter at that page and then drops the page from the route
// state (a few lines marked Duskreader), so a reload resumes as usual. In a continuous mode useScrollToPageOffset below
// then scrolls that point of the page to the middle of the screen once its image is loaded, as the height of the page
// is only known then. Paged modes only open the page.

import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { AppRoutes } from '@/base/AppRoute.constants.ts';
import type { RouteStateReader } from '@/features/reader/Reader.types.ts';
import { getReaderChaptersStore } from '@/features/reader/stores/ReaderStore.ts';
import { getScrollToOffset, readPageTarget } from '@/features/duskreader/capture/Capture.logic.ts';
import {
    getCurrentChapterPages,
    getImageRect,
    getScrollElement,
    getShownImage,
    getViewport,
    isVerticalStripMode,
} from '@/features/duskreader/capture/CaptureReader.ts';
import { findChapter } from '@/features/duskreader/gallery/Gallery.logic.ts';
import type { DuskreaderChapterImage } from '@/features/duskreader/saved/Saved.types.ts';
import { requestManager } from '@/lib/requests/RequestManager.ts';
import { Chapters } from '@/features/chapter/services/Chapters.ts';
import { GET_CHAPTERS_MANGA } from '@/lib/graphql/chapter/ChapterQuery.ts';
import type { GetChaptersMangaQuery, GetChaptersMangaQueryVariables } from '@/lib/graphql/generated/graphql.ts';

/** Where a link to a saved image's page goes, for a router link. */
export type ImagePageLink = { to: string; state: RouteStateReader };

export type DuskreaderReaderState = RouteStateReader & {
    duskreaderPage?: number;
    duskreaderPageOffset?: number | null;
};

/**
 * Where a link to the page of a saved image goes: the reader, at chapter [sourceOrder], page [page] (from 0), with
 * [pageOffset] of it in the middle of the screen in a continuous mode.
 */
export const getImagePageLocation = (
    mangaId: number,
    sourceOrder: number,
    page: number,
    pageOffset?: number | null,
): { pathname: string; state: DuskreaderReaderState } => ({
    pathname: AppRoutes.reader.path(mangaId, sourceOrder),
    state: {
        ...AppRoutes.reader.state({ updateInitialChapter: true }),
        duskreaderPage: page,
        duskreaderPageOffset: pageOffset ?? null,
    },
});

/**
 * For Suwayomi's useReaderSetPagesState: the page the route asks the reader to start at, if any, and the route state
 * without it, so that it is used only once.
 */
export const takeStartPage = (locationState: RouteStateReader): { page?: number; state: RouteStateReader } => {
    const { duskreaderPage, duskreaderPageOffset, ...state } = locationState as DuskreaderReaderState;
    return { page: readPageTarget({ duskreaderPage, duskreaderPageOffset })?.page, state };
};

const POLL_MS = 150;
const GIVE_UP_MS = 20_000;

/**
 * In a continuous mode, scrolls the point of the page that the route asks for to the middle of the screen, once, when
 * the image of that page is loaded.
 */
export const useScrollToPageOffset = () => {
    const location = useLocation();
    // only what the reader was opened with; later changes of the route state are the reader's own
    const target = useRef(readPageTarget(location.state));
    const chapterId = useRef<number | null>(null);

    useEffect(() => {
        const wanted = target.current;
        if (!wanted || wanted.offset === null) {
            return () => {};
        }
        const startedAt = performance.now();
        let frame: number | null = null;
        const timer = window.setInterval(() => {
            const stop = () => {
                window.clearInterval(timer);
                target.current = null;
            };
            if (performance.now() - startedAt > GIVE_UP_MS) {
                stop();
                return;
            }
            const pages = getCurrentChapterPages();
            if (!pages) {
                return;
            }
            // the chapter it was opened in; once the reader moved on to another one, nothing is left to do
            chapterId.current ??= getReaderChaptersStore().initialChapter?.id ?? null;
            if (pages.chapterId !== chapterId.current || !isVerticalStripMode()) {
                stop();
                return;
            }
            const url = pages.urls[wanted.page];
            const image = url && pages.isLoaded(wanted.page) ? getShownImage(url) : null;
            const scrollElement = getScrollElement();
            if (!image || !scrollElement) {
                return;
            }
            stop();
            // after Suwayomi scrolled the page to the top and laid out its image
            frame = requestAnimationFrame(() => {
                const distance = getScrollToOffset(getImageRect(image), wanted.offset ?? 0, getViewport());
                scrollElement.scrollBy({ top: distance });
            });
        }, POLL_MS);
        return () => {
            window.clearInterval(timer);
            if (frame !== null) {
                cancelAnimationFrame(frame);
            }
        };
    }, []);
};

/**
 * For the images of one series: where "Open chapter" takes an image, null when the series no longer has its chapter,
 * and undefined (no button) while the chapters load. An image saved in the reader opens at its page; others open the
 * chapter where reading stopped, or none with [onlyWithPage] (a chapter's images dialog, whose chapter is clear). The
 * chapter list is usually in the cache already, from the series page.
 */
export const useImagePageLink = (
    mangaId: number,
    { skip = false, onlyWithPage = false }: { skip?: boolean; onlyWithPage?: boolean } = {},
): ((
    image: Pick<DuskreaderChapterImage, 'chapterNumber' | 'page' | 'pageOffset'>,
) => ImagePageLink | null | undefined) => {
    const { data } = requestManager.useGetMangaChapters<GetChaptersMangaQuery, GetChaptersMangaQueryVariables>(
        GET_CHAPTERS_MANGA,
        mangaId,
        { skip },
    );
    const chapters = data?.chapters.nodes;
    return (image) => {
        const hasPage = image.page !== null && image.page !== undefined;
        if (!chapters || (onlyWithPage && !hasPage)) {
            return undefined;
        }
        const chapter = findChapter(chapters, image.chapterNumber);
        if (!chapter) {
            return null;
        }
        const to = AppRoutes.reader.path(mangaId, chapter.sourceOrder);
        if (!hasPage) {
            return { to, state: Chapters.getReaderOpenChapterLocationState(chapter, true) };
        }
        const { state } = getImagePageLocation(mangaId, chapter.sourceOrder, image.page!, image.pageOffset);
        return { to, state };
    };
};
