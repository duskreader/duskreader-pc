/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Feature 8: pure logic for similar series. No imports on purpose, so the tests in tests/webui can run it with
// Node's built-in test runner.
//
// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (eu.kanade.presentation.manga.components.SimilarSeries, eu.kanade.tachiyomi.ui.manga.MangaScreen).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

type SimilarLike = {
    title: string;
    sharedTags: number;
    hasSharedAuthor: boolean;
    hasSharedArtist: boolean;
    libraryMangaId?: number | null;
};

/**
 * What a similar series has in common with the other one, like the Android app: the same author, or else the same
 * artist, and the number of shared tags (0 means none to mention).
 */
export type SimilarReason = {
    creator: 'author' | 'artist' | null;
    sharedTags: number;
};

export const getSimilarReason = (similar: SimilarLike): SimilarReason => {
    let creator: SimilarReason['creator'] = null;
    if (similar.hasSharedAuthor) {
        creator = 'author';
    } else if (similar.hasSharedArtist) {
        creator = 'artist';
    }

    return { creator, sharedTags: Math.max(0, Math.floor(similar.sharedTags)) };
};

/** Joins the notes on a similar series with " • ", leaving out empty ones. */
export const joinNotes = (notes: readonly (string | null | undefined | false)[]): string =>
    notes.filter((note): note is string => !!note).join(' • ');

/**
 * Where a similar series leads, like the Android app: its entry when it is in the library, otherwise a search of all
 * sources for its title, so it can be added.
 */
export type SimilarTarget = { kind: 'library'; mangaId: number } | { kind: 'search'; query: string };

export const getSimilarTarget = (similar: SimilarLike): SimilarTarget => {
    if (similar.libraryMangaId !== null && similar.libraryMangaId !== undefined) {
        return { kind: 'library', mangaId: similar.libraryMangaId };
    }

    return { kind: 'search', query: similar.title };
};
