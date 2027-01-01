/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { useQuery } from '@apollo/client/react';
import { requestManager } from '@/lib/requests/RequestManager.ts';
import { GET_DUSKREADER_READING_STATISTICS } from '@/features/duskreader/statistics/Statistics.gql.ts';

// Suwayomi's own Apollo client, so authentication and the server address work as everywhere else
const getClient = () => requestManager.graphQLClient.client;

/**
 * @param monthStart the start of the current month in the user's time zone, in seconds since the epoch
 * @param yearStart the start of the current year, likewise
 */
export const useReadingStatistics = (monthStart: number, yearStart: number) =>
    useQuery(GET_DUSKREADER_READING_STATISTICS, {
        client: getClient(),
        variables: { monthStart: String(monthStart), yearStart: String(yearStart) },
        // what was read changes all the time, so the stored copy is shown first and then updated
        fetchPolicy: 'cache-and-network',
        nextFetchPolicy: 'cache-first',
    });
