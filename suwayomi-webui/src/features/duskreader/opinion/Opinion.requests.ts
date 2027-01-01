/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Feature 9: ratings, favourites and reviews. Nothing here is kept in Apollo's cache: the opinion can change on the
// website at any time, so the dialog reads it each time it opens, and keeps its reviews in its own state.

import { requestManager } from '@/lib/requests/RequestManager.ts';
import {
    ADD_PORNHWADB_SERIES_TO_LIBRARY,
    GET_PORNHWADB_SERIES_OPINION,
    GET_PORNHWADB_SERIES_REVIEWS,
    RATE_PORNHWADB_SERIES,
    SET_PORNHWADB_SERIES_FAVORITE,
} from '@/features/duskreader/opinion/Opinion.gql.ts';
import type { PornhwaDbLibraryStatus } from '@/features/duskreader/opinion/Opinion.logic.ts';
import type {
    AddPornhwaDbSeriesToLibraryPayload,
    PornhwaDbSeriesOpinionPayload,
    PornhwaDbSeriesReviewsPayload,
    RatePornhwaDbSeriesPayload,
    SetPornhwaDbSeriesFavoritePayload,
} from '@/features/duskreader/opinion/Opinion.types.ts';

// Suwayomi's own Apollo client, so authentication and the server address work as everywhere else
const getClient = () => requestManager.graphQLClient.client;

const required = <T>(value: T | null | undefined, name: string): T => {
    if (value === null || value === undefined) {
        throw new Error(`PornhwaDbOpinionRequests::${name}: no data`);
    }
    return value;
};

export class PornhwaDbOpinionRequests {
    static async getOpinion(mangaId: number): Promise<PornhwaDbSeriesOpinionPayload> {
        const { data } = await getClient().query({
            query: GET_PORNHWADB_SERIES_OPINION,
            variables: { mangaId },
            fetchPolicy: 'no-cache',
        });
        return required(data?.pornhwaDbSeriesOpinion, 'getOpinion');
    }

    static async getReviews(mangaId: number, page: number): Promise<PornhwaDbSeriesReviewsPayload> {
        const { data } = await getClient().query({
            query: GET_PORNHWADB_SERIES_REVIEWS,
            variables: { mangaId, page },
            fetchPolicy: 'no-cache',
        });
        return required(data?.pornhwaDbSeriesReviews, 'getReviews');
    }

    /** @param rating from 0.5 to 5 in steps of 0.5, or null to remove it */
    static async rate(mangaId: number, rating: number | null): Promise<RatePornhwaDbSeriesPayload> {
        const { data } = await getClient().mutate({
            mutation: RATE_PORNHWADB_SERIES,
            variables: { mangaId, rating },
            fetchPolicy: 'no-cache',
        });
        return required(data?.ratePornhwaDbSeries, 'rate');
    }

    static async setFavorite(mangaId: number, isFavorite: boolean): Promise<SetPornhwaDbSeriesFavoritePayload> {
        const { data } = await getClient().mutate({
            mutation: SET_PORNHWADB_SERIES_FAVORITE,
            variables: { mangaId, isFavorite },
            fetchPolicy: 'no-cache',
        });
        return required(data?.setPornhwaDbSeriesFavorite, 'setFavorite');
    }

    static async addToLibrary(
        mangaId: number,
        status: PornhwaDbLibraryStatus,
    ): Promise<AddPornhwaDbSeriesToLibraryPayload> {
        const { data } = await getClient().mutate({
            mutation: ADD_PORNHWADB_SERIES_TO_LIBRARY,
            variables: { mangaId, status },
            fetchPolicy: 'no-cache',
        });
        return required(data?.addPornhwaDbSeriesToLibrary, 'addToLibrary');
    }
}
