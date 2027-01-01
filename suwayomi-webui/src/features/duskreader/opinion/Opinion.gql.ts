/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Feature 9: hand-written GraphQL documents for ratings, favourites and reviews, kept out of src/lib/graphql like
// the other PornhwaDB documents.

import gql from 'graphql-tag';
import type { TypedDocumentNode } from '@apollo/client/core';
import type {
    AddPornhwaDbSeriesToLibraryMutation,
    AddPornhwaDbSeriesToLibraryMutationVariables,
    GetPornhwaDbSeriesOpinionQuery,
    GetPornhwaDbSeriesOpinionQueryVariables,
    GetPornhwaDbSeriesReviewsQuery,
    GetPornhwaDbSeriesReviewsQueryVariables,
    RatePornhwaDbSeriesMutation,
    RatePornhwaDbSeriesMutationVariables,
    SetPornhwaDbSeriesFavoriteMutation,
    SetPornhwaDbSeriesFavoriteMutationVariables,
} from '@/features/duskreader/opinion/Opinion.types.ts';

export const GET_PORNHWADB_SERIES_OPINION: TypedDocumentNode<
    GetPornhwaDbSeriesOpinionQuery,
    GetPornhwaDbSeriesOpinionQueryVariables
> = gql`
    query GET_PORNHWADB_SERIES_OPINION($mangaId: Int!) {
        pornhwaDbSeriesOpinion(mangaId: $mangaId) {
            status
            missingPermission
            isInLibrary
            libraryStatus
            rating
            isRatingPending
            isFavorite
            canChange
        }
    }
`;

export const GET_PORNHWADB_SERIES_REVIEWS: TypedDocumentNode<
    GetPornhwaDbSeriesReviewsQuery,
    GetPornhwaDbSeriesReviewsQueryVariables
> = gql`
    query GET_PORNHWADB_SERIES_REVIEWS($mangaId: Int!, $page: Int!) {
        pornhwaDbSeriesReviews(mangaId: $mangaId, page: $page) {
            status
            page
            hasMore
            reviews {
                id
                text
                userName
                userRating
                createdAt
            }
        }
    }
`;

export const RATE_PORNHWADB_SERIES: TypedDocumentNode<
    RatePornhwaDbSeriesMutation,
    RatePornhwaDbSeriesMutationVariables
> = gql`
    mutation RATE_PORNHWADB_SERIES($mangaId: Int!, $rating: Float) {
        ratePornhwaDbSeries(input: { mangaId: $mangaId, rating: $rating }) {
            status
            missingPermission
            rating
            isRatingPending
        }
    }
`;

export const SET_PORNHWADB_SERIES_FAVORITE: TypedDocumentNode<
    SetPornhwaDbSeriesFavoriteMutation,
    SetPornhwaDbSeriesFavoriteMutationVariables
> = gql`
    mutation SET_PORNHWADB_SERIES_FAVORITE($mangaId: Int!, $isFavorite: Boolean!) {
        setPornhwaDbSeriesFavorite(input: { mangaId: $mangaId, isFavorite: $isFavorite }) {
            status
            missingPermission
            isFavorite
        }
    }
`;

export const ADD_PORNHWADB_SERIES_TO_LIBRARY: TypedDocumentNode<
    AddPornhwaDbSeriesToLibraryMutation,
    AddPornhwaDbSeriesToLibraryMutationVariables
> = gql`
    mutation ADD_PORNHWADB_SERIES_TO_LIBRARY($mangaId: Int!, $status: PornhwaDbLibraryStatus!) {
        addPornhwaDbSeriesToLibrary(input: { mangaId: $mangaId, status: $status }) {
            status
            missingPermission
            libraryStatus
        }
    }
`;
