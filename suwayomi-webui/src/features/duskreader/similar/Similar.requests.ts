/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Feature 8: similar series.

import { useQuery } from '@apollo/client/react';
import { requestManager } from '@/lib/requests/RequestManager.ts';
import { GET_PORNHWADB_SIMILAR_SERIES } from '@/features/duskreader/similar/Similar.gql.ts';

/**
 * The series similar to the one the entry is matched with. Asked for again each time the similar series panel is
 * shown, so that entries added to the library since show as such, then kept while it stays open.
 */
export const usePornhwaDbSimilarSeries = (mangaId: number) =>
    useQuery(GET_PORNHWADB_SIMILAR_SERIES, {
        client: requestManager.graphQLClient.client,
        variables: { mangaId },
        fetchPolicy: 'cache-and-network',
        nextFetchPolicy: 'cache-first',
        notifyOnNetworkStatusChange: true,
    });
