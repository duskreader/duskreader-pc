/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Feature 12: the pure logic of the upload page. No imports on purpose, so the tests in tests/webui can run it with
// Node's built-in test runner.
//
// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.feature.librarysync.LibrarySyncScreen TitleItem and Review, LibrarySyncViewModel toggleCategory and
// setAllCategories).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

/** The server's PornhwaDbUploadPhase. */
export type UploadPhase = 'IDLE' | 'FINDING' | 'REVIEW' | 'UPLOADING' | 'DONE' | 'FAILED' | 'STOPPED';

/** The server's PornhwaDbUploadChoice, in the order the Android app shows them. */
export const UPLOAD_CHOICES = ['COMPLETED', 'READ_SO_FAR', 'NONE'] as const;
export type UploadChoice = (typeof UPLOAD_CHOICES)[number];

export const isUploadChoice = (value: string): value is UploadChoice =>
    (UPLOAD_CHOICES as readonly string[]).includes(value);

/** While these run on the server, the page asks for the progress about once a second. */
export const isRunningPhase = (phase: UploadPhase): boolean => phase === 'FINDING' || phase === 'UPLOADING';

export const POLL_INTERVAL_MS = 1000;

/** From 0 to 100 for a progress bar; 0 while the total isn't known yet. */
export const getProgressPercent = (current: number, total: number): number => {
    if (total <= 0) {
        return 0;
    }

    return Math.min(100, Math.max(0, Math.round((current / total) * 100)));
};

export type TitleProgressSummary =
    /** PornhwaDB is already there; only completing it can be sent */
    | { kind: 'upToDate'; chapter: number | null }
    /** the series is in the PornhwaDB library at an earlier chapter */
    | { kind: 'change'; from: number; to: number }
    /** the series isn't in the PornhwaDB library yet, or has no chapter there */
    | { kind: 'new'; read: number; last: number };

/** What the line under a series says, like the Android app: "Up to date at chapter 3", "Chapter 1 → 2", "New • 5 of 20". */
export const getTitleProgressSummary = (title: {
    readSoFar: unknown | null;
    remoteChapter: number | null;
    readChapter: number;
    lastChapter: number;
}): TitleProgressSummary => {
    if (title.readSoFar === null) {
        return { kind: 'upToDate', chapter: title.remoteChapter };
    }

    if (title.remoteChapter !== null) {
        return { kind: 'change', from: title.remoteChapter, to: title.readChapter };
    }

    return { kind: 'new', read: title.readChapter, last: title.lastChapter };
};

/** The choice every series has, or null when they differ (or there are none), for the "All entries" buttons. */
export const getCommonChoice = (titles: readonly { choice: UploadChoice }[]): UploadChoice | null => {
    const first = titles[0]?.choice;
    if (!first) {
        return null;
    }

    return titles.every((title) => title.choice === first) ? first : null;
};

/** How many changes an upload sends with these choices. */
export const countUploads = (titles: readonly { choice: UploadChoice; choices: readonly UploadChoice[] }[]): number =>
    titles.filter((title) => title.choice !== 'NONE' && title.choices.includes(title.choice)).length;

/** The categories left out after the user ticks ([include] true) or unticks one of them. */
export const toggleExcludedCategory = (excluded: readonly number[], categoryId: number, include: boolean): number[] => {
    const rest = excluded.filter((id) => id !== categoryId);
    return include ? rest : [...rest, categoryId].sort((a, b) => a - b);
};

/** The categories left out after "All categories" is ticked (none) or unticked (all listed). */
export const setAllCategoriesExcluded = (categoryIds: readonly number[], include: boolean): number[] =>
    include ? [] : [...new Set(categoryIds)].sort((a, b) => a - b);

/** The categories left out, read from the list the server gives. */
export const getExcludedCategoryIds = (categories: readonly { id: number; isIncluded: boolean }[]): number[] =>
    categories
        .filter((category) => !category.isIncluded)
        .map((category) => category.id)
        .sort((a, b) => a - b);

/** "All categories" is ticked when every category is, and shows a dash when only some are. */
export const getAllCategoriesState = (
    categories: readonly { isIncluded: boolean }[],
): { checked: boolean; indeterminate: boolean } => {
    const included = categories.filter((category) => category.isIncluded).length;
    return {
        checked: categories.length > 0 && included === categories.length,
        indeterminate: included > 0 && included < categories.length,
    };
};

/** The pause is worth showing only while it lasts; null once the time has passed or there is none. */
export const getRemainingPause = (pausedUntil: string | number | null | undefined, now: number): number | null => {
    if (pausedUntil === null || pausedUntil === undefined) {
        return null;
    }

    const until = Number(pausedUntil);
    if (!Number.isFinite(until) || until <= now) {
        return null;
    }

    return until - now;
};

/** The first title of a library entry, for the search field of "Find series": without bracketed notes, like the server's matching. */
export const getSearchTitle = (title: string): string => {
    const withoutNotes = title
        .replaceAll(/\s*[([{【][^)\]}】]*[)\]}】]\s*/g, ' ')
        .replaceAll(/\s+/g, ' ')
        .trim();

    return withoutNotes || title.trim();
};
