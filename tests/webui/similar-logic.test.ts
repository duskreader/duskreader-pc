/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Feature 8: tests for the logic of similar series, with made-up data.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
    getSimilarReason,
    getSimilarTarget,
    joinNotes,
} from '../../suwayomi-webui/src/features/duskreader/similar/Similar.logic.ts';

const similar = (overrides: Partial<Parameters<typeof getSimilarReason>[0]> = {}) => ({
    title: 'Harbor Lights',
    sharedTags: 0,
    hasSharedAuthor: false,
    hasSharedArtist: false,
    libraryMangaId: null,
    ...overrides,
});

describe('what a similar series has in common', () => {
    test('the same author comes before the same artist, like the Android app', () => {
        assert.deepEqual(getSimilarReason(similar({ hasSharedAuthor: true, hasSharedArtist: true, sharedTags: 3 })), {
            creator: 'author',
            sharedTags: 3,
        });
        assert.deepEqual(getSimilarReason(similar({ hasSharedArtist: true })), { creator: 'artist', sharedTags: 0 });
        assert.deepEqual(getSimilarReason(similar({ sharedTags: 1 })), { creator: null, sharedTags: 1 });
    });

    test('odd tag counts are read as none', () => {
        assert.equal(getSimilarReason(similar({ sharedTags: -2 })).sharedTags, 0);
        assert.equal(getSimilarReason(similar({ sharedTags: 2.7 })).sharedTags, 2);
    });

    test('notes are joined with a dot, leaving out empty ones', () => {
        assert.equal(joinNotes(['Same author', '3 shared tags']), 'Same author • 3 shared tags');
        assert.equal(joinNotes([null, '1 shared tag', undefined, false, '']), '1 shared tag');
        assert.equal(joinNotes([null, null]), '');
    });
});

describe('where a similar series leads', () => {
    test('its entry when it is in the library', () => {
        assert.deepEqual(getSimilarTarget(similar({ libraryMangaId: 12 })), { kind: 'library', mangaId: 12 });
        assert.deepEqual(getSimilarTarget(similar({ libraryMangaId: 0 })), { kind: 'library', mangaId: 0 });
    });

    test('a search for its title otherwise', () => {
        assert.deepEqual(getSimilarTarget(similar()), { kind: 'search', query: 'Harbor Lights' });
        assert.deepEqual(getSimilarTarget(similar({ libraryMangaId: undefined, title: 'Clocktower Lanes' })), {
            kind: 'search',
            query: 'Clocktower Lanes',
        });
    });
});
