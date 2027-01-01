/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { useQuery } from '@apollo/client/react';
import { requestManager } from '@/lib/requests/RequestManager.ts';
import {
    GET_PORNHWADB_SERIES,
    GET_PORNHWADB_SETTINGS,
    LINK_PORNHWADB_SERIES,
    REMOVE_PORNHWADB_MATCH,
    SEARCH_PORNHWADB_SERIES,
    SET_PORNHWADB_API_KEY,
} from '@/features/pornhwadb/PornhwaDb.gql.ts';
import type {
    PornhwaDbSearchResult,
    PornhwaDbSeriesPayload,
    SetPornhwaDbApiKeyResult,
} from '@/features/pornhwadb/PornhwaDb.types.ts';

// Uses Suwayomi's own Apollo client, so authentication, rate limiting and the server address work as everywhere else.
const getClient = () => requestManager.graphQLClient.client;

export const usePornhwaDbSettings = () =>
    useQuery(GET_PORNHWADB_SETTINGS, {
        client: getClient(),
        fetchPolicy: 'cache-and-network',
        nextFetchPolicy: 'cache-first',
    });

export const usePornhwaDbSeries = (mangaId: number) =>
    useQuery(GET_PORNHWADB_SERIES, {
        client: getClient(),
        variables: { mangaId, refresh: false },
        fetchPolicy: 'cache-and-network',
        nextFetchPolicy: 'cache-first',
        notifyOnNetworkStatusChange: true,
    });

/** Puts a new result where {@link usePornhwaDbSeries} reads it, so the series page shows it right away. */
const storeSeries = (mangaId: number, payload: PornhwaDbSeriesPayload) => {
    getClient().writeQuery({
        query: GET_PORNHWADB_SERIES,
        variables: { mangaId, refresh: false },
        data: { pornhwaDbSeries: payload },
    });
};

/** Forgets every series result, e.g. after the API key changed. */
const forgetAllSeries = () => {
    const { cache } = getClient();
    cache.evict({ id: 'ROOT_QUERY', fieldName: 'pornhwaDbSeries' });
    cache.gc();
};

export class PornhwaDbRequests {
    static async refreshSeries(mangaId: number): Promise<PornhwaDbSeriesPayload> {
        const { data } = await getClient().query({
            query: GET_PORNHWADB_SERIES,
            variables: { mangaId, refresh: true },
            fetchPolicy: 'network-only',
        });

        if (!data) {
            throw new Error('PornhwaDbRequests::refreshSeries: no data');
        }

        storeSeries(mangaId, data.pornhwaDbSeries);
        return data.pornhwaDbSeries;
    }

    static async linkSeries(mangaId: number, seriesId: string): Promise<PornhwaDbSeriesPayload> {
        const { data } = await getClient().mutate({
            mutation: LINK_PORNHWADB_SERIES,
            variables: { mangaId, seriesId },
        });

        if (!data) {
            throw new Error('PornhwaDbRequests::linkSeries: no data');
        }

        storeSeries(mangaId, data.linkPornhwaDbSeries);
        return data.linkPornhwaDbSeries;
    }

    static async removeMatch(mangaId: number): Promise<PornhwaDbSeriesPayload> {
        const { data } = await getClient().mutate({
            mutation: REMOVE_PORNHWADB_MATCH,
            variables: { mangaId },
        });

        if (!data) {
            throw new Error('PornhwaDbRequests::removeMatch: no data');
        }

        storeSeries(mangaId, data.removePornhwaDbMatch);
        return data.removePornhwaDbMatch;
    }

    static async search(query: string): Promise<PornhwaDbSearchResult[]> {
        const { data } = await getClient().query({
            query: SEARCH_PORNHWADB_SERIES,
            variables: { query },
            fetchPolicy: 'network-only',
        });

        return data?.searchPornhwaDbSeries ?? [];
    }

    /** Saves the key on the server; a blank key removes it. The key is never read back. */
    static async setApiKey(apiKey: string): Promise<{ result: SetPornhwaDbApiKeyResult; hasApiKey: boolean }> {
        const { data } = await getClient().mutate({
            mutation: SET_PORNHWADB_API_KEY,
            variables: { apiKey },
            // keeps the key out of Apollo's cache, where mutation arguments are otherwise stored
            fetchPolicy: 'no-cache',
        });

        if (!data) {
            throw new Error('PornhwaDbRequests::setApiKey: no data');
        }

        getClient().writeQuery({
            query: GET_PORNHWADB_SETTINGS,
            data: {
                pornhwaDbSettings: { __typename: 'PornhwaDbSettings', hasApiKey: data.setPornhwaDbApiKey.hasApiKey },
            },
        });
        forgetAllSeries();

        return data.setPornhwaDbApiKey;
    }
}
