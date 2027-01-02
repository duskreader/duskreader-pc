/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Hand-written types for the PornhwaDB part of the server's GraphQL API. They are kept here instead of in the
// generated files, so that updates from Suwayomi never touch them. Long ids arrive as strings.

export type PornhwaDbSeriesStatus = 'NO_API_KEY' | 'KEY_REJECTED' | 'NO_MATCH' | 'MATCHED' | 'OFFLINE' | 'RATE_LIMITED';

export type SetPornhwaDbApiKeyResult = 'CONNECTED' | 'REJECTED' | 'UNCHECKED' | 'REMOVED';

export type PornhwaDbCharacter = {
    id: string;
    name: string;
    image?: string | null;
    role?: string | null;
    description?: string | null;
};

export type PornhwaDbScene = {
    id: string;
    chapterStart: number;
    chapterEnd?: number | null;
    description?: string | null;
    tags: string[];
    characterIds: string[];
};

export type PornhwaDbSeriesDetails = {
    seriesId: string;
    slug: string;
    title: string;
    url: string;
    /** The page with the series' images, null when there is none */
    galleryUrl?: string | null;
    /** epoch milliseconds */
    fetchedAt: string;
    characters: PornhwaDbCharacter[];
    scenes: PornhwaDbScene[];
};

export type PornhwaDbSeriesPayload = {
    status: PornhwaDbSeriesStatus;
    details?: PornhwaDbSeriesDetails | null;
    /** Whether the details are an older stored copy, shown because PornhwaDB is offline or limiting requests */
    isCached: boolean;
};

export type PornhwaDbSearchResult = {
    id: string;
    title: string;
    coverUrl?: string | null;
    creators: string[];
};

export type GetPornhwaDbSettingsQuery = {
    pornhwaDbSettings: { __typename?: 'PornhwaDbSettings'; hasApiKey: boolean };
};

export type GetPornhwaDbSeriesQuery = {
    pornhwaDbSeries: PornhwaDbSeriesPayload;
};

export type GetPornhwaDbSeriesQueryVariables = {
    mangaId: number;
    refresh?: boolean;
};

export type SearchPornhwaDbSeriesQuery = {
    searchPornhwaDbSeries: PornhwaDbSearchResult[];
};

export type SearchPornhwaDbSeriesQueryVariables = {
    query: string;
};

export type SetPornhwaDbApiKeyMutation = {
    setPornhwaDbApiKey: { result: SetPornhwaDbApiKeyResult; hasApiKey: boolean };
};

export type SetPornhwaDbApiKeyMutationVariables = {
    apiKey: string;
};

export type LinkPornhwaDbSeriesMutation = {
    linkPornhwaDbSeries: PornhwaDbSeriesPayload;
};

export type LinkPornhwaDbSeriesMutationVariables = {
    mangaId: number;
    seriesId: string;
};

export type RemovePornhwaDbMatchMutation = {
    removePornhwaDbMatch: PornhwaDbSeriesPayload;
};

export type RemovePornhwaDbMatchMutationVariables = {
    mangaId: number;
};
