/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Hand-written GraphQL documents for the reading statistics, kept out of src/lib/graphql like those of
// src/features/pornhwadb.

import gql from 'graphql-tag';
import type { TypedDocumentNode } from '@apollo/client/core';
import type { DuskreaderReadingStatistics } from '@/features/duskreader/statistics/Statistics.types.ts';

const HIGHLIGHTS_FIELDS = gql`
    fragment DUSKREADER_READING_HIGHLIGHTS_FIELDS on DuskreaderReadingHighlights {
        chapterCount
        tags {
            name
            chapterCount
        }
        artists {
            name
            chapterCount
        }
        characters {
            mangaId
            mangaTitle
            characterId
            name
            image
            chapterCount
        }
    }
`;

// The starts are LongString: seconds since the epoch, written as strings
export const GET_DUSKREADER_READING_STATISTICS: TypedDocumentNode<
    { duskreaderReadingStatistics: DuskreaderReadingStatistics },
    { monthStart: string; yearStart: string }
> = gql`
    ${HIGHLIGHTS_FIELDS}

    query GET_DUSKREADER_READING_STATISTICS($monthStart: LongString!, $yearStart: LongString!) {
        duskreaderReadingStatistics(monthStart: $monthStart, yearStart: $yearStart) {
            month {
                ...DUSKREADER_READING_HIGHLIGHTS_FIELDS
            }
            year {
                ...DUSKREADER_READING_HIGHLIGHTS_FIELDS
            }
            allTime {
                ...DUSKREADER_READING_HIGHLIGHTS_FIELDS
            }
        }
    }
`;
