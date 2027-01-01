/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Feature 9: tests for the logic of ratings, favourites and reviews, with made-up data.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
    ADDABLE_LIBRARY_STATUSES,
    addReviewsPage,
    applyLibraryResult,
    applyRatingResult,
    emptyReviewsState,
    formatRating,
    getRatingNote,
    getReviewTime,
    isValidRating,
    previewFavorite,
    previewRating,
    toOpinion,
} from '../../suwayomi-webui/src/features/duskreader/opinion/Opinion.logic.ts';
import type { Opinion } from '../../suwayomi-webui/src/features/duskreader/opinion/Opinion.logic.ts';

const opinion: Opinion = {
    isInLibrary: true,
    libraryStatus: 'READING',
    rating: 4,
    isRatingPending: true,
    isFavorite: false,
};

const review = (id: string) => ({ id, text: `Made-up review ${id}` });

describe('ratings', () => {
    test('are whole and half stars from a half to five', () => {
        for (const value of [0.5, 1, 2.5, 4.5, 5]) {
            assert.equal(isValidRating(value), true, String(value));
        }
        for (const value of [0, 5.5, 3.25, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
            assert.equal(isValidRating(value), false, String(value));
        }
    });

    test('are written like the Android app', () => {
        assert.equal(formatRating(4.5), '4.5 / 5');
        assert.equal(formatRating(3), '3.0 / 5');
    });

    test('the note says how to rate, or that a moderator still has to accept it', () => {
        assert.equal(getRatingNote({ rating: null, isRatingPending: false }), 'hint');
        assert.equal(getRatingNote({ rating: 2, isRatingPending: true }), 'pending');
        assert.equal(getRatingNote({ rating: 2, isRatingPending: false }), null);
    });

    test('three statuses are offered to add a series before rating it', () => {
        assert.deepEqual([...ADDABLE_LIBRARY_STATUSES], ['READING', 'COMPLETED', 'PLAN_TO_READ']);
    });
});

describe('changes shown right away', () => {
    test('a new rating is shown as not waiting for a moderator', () => {
        assert.deepEqual(previewRating(opinion, 2.5), { ...opinion, rating: 2.5, isRatingPending: false });
        assert.deepEqual(previewRating(opinion, null), { ...opinion, rating: null, isRatingPending: false });
    });

    test('the answer says whether it waits for a moderator', () => {
        assert.deepEqual(applyRatingResult(opinion, { rating: 5, isRatingPending: true }), {
            ...opinion,
            rating: 5,
            isRatingPending: true,
        });
        assert.equal(applyRatingResult(opinion, { rating: null, isRatingPending: false }).rating, null);
    });

    test('the favourite and the library', () => {
        assert.equal(previewFavorite(opinion, true).isFavorite, true);
        const outside = { ...opinion, isInLibrary: false, libraryStatus: null };
        assert.deepEqual(applyLibraryResult(outside, 'PLAN_TO_READ'), {
            ...outside,
            isInLibrary: true,
            libraryStatus: 'PLAN_TO_READ',
        });
        // an unknown status from the server keeps what was there
        assert.equal(applyLibraryResult(opinion, null).libraryStatus, 'READING');
    });

    test('a payload without optional fields', () => {
        assert.deepEqual(toOpinion({ isInLibrary: false, isRatingPending: false, isFavorite: true }), {
            isInLibrary: false,
            libraryStatus: null,
            rating: null,
            isRatingPending: false,
            isFavorite: true,
        });
    });
});

describe('reviews page by page', () => {
    test('pages are added in order, leaving out reviews shown already', () => {
        let state = emptyReviewsState<ReturnType<typeof review>>();
        assert.deepEqual(state, { reviews: [], pagesRead: 0, hasMore: true });

        state = addReviewsPage(state, { page: 1, reviews: [review('5'), review('4'), review('3')], hasMore: true });
        // a new review moved review 3 to the second page
        state = addReviewsPage(state, { page: 2, reviews: [review('3'), review('2'), review('1')], hasMore: false });

        assert.deepEqual(
            state.reviews.map(({ id }) => id),
            ['5', '4', '3', '2', '1'],
        );
        assert.equal(state.pagesRead, 2);
        assert.equal(state.hasMore, false);
    });

    test('a repeated or out of turn page changes nothing', () => {
        const state = addReviewsPage(emptyReviewsState(), { page: 1, reviews: [review('9')], hasMore: true });
        assert.equal(addReviewsPage(state, { page: 1, reviews: [review('8')], hasMore: true }), state);
        assert.equal(addReviewsPage(state, { page: 3, reviews: [review('8')], hasMore: true }), state);
    });

    test('an empty page ends the reviews', () => {
        const state = addReviewsPage(emptyReviewsState(), { page: 1, reviews: [], hasMore: true });
        assert.equal(state.hasMore, false);
    });

    test('dates that can\'t be read are left out', () => {
        assert.equal(getReviewTime('2026-01-26T10:00:00Z'), Date.UTC(2026, 0, 26, 10));
        assert.equal(getReviewTime('yesterday'), null);
    });
});
