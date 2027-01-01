/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Tests for the logic of the Android backup import, with made-up counts.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
    getImagesFolderProblem,
    getImportOutcome,
    getImportRows,
    isAbsolutePath,
    isBackupFileName,
    isSameFolder,
    needsAttention,
    takeNames,
} from '../../suwayomi-webui/src/features/duskreader/backupimport/BackupImport.logic.ts';
import type { ImportCounts } from '../../suwayomi-webui/src/features/duskreader/backupimport/BackupImport.logic.ts';

const NONE: ImportCounts = {
    entries: 0,
    entriesMatched: 0,
    entriesSkipped: 0,
    bookmarkTypesAdded: 0,
    bookmarkTypesSkipped: 0,
    bookmarksAdded: 0,
    bookmarksAlreadyThere: 0,
    bookmarksSkipped: 0,
    notesAdded: 0,
    notesAlreadyThere: 0,
    notesKept: 0,
    imagesAdded: 0,
    imagesAlreadyThere: 0,
    imagesMissing: 0,
    imagesRefused: 0,
    collectionsAdded: 0,
    collectionsSkipped: 0,
    collectionItemsAdded: 0,
    collectionItemsAlreadyThere: 0,
    collectionItemsSkipped: 0,
    seriesMatchesAdded: 0,
    seriesMatchesKept: 0,
};

const FIRST_IMPORT: ImportCounts = {
    ...NONE,
    entries: 3,
    entriesMatched: 2,
    entriesSkipped: 1,
    bookmarkTypesAdded: 2,
    bookmarksAdded: 3,
    notesAdded: 2,
    imagesAdded: 2,
    imagesMissing: 1,
    collectionsAdded: 1,
    collectionItemsAdded: 2,
    collectionItemsSkipped: 2,
    seriesMatchesAdded: 1,
};

const SECOND_IMPORT: ImportCounts = {
    ...NONE,
    entries: 3,
    entriesMatched: 2,
    entriesSkipped: 1,
    bookmarksAlreadyThere: 3,
    notesAlreadyThere: 2,
    imagesAlreadyThere: 2,
    imagesMissing: 1,
    collectionItemsAlreadyThere: 2,
    collectionItemsSkipped: 2,
    seriesMatchesKept: 1,
};

describe('summary rows', () => {
    test('one row per kind, without counts of 0', () => {
        assert.deepEqual(getImportRows(FIRST_IMPORT), [
            {
                kind: 'series',
                parts: [
                    { key: 'found', count: 2 },
                    { key: 'notFound', count: 1 },
                ],
            },
            { kind: 'bookmarkTypes', parts: [{ key: 'added', count: 2 }] },
            { kind: 'bookmarks', parts: [{ key: 'added', count: 3 }] },
            { kind: 'notes', parts: [{ key: 'added', count: 2 }] },
            {
                kind: 'images',
                parts: [
                    { key: 'added', count: 2 },
                    { key: 'missing', count: 1 },
                ],
            },
            { kind: 'collections', parts: [{ key: 'added', count: 1 }] },
            {
                kind: 'collectionItems',
                parts: [
                    { key: 'added', count: 2 },
                    { key: 'skipped', count: 2 },
                ],
            },
            { kind: 'seriesMatches', parts: [{ key: 'added', count: 1 }] },
        ]);
    });

    test('a second import says what was there already', () => {
        const rows = getImportRows(SECOND_IMPORT);
        assert.deepEqual(
            rows.map((row) => row.kind),
            ['series', 'bookmarks', 'notes', 'images', 'collectionItems', 'seriesMatches'],
        );
        assert.deepEqual(rows.find((row) => row.kind === 'notes')?.parts, [{ key: 'alreadyThere', count: 2 }]);
        assert.deepEqual(rows.find((row) => row.kind === 'seriesMatches')?.parts, [{ key: 'kept', count: 1 }]);
    });

    test('notes kept and images refused have their own parts', () => {
        const rows = getImportRows({ ...NONE, notesKept: 1, imagesRefused: 4, bookmarkTypesSkipped: 1 });
        assert.deepEqual(rows, [
            { kind: 'bookmarkTypes', parts: [{ key: 'skipped', count: 1 }] },
            { kind: 'notes', parts: [{ key: 'kept', count: 1 }] },
            { kind: 'images', parts: [{ key: 'refused', count: 4 }] },
        ]);
    });
});

describe('outcome', () => {
    test('imported, nothing new, or nothing from Duskreader at all', () => {
        assert.equal(getImportOutcome(FIRST_IMPORT), 'imported');
        assert.equal(getImportOutcome(SECOND_IMPORT), 'nothingNew');
        assert.equal(getImportOutcome(NONE), 'empty');
        // only a type is new
        assert.equal(getImportOutcome({ ...SECOND_IMPORT, bookmarkTypesAdded: 1 }), 'imported');
    });

    test('series not on the server and images that could not be used need the user', () => {
        assert.equal(needsAttention(FIRST_IMPORT), true);
        assert.equal(needsAttention({ ...FIRST_IMPORT, entriesSkipped: 0, imagesMissing: 0 }), false);
        assert.equal(needsAttention({ ...NONE, imagesRefused: 1 }), true);
    });
});

describe('files and folders', () => {
    test('backup file names of Duskreader for Android and Suwayomi', () => {
        assert.equal(isBackupFileName('eu.duskreader_2026-12-31_10-00.tachibk'), true);
        assert.equal(isBackupFileName('Suwayomi_2026-12-31.PROTO.GZ'), true);
        assert.equal(isBackupFileName('backup.json'), false);
        assert.equal(isBackupFileName('images.zip'), false);
        assert.equal(isBackupFileName('tachibk'), false);
    });

    test('absolute paths on Windows, macOS and Linux', () => {
        assert.equal(isAbsolutePath('D:\\Duskreader\\images'), true);
        assert.equal(isAbsolutePath('d:/Duskreader/images'), true);
        assert.equal(isAbsolutePath('\\\\nas\\share\\images'), true);
        assert.equal(isAbsolutePath('/home/reader/images'), true);
        assert.equal(isAbsolutePath('  /srv/images  '), true);
        assert.equal(isAbsolutePath('images'), false);
        assert.equal(isAbsolutePath('D:images'), false);
        assert.equal(isAbsolutePath('~/images'), false);
        assert.equal(isAbsolutePath('\\\\nas'), false);
    });

    test('an empty folder means the default one; a relative one is refused before it is sent', () => {
        assert.equal(getImagesFolderProblem(''), null);
        assert.equal(getImagesFolderProblem('   '), null);
        assert.equal(getImagesFolderProblem('/srv/images'), null);
        assert.equal(getImagesFolderProblem('images'), 'notAbsolute');
    });

    test('the same folder ignoring a slash at the end and, on Windows, case', () => {
        assert.equal(isSameFolder('/srv/images/', '/srv/images'), true);
        assert.equal(isSameFolder('/srv/Images', '/srv/images'), false);
        assert.equal(isSameFolder('D:\\Duskreader\\Images\\', 'd:/duskreader/images'), true);
        assert.equal(isSameFolder(' /srv/images ', '/srv/images'), true);
        assert.equal(isSameFolder('/srv/images2', '/srv/images'), false);
    });

    test('long lists of names are cut, counting what the server left out too', () => {
        assert.deepEqual(takeNames(['a', 'b', 'c'], 2), { shown: ['a', 'b'], more: 1 });
        assert.deepEqual(takeNames(['a', 'b'], 20, 150), { shown: ['a', 'b'], more: 148 });
        assert.deepEqual(takeNames([], 20), { shown: [], more: 0 });
    });
});
