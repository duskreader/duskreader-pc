/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Hand-written types for the gallery part of the server's GraphQL API.

import type { DuskreaderChapterImage } from '@/features/duskreader/saved/Saved.types.ts';

export type DuskreaderGalleryChapter = {
    id: number;
    chapterNumber: number;
    sourceOrder: number;
    isRead: boolean;
};

/** An entry with images. */
export type DuskreaderGallerySeries = {
    mangaId: number;
    title: string;
    thumbnailUrl?: string | null;
    /** only the chapters with an image, by chapter number and then by their order in the source */
    chapters: DuskreaderGalleryChapter[];
    /** newest first */
    images: DuskreaderChapterImage[];
};
