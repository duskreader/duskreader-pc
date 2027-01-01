/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Features 8 and 9: lets the similar series panel and the rate button find the series' PornhwaDB match by themselves,
// so they need only the manga id wherever they are shown.

import { useQuery } from '@apollo/client/react';
import { requestManager } from '@/lib/requests/RequestManager.ts';
import { GET_PORNHWADB_SERIES } from '@/features/pornhwadb/PornhwaDb.gql.ts';
import type { PornhwaDbSeriesDetails } from '@/features/pornhwadb/PornhwaDb.types.ts';

/**
 * The PornhwaDB details of the entry (series id, title, website address and more), or null while there are none (no
 * key, no match, not loaded yet). Reads what the PornhwaDB section of the series page loaded, and asks the server only
 * when nothing is there yet; it follows a new match or a refresh, since those are written to the same place.
 */
export const usePornhwaDbMatch = (mangaId: number): PornhwaDbSeriesDetails | null => {
    const { data } = useQuery(GET_PORNHWADB_SERIES, {
        client: requestManager.graphQLClient.client,
        variables: { mangaId, refresh: false },
        fetchPolicy: 'cache-first',
    });

    return data?.pornhwaDbSeries.details ?? null;
};
