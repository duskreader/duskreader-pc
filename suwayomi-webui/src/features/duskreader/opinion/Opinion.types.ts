/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Feature 9: hand-written types for ratings, favourites and reviews. Long ids arrive as strings.

import type { PornhwaDbRequestStatus } from '@/features/duskreader/pornhwadb-status/RequestStatus.logic.ts';
import type { PornhwaDbLibraryStatus } from '@/features/duskreader/opinion/Opinion.logic.ts';

export type PornhwaDbSeriesOpinionPayload = {
    status: PornhwaDbRequestStatus;
    missingPermission?: string | null;
    isInLibrary: boolean;
    libraryStatus?: PornhwaDbLibraryStatus | null;
    /** From 0.5 to 5, or null when it isn't rated */
    rating?: number | null;
    isRatingPending: boolean;
    isFavorite: boolean;
    /** Whether the signed-in user may change the rating, the favourite and the library */
    canChange: boolean;
};

export type PornhwaDbReview = {
    id: string;
    text: string;
    userName?: string | null;
    userRating?: number | null;
    /** ISO 8601 */
    createdAt: string;
};

export type PornhwaDbSeriesReviewsPayload = {
    status: PornhwaDbRequestStatus;
    page: number;
    reviews: PornhwaDbReview[];
    hasMore: boolean;
};

export type GetPornhwaDbSeriesOpinionQuery = { pornhwaDbSeriesOpinion: PornhwaDbSeriesOpinionPayload };

export type GetPornhwaDbSeriesOpinionQueryVariables = { mangaId: number };

export type GetPornhwaDbSeriesReviewsQuery = { pornhwaDbSeriesReviews: PornhwaDbSeriesReviewsPayload };

export type GetPornhwaDbSeriesReviewsQueryVariables = { mangaId: number; page: number };

export type RatePornhwaDbSeriesPayload = {
    status: PornhwaDbRequestStatus;
    missingPermission?: string | null;
    rating?: number | null;
    isRatingPending: boolean;
};

export type RatePornhwaDbSeriesMutation = { ratePornhwaDbSeries: RatePornhwaDbSeriesPayload };

export type RatePornhwaDbSeriesMutationVariables = { mangaId: number; rating: number | null };

export type SetPornhwaDbSeriesFavoritePayload = {
    status: PornhwaDbRequestStatus;
    missingPermission?: string | null;
    isFavorite?: boolean | null;
};

export type SetPornhwaDbSeriesFavoriteMutation = { setPornhwaDbSeriesFavorite: SetPornhwaDbSeriesFavoritePayload };

export type SetPornhwaDbSeriesFavoriteMutationVariables = { mangaId: number; isFavorite: boolean };

export type AddPornhwaDbSeriesToLibraryPayload = {
    status: PornhwaDbRequestStatus;
    missingPermission?: string | null;
    libraryStatus?: PornhwaDbLibraryStatus | null;
};

export type AddPornhwaDbSeriesToLibraryMutation = { addPornhwaDbSeriesToLibrary: AddPornhwaDbSeriesToLibraryPayload };

export type AddPornhwaDbSeriesToLibraryMutationVariables = { mangaId: number; status: PornhwaDbLibraryStatus };
