/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { useQuery } from '@apollo/client/react';
import { requestManager } from '@/lib/requests/RequestManager.ts';
import { GET_DUSKREADER_GALLERY } from '@/features/duskreader/gallery/Gallery.gql.ts';

/**
 * All of the user's images, by entry. Adding, editing and deleting images goes through SavedRequests, which reads this
 * again while the gallery shows.
 */
export const useGallery = () =>
    useQuery(GET_DUSKREADER_GALLERY, {
        // Suwayomi's own Apollo client, so authentication and the server address work as everywhere else
        client: requestManager.graphQLClient.client,
        fetchPolicy: 'cache-and-network',
        nextFetchPolicy: 'cache-first',
    });
