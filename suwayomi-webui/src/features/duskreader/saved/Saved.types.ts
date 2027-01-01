/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Hand-written types for the bookmarks part of the server's GraphQL API, like those of src/features/pornhwadb.
// Scene ids are PornhwaDB ids, which arrive as strings; "0" is the chapter itself.

import type { PornhwaDbSeriesDetails } from '@/features/pornhwadb/PornhwaDb.types.ts';

export type DuskreaderBookmarkType = {
    id: number;
    /** empty for the favourite, which the app names */
    name: string;
    isFavorite: boolean;
};

export type DuskreaderBookmarkTypes = {
    types: DuskreaderBookmarkType[];
    lastTypeId: number;
};

export type BookmarkTarget = {
    mangaId: number;
    chapterNumber: number;
    /** "0" for the chapter itself */
    sceneId: string;
};

export type DuskreaderBookmark = BookmarkTarget & {
    typeIds: number[];
};

export type DuskreaderChapterNote = {
    mangaId: number;
    chapterNumber: number;
    text: string;
};

export type DuskreaderChapterImage = {
    id: number;
    mangaId: number;
    chapterNumber: number;
    /** relative to the server's address */
    url: string;
    /** the page it was taken from, counted from 0, or null for an image the user added */
    page?: number | null;
    pageOffset?: number | null;
    cropLeft: number;
    cropTop: number;
    cropRight: number;
    cropBottom: number;
    isFlipped: boolean;
    /** milliseconds since the epoch */
    createdAt: string;
};

export type DuskreaderSavedData = {
    mangaId: number;
    bookmarks: DuskreaderBookmark[];
    notes: DuskreaderChapterNote[];
    images: DuskreaderChapterImage[];
};

export type DuskreaderSavedChapter = {
    id: number;
    name: string;
    chapterNumber: number;
    sourceOrder: number;
    isRead: boolean;
    isBookmarked: boolean;
    lastPageRead: number;
    /** seconds since the epoch, 0 when never opened */
    lastReadAt: string;
};

export type DuskreaderSavedEntry = {
    mangaId: number;
    title: string;
    thumbnailUrl?: string | null;
    chapters: DuskreaderSavedChapter[];
    bookmarks: DuskreaderBookmark[];
    notes: DuskreaderChapterNote[];
    images: DuskreaderChapterImage[];
    details?: PornhwaDbSeriesDetails | null;
};

export type CreateBookmarkTypeResult = 'CREATED' | 'EXISTS' | 'INVALID';
