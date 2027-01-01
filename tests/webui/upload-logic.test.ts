/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Tests for the logic of the upload page (feature 12), with made-up data.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
    countUploads,
    getAllCategoriesState,
    getCommonChoice,
    getExcludedCategoryIds,
    getProgressPercent,
    getRemainingPause,
    getSearchTitle,
    getTitleProgressSummary,
    isRunningPhase,
    isUploadChoice,
    setAllCategoriesExcluded,
    toggleExcludedCategory,
    UPLOAD_CHOICES,
} from '../../suwayomi-webui/src/features/duskreader/upload/Upload.logic.ts';

describe('phases and progress', () => {
    test('only finding and uploading are polled', () => {
        assert.deepEqual(
            ['IDLE', 'FINDING', 'REVIEW', 'UPLOADING', 'DONE', 'FAILED', 'STOPPED'].filter((phase) =>
                isRunningPhase(phase as Parameters<typeof isRunningPhase>[0]),
            ),
            ['FINDING', 'UPLOADING'],
        );
    });

    test('the progress bar stays in 0..100 and is 0 while the total is unknown', () => {
        assert.equal(getProgressPercent(0, 0), 0);
        assert.equal(getProgressPercent(1, 3), 33);
        assert.equal(getProgressPercent(3, 3), 100);
        assert.equal(getProgressPercent(5, 3), 100);
    });

    test('a pause shows only while it lasts', () => {
        assert.equal(getRemainingPause(null, 1000), null);
        assert.equal(getRemainingPause('900', 1000), null);
        assert.equal(getRemainingPause('61000', 1000), 60000);
        assert.equal(getRemainingPause('not a time', 1000), null);
    });
});

describe('titles', () => {
    test('the line under a series says what changes, like the Android app', () => {
        const reading = { status: 'READING', currentChapter: 5, isPrivate: true };
        assert.deepEqual(getTitleProgressSummary({ readSoFar: null, remoteChapter: 3, readChapter: 3, lastChapter: 4 }), {
            kind: 'upToDate',
            chapter: 3,
        });
        assert.deepEqual(getTitleProgressSummary({ readSoFar: reading, remoteChapter: 1, readChapter: 5, lastChapter: 9 }), {
            kind: 'change',
            from: 1,
            to: 5,
        });
        assert.deepEqual(getTitleProgressSummary({ readSoFar: reading, remoteChapter: null, readChapter: 5, lastChapter: 20 }), {
            kind: 'new',
            read: 5,
            last: 20,
        });
    });

    test('the buttons for all entries show a choice only when every series has it', () => {
        assert.equal(getCommonChoice([]), null);
        assert.equal(getCommonChoice([{ choice: 'NONE' }, { choice: 'NONE' }]), 'NONE');
        assert.equal(getCommonChoice([{ choice: 'NONE' }, { choice: 'COMPLETED' }]), null);
    });

    test('only choices with something to send count', () => {
        assert.equal(
            countUploads([
                { choice: 'READ_SO_FAR', choices: ['COMPLETED', 'READ_SO_FAR', 'NONE'] },
                { choice: 'NONE', choices: ['COMPLETED', 'NONE'] },
                { choice: 'COMPLETED', choices: ['COMPLETED', 'NONE'] },
            ]),
            2,
        );
    });

    test('choices are in the Android order and checked by name', () => {
        assert.deepEqual([...UPLOAD_CHOICES], ['COMPLETED', 'READ_SO_FAR', 'NONE']);
        assert.equal(isUploadChoice('READ_SO_FAR'), true);
        assert.equal(isUploadChoice('SOMETHING'), false);
    });

    test('Find series searches the title without bracketed notes', () => {
        assert.equal(getSearchTitle('Harbor Lights (Uncensored)'), 'Harbor Lights');
        assert.equal(getSearchTitle('[Complete] Moonlit Workshop'), 'Moonlit Workshop');
        assert.equal(getSearchTitle('(Only notes)'), '(Only notes)');
    });
});

describe('categories', () => {
    const categories = [
        { id: 0, isIncluded: true },
        { id: 4, isIncluded: false },
        { id: 2, isIncluded: true },
    ];

    test('ticking and unticking one category', () => {
        assert.deepEqual(getExcludedCategoryIds(categories), [4]);
        assert.deepEqual(toggleExcludedCategory([4], 2, false), [2, 4]);
        assert.deepEqual(toggleExcludedCategory([2, 4], 4, true), [2]);
        assert.deepEqual(toggleExcludedCategory([4], 4, false), [4], 'never twice');
    });

    test('all categories', () => {
        assert.deepEqual(setAllCategoriesExcluded([0, 4, 2], false), [0, 2, 4]);
        assert.deepEqual(setAllCategoriesExcluded([0, 4, 2], true), []);
        assert.deepEqual(getAllCategoriesState(categories), { checked: false, indeterminate: true });
        assert.deepEqual(getAllCategoriesState([{ isIncluded: true }]), { checked: true, indeterminate: false });
        assert.deepEqual(getAllCategoriesState([{ isIncluded: false }]), { checked: false, indeterminate: false });
        assert.deepEqual(getAllCategoriesState([]), { checked: false, indeterminate: false });
    });
});
