/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Hand-written GraphQL documents for the PornhwaDB part of the server's API. They live here instead of in
// src/lib/graphql, because Suwayomi's code generator reads every document there.

import gql from 'graphql-tag';
import type { TypedDocumentNode } from '@apollo/client/core';
import type {
    GetPornhwaDbSeriesQuery,
    GetPornhwaDbSeriesQueryVariables,
    GetPornhwaDbSettingsQuery,
    LinkPornhwaDbSeriesMutation,
    LinkPornhwaDbSeriesMutationVariables,
    RemovePornhwaDbMatchMutation,
    RemovePornhwaDbMatchMutationVariables,
    SearchPornhwaDbSeriesQuery,
    SearchPornhwaDbSeriesQueryVariables,
    SetPornhwaDbApiKeyMutation,
    SetPornhwaDbApiKeyMutationVariables,
} from '@/features/pornhwadb/PornhwaDb.types.ts';

const PORNHWADB_SERIES_PAYLOAD_FIELDS = gql`
    fragment PORNHWADB_SERIES_PAYLOAD_FIELDS on PornhwaDbSeriesPayload {
        status
        isCached
        details {
            seriesId
            slug
            title
            url
            galleryUrl
            fetchedAt
            characters {
                id
                name
                image
                role
                description
            }
            scenes {
                id
                chapterStart
                chapterEnd
                description
                tags
                characterIds
            }
        }
    }
`;

export const GET_PORNHWADB_SETTINGS: TypedDocumentNode<GetPornhwaDbSettingsQuery, Record<string, never>> = gql`
    query GET_PORNHWADB_SETTINGS {
        pornhwaDbSettings {
            hasApiKey
        }
    }
`;

export const GET_PORNHWADB_SERIES: TypedDocumentNode<GetPornhwaDbSeriesQuery, GetPornhwaDbSeriesQueryVariables> = gql`
    ${PORNHWADB_SERIES_PAYLOAD_FIELDS}

    query GET_PORNHWADB_SERIES($mangaId: Int!, $refresh: Boolean) {
        pornhwaDbSeries(mangaId: $mangaId, refresh: $refresh) {
            ...PORNHWADB_SERIES_PAYLOAD_FIELDS
        }
    }
`;

export const SEARCH_PORNHWADB_SERIES: TypedDocumentNode<
    SearchPornhwaDbSeriesQuery,
    SearchPornhwaDbSeriesQueryVariables
> = gql`
    query SEARCH_PORNHWADB_SERIES($query: String!) {
        searchPornhwaDbSeries(query: $query) {
            id
            title
            coverUrl
            creators
        }
    }
`;

export const SET_PORNHWADB_API_KEY: TypedDocumentNode<SetPornhwaDbApiKeyMutation, SetPornhwaDbApiKeyMutationVariables> =
    gql`
        mutation SET_PORNHWADB_API_KEY($apiKey: String!) {
            setPornhwaDbApiKey(input: { apiKey: $apiKey }) {
                result
                hasApiKey
            }
        }
    `;

export const LINK_PORNHWADB_SERIES: TypedDocumentNode<
    LinkPornhwaDbSeriesMutation,
    LinkPornhwaDbSeriesMutationVariables
> = gql`
    ${PORNHWADB_SERIES_PAYLOAD_FIELDS}

    mutation LINK_PORNHWADB_SERIES($mangaId: Int!, $seriesId: LongString!) {
        linkPornhwaDbSeries(input: { mangaId: $mangaId, seriesId: $seriesId }) {
            ...PORNHWADB_SERIES_PAYLOAD_FIELDS
        }
    }
`;

export const REMOVE_PORNHWADB_MATCH: TypedDocumentNode<
    RemovePornhwaDbMatchMutation,
    RemovePornhwaDbMatchMutationVariables
> = gql`
    ${PORNHWADB_SERIES_PAYLOAD_FIELDS}

    mutation REMOVE_PORNHWADB_MATCH($mangaId: Int!) {
        removePornhwaDbMatch(input: { mangaId: $mangaId }) {
            ...PORNHWADB_SERIES_PAYLOAD_FIELDS
        }
    }
`;
