/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Tests for the logic of collections, with made-up data.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
    getCollectionEntries,
    getCollectionNameProblem,
    getTargetKey,
    isInCollection,
    isSameTarget,
    MAX_COLLECTION_NAME_LENGTH,
    mergeShownOrder,
    moveDown,
    moveTo,
    moveUp,
} from '../../suwayomi-webui/src/features/duskreader/collections/Collections.logic.ts';
import { getBookmarkGroup } from '../../suwayomi-webui/src/features/duskreader/saved/Bookmarks.logic.ts';

const target = (mangaId: number, chapterNumber: number, sceneId = '0') => ({ mangaId, chapterNumber, sceneId });

describe('targets', () => {
    test('chapter numbers are compared after rounding to four decimals', () => {
        assert.ok(isSameTarget(target(1, 7.1), target(1, 7.099999904632568)));
        assert.ok(!isSameTarget(target(1, 7.1), target(1, 7.1, '2002')));
        assert.ok(!isSameTarget(target(1, 7.1), target(2, 7.1)));
        assert.equal(getTargetKey(target(1, 7.099999904632568, '2002')), '1-7.1-2002');
    });

    test('a collection has targets when all of them are in it', () => {
        const collection = { items: [target(1, 1), target(1, 3, '2002')] };
        assert.ok(isInCollection(collection, [target(1, 3, '2002')]));
        assert.ok(isInCollection(collection, [target(1, 1), target(1, 3, '2002')]));
        assert.ok(!isInCollection(collection, [target(1, 1), target(1, 2)]));
        assert.ok(!isInCollection(collection, []));
    });
});

describe('names', () => {
    const collections = [
        { id: 1, name: 'Rainy days' },
        { id: 2, name: 'Festivals' },
    ];

    test('names are unique ignoring case and spaces around them', () => {
        assert.equal(getCollectionNameProblem(collections, 'Storms'), null);
        assert.equal(getCollectionNameProblem(collections, '  rainy DAYS '), 'taken');
        assert.equal(getCollectionNameProblem(collections, '   '), 'empty');
        assert.equal(getCollectionNameProblem(collections, 'x'.repeat(MAX_COLLECTION_NAME_LENGTH + 1)), 'tooLong');
        assert.equal(getCollectionNameProblem(collections, ` ${'x'.repeat(MAX_COLLECTION_NAME_LENGTH)} `), null);
    });

    test('a collection can keep its own name in another case when renamed', () => {
        assert.equal(getCollectionNameProblem(collections, 'FESTIVALS', 2), null);
        assert.equal(getCollectionNameProblem(collections, 'rainy days', 2), 'taken');
    });
});

describe('order', () => {
    const list = ['a', 'b', 'c', 'd'];

    test('move up and down by one place, and not past the ends', () => {
        assert.deepEqual(moveUp(list, 2), ['a', 'c', 'b', 'd']);
        assert.deepEqual(moveDown(list, 2), ['a', 'b', 'd', 'c']);
        assert.deepEqual(moveUp(list, 0), list);
        assert.deepEqual(moveDown(list, 3), list);
        // the list itself is never changed
        assert.deepEqual(list, ['a', 'b', 'c', 'd']);
    });

    test('a drag moves an element to another place', () => {
        assert.deepEqual(moveTo(list, 0, 3), ['b', 'c', 'd', 'a']);
        assert.deepEqual(moveTo(list, 3, 1), ['a', 'd', 'b', 'c']);
        assert.deepEqual(moveTo(list, 1, 9), list);
        assert.deepEqual(moveTo(list, -1, 2), list);
    });

    test('hidden items keep their places when the shown ones are reordered', () => {
        const all = [target(1, 1), target(1, 2), target(2, 5), target(1, 3, '2002')];
        // chapter 2 isn't bookmarked any more, so it isn't shown
        const shownInNewOrder = [target(1, 3, '2002'), target(2, 5), target(1, 1)];
        assert.deepEqual(mergeShownOrder(all, shownInNewOrder), [
            target(1, 3, '2002'),
            target(1, 2),
            target(2, 5),
            target(1, 1),
        ]);
        // unknown targets and repeats are ignored
        assert.deepEqual(mergeShownOrder(all, [target(9, 9), target(1, 1), target(1, 1)]), all);
    });
});

describe('items', () => {
    const chapter = (id: number, chapterNumber: number, isBookmarked = false) => ({
        id,
        name: `Chapter ${chapterNumber}`,
        chapterNumber,
        sourceOrder: id,
        isRead: false,
        isBookmarked,
        lastReadAt: '0',
    });

    const moonlit = getBookmarkGroup({
        mangaId: 1,
        title: 'Moonlit Workshop',
        chapters: [chapter(1, 1), chapter(2, 2, true), chapter(3, 3), chapter(4, 4)],
        bookmarks: [
            { mangaId: 1, chapterNumber: 1, sceneId: '0', typeIds: [1] },
            { mangaId: 1, chapterNumber: 3, sceneId: '2002', typeIds: [5] },
        ],
        // chapter 4 only has a note, so it isn't bookmarked
        notes: [{ chapterNumber: 4, text: 'A note' }],
        details: {
            characters: [{ id: '1001', name: 'Mira Vale' }],
            scenes: [
                {
                    id: '2002',
                    chapterStart: 3,
                    chapterEnd: 5,
                    description: 'The storm over the workshop',
                    tags: [],
                    characterIds: ['1001'],
                },
            ],
        },
    });
    const harbor = getBookmarkGroup({
        mangaId: 2,
        title: 'Harbor Lights',
        chapters: [chapter(11, 5)],
        bookmarks: [{ mangaId: 2, chapterNumber: 5, sceneId: '0', typeIds: [1] }],
    });

    test('items keep the collection order and come with their series', () => {
        const entries = getCollectionEntries(
            [target(2, 5), target(1, 3, '2002'), target(1, 2), target(1, 1)],
            [moonlit, harbor],
        );
        assert.deepEqual(
            entries.map(({ group, item }) => [group.title, getTargetKey(item.target)]),
            [
                ['Harbor Lights', '2-5-0'],
                ['Moonlit Workshop', '1-3-2002'],
                // bookmarked only in the chapter list, without a type, still counts as bookmarked
                ['Moonlit Workshop', '1-2-0'],
                ['Moonlit Workshop', '1-1-0'],
            ],
        );
        assert.deepEqual(entries[1].item.characters, [{ id: '1001', name: 'Mira Vale' }]);
    });

    test('items whose bookmark or series is gone are left out, and repeats show once', () => {
        const entries = getCollectionEntries(
            [target(1, 4), target(1, 9), target(3, 1), target(1, 1), target(1, 1.00001)],
            [moonlit, harbor],
        );
        assert.deepEqual(
            entries.map(({ item }) => getTargetKey(item.target)),
            ['1-1-0'],
        );
    });
});
