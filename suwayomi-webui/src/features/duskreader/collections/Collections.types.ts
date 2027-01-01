/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Hand-written types for the collections part of the server's GraphQL API, like those of the bookmarks.

import type { BookmarkTarget } from '@/features/duskreader/saved/Saved.types.ts';

export type DuskreaderCollection = {
    id: number;
    name: string;
    /** in the user's order; can hold chapters whose bookmark was removed elsewhere, which aren't shown */
    items: BookmarkTarget[];
};

export type CollectionNameResult = 'DONE' | 'EXISTS' | 'INVALID' | 'NOT_FOUND';
