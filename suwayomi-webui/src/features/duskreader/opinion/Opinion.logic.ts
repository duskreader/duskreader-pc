/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Feature 9: pure logic for ratings, favourites and reviews. No imports on purpose, so the tests in tests/webui can
// run it with Node's built-in test runner.
//
// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (eu.kanade.tachiyomi.ui.manga.SeriesOpinionViewModel, eu.kanade.presentation.manga.components.SeriesOpinionSheet).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

/** The server's PornhwaDbLibraryStatus, a reading status on PornhwaDB. */
export type PornhwaDbLibraryStatus = 'READING' | 'COMPLETED' | 'PLAN_TO_READ' | 'DROPPED' | 'ON_HOLD' | 'RE_READING';

/** The statuses offered to add a series to the PornhwaDB library before rating it, like the Android app. */
export const ADDABLE_LIBRARY_STATUSES = [
    'READING',
    'COMPLETED',
    'PLAN_TO_READ',
] as const satisfies readonly PornhwaDbLibraryStatus[];

export const MAX_RATING = 5;

/** Ratings are whole and half stars. */
export const RATING_STEP = 0.5;

/**
 * How long the stars wait after the last change before the rating is sent, so that moving through them with the
 * arrow keys sends one rating and not one for every step (PornhwaDB takes 30 changes a minute).
 */
export const RATING_SEND_DELAY_MS = 600;

export const isValidRating = (value: number): boolean =>
    Number.isFinite(value) && value >= RATING_STEP && value <= MAX_RATING && Number.isInteger(value / RATING_STEP);

/** "4.5 / 5", like the Android app. */
export const formatRating = (value: number): string => `${value.toFixed(1)} / ${MAX_RATING}`;

/** What the user thinks of the series, as the dialog shows it. */
export type Opinion = {
    isInLibrary: boolean;
    libraryStatus: PornhwaDbLibraryStatus | null;
    rating: number | null;
    isRatingPending: boolean;
    isFavorite: boolean;
};

export const toOpinion = (payload: {
    isInLibrary: boolean;
    libraryStatus?: PornhwaDbLibraryStatus | null;
    rating?: number | null;
    isRatingPending: boolean;
    isFavorite: boolean;
}): Opinion => ({
    isInLibrary: payload.isInLibrary,
    libraryStatus: payload.libraryStatus ?? null,
    rating: payload.rating ?? null,
    isRatingPending: payload.isRatingPending,
    isFavorite: payload.isFavorite,
});

/** The opinion shown while a new rating is sent; a new rating isn't known to wait for a moderator yet. */
export const previewRating = (opinion: Opinion, rating: number | null): Opinion => ({
    ...opinion,
    rating,
    isRatingPending: false,
});

export const previewFavorite = (opinion: Opinion, isFavorite: boolean): Opinion => ({ ...opinion, isFavorite });

/** The opinion after PornhwaDB took a rating. */
export const applyRatingResult = (
    opinion: Opinion,
    result: { rating?: number | null; isRatingPending: boolean },
): Opinion => ({ ...opinion, rating: result.rating ?? null, isRatingPending: result.isRatingPending });

/** The opinion after the series was added to the library; one that was there already keeps its status. */
export const applyLibraryResult = (
    opinion: Opinion,
    libraryStatus: PornhwaDbLibraryStatus | null | undefined,
): Opinion => ({
    ...opinion,
    isInLibrary: true,
    libraryStatus: libraryStatus ?? opinion.libraryStatus,
});

/** The note under the stars: how to rate when there is no rating, or that a moderator still has to accept it. */
export const getRatingNote = (opinion: Pick<Opinion, 'rating' | 'isRatingPending'>): 'hint' | 'pending' | null => {
    if (opinion.rating === null) {
        return 'hint';
    }
    return opinion.isRatingPending ? 'pending' : null;
};

/**
 * Reviews read page by page. A new review moves the others to the next page, so a page can repeat reviews already
 * shown, which are left out, like in the Android app.
 */
export type ReviewsState<Review extends { id: string }> = {
    reviews: Review[];
    /** How many pages were read; the next one is pagesRead + 1 */
    pagesRead: number;
    hasMore: boolean;
};

export const emptyReviewsState = <Review extends { id: string }>(): ReviewsState<Review> => ({
    reviews: [],
    pagesRead: 0,
    hasMore: true,
});

export const addReviewsPage = <Review extends { id: string }>(
    state: ReviewsState<Review>,
    page: { page: number; reviews: readonly Review[]; hasMore: boolean },
): ReviewsState<Review> => {
    // an answer for a page read before, or out of turn, changes nothing
    if (page.page !== state.pagesRead + 1) {
        return state;
    }

    const known = new Set(state.reviews.map((review) => review.id));
    const added = page.reviews.filter((review) => {
        if (known.has(review.id)) {
            return false;
        }
        known.add(review.id);
        return true;
    });

    return {
        reviews: [...state.reviews, ...added],
        pagesRead: page.page,
        hasMore: page.hasMore && page.reviews.length > 0,
    };
};

/** Milliseconds since the epoch of a review's date, or null when PornhwaDB gave one that can't be read. */
export const getReviewTime = (createdAt: string): number | null => {
    const time = Date.parse(createdAt);
    return Number.isNaN(time) ? null : time;
};
