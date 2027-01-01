/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Feature 8: hand-written GraphQL document for similar series, kept out of src/lib/graphql like the other
// PornhwaDB documents.

import gql from 'graphql-tag';
import type { TypedDocumentNode } from '@apollo/client/core';
import type {
    GetPornhwaDbSimilarSeriesQuery,
    GetPornhwaDbSimilarSeriesQueryVariables,
} from '@/features/duskreader/similar/Similar.types.ts';

export const GET_PORNHWADB_SIMILAR_SERIES: TypedDocumentNode<
    GetPornhwaDbSimilarSeriesQuery,
    GetPornhwaDbSimilarSeriesQueryVariables
> = gql`
    query GET_PORNHWADB_SIMILAR_SERIES($mangaId: Int!) {
        pornhwaDbSimilarSeries(mangaId: $mangaId) {
            status
            series {
                id
                title
                coverUrl
                creators
                sharedTags
                hasSharedAuthor
                hasSharedArtist
                libraryMangaId
            }
        }
    }
`;
