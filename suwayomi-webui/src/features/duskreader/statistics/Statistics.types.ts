/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Hand-written types for the reading statistics of the server's GraphQL API, like those of src/features/pornhwadb.
// PornhwaDB ids arrive as strings (LongString).

export type DuskreaderNamedCount = {
    name: string;
    chapterCount: number;
};

export type DuskreaderCharacterCount = {
    mangaId: number;
    mangaTitle: string;
    characterId: string;
    name: string;
    image?: string | null;
    chapterCount: number;
};

export type DuskreaderReadingHighlights = {
    chapterCount: number;
    tags: DuskreaderNamedCount[];
    artists: DuskreaderNamedCount[];
    characters: DuskreaderCharacterCount[];
};

export type DuskreaderReadingStatistics = {
    month: DuskreaderReadingHighlights;
    year: DuskreaderReadingHighlights;
    allTime: DuskreaderReadingHighlights;
};
