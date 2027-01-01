/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Feature 8: hand-written types for the similar series query. Long ids arrive as strings.

import type { PornhwaDbRequestStatus } from '@/features/duskreader/pornhwadb-status/RequestStatus.logic.ts';

export type PornhwaDbSimilarSeries = {
    id: string;
    title: string;
    coverUrl?: string | null;
    creators: string[];
    sharedTags: number;
    hasSharedAuthor: boolean;
    hasSharedArtist: boolean;
    /** The entry of the series in the user's library, or null when it isn't in it */
    libraryMangaId?: number | null;
};

export type PornhwaDbSimilarSeriesPayload = {
    status: PornhwaDbRequestStatus;
    series: PornhwaDbSimilarSeries[];
};

export type GetPornhwaDbSimilarSeriesQuery = {
    pornhwaDbSimilarSeries: PornhwaDbSimilarSeriesPayload;
};

export type GetPornhwaDbSimilarSeriesQueryVariables = {
    mangaId: number;
};
