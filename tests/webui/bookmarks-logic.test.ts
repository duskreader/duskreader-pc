/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Tests for the bookmark logic of the web interface, with made-up data.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
    getBookmarkGroup,
    getBookmarkTypeIds,
    getImagesOf,
    getItemChapterNumbers,
    getNotesOf,
    getTypeName,
    isSameChapter,
    isTypeNameTaken,
    normalizeChapterNumber,
    searchBookmarkGroups,
    sortBookmarkGroups,
    toggleTypeId,
} from '../../suwayomi-webui/src/features/duskreader/saved/Bookmarks.logic.ts';

const chapter = (id: number, chapterNumber: number, extra: Partial<{ isRead: boolean; isBookmarked: boolean; lastReadAt: string }> = {}) => ({
    id,
    name: `Chapter ${chapterNumber}`,
    chapterNumber,
    sourceOrder: id,
    isRead: false,
    isBookmarked: false,
    lastReadAt: '0',
    ...extra,
});

const moonlit = {
    mangaId: 1,
    title: 'Moonlit Workshop',
    chapters: [chapter(1, 1, { isRead: true, lastReadAt: '500' }), chapter(2, 2, { isBookmarked: true }), chapter(3, 3), chapter(4, 7.099999904632568)],
    bookmarks: [
        { mangaId: 1, chapterNumber: 1, sceneId: '0', typeIds: [1] },
        { mangaId: 1, chapterNumber: 3, sceneId: '2002', typeIds: [1, 5] },
        { mangaId: 1, chapterNumber: 7.1, sceneId: '0', typeIds: [5] },
        { mangaId: 1, chapterNumber: 9, sceneId: '2099', typeIds: [5] },
    ],
    details: {
        characters: [
            { id: '1001', name: 'Mira Vale' },
            { id: '1002', name: 'Tobin Ash' },
        ],
        scenes: [
            { id: '2002', chapterStart: 3, chapterEnd: 5, description: 'The storm over the workshop', tags: ['storm'], characterIds: ['1001', '1002'] },
        ],
    },
};

const harbor = {
    mangaId: 2,
    title: 'harbor Lights',
    chapters: [chapter(10, 1, { lastReadAt: '900' })],
    bookmarks: [{ mangaId: 2, chapterNumber: 1, sceneId: '0', typeIds: [1] }],
    details: null,
};

describe('bookmark basics', () => {
    test('chapter numbers are compared to four decimals, like 32-bit floats from Suwayomi', () => {
        assert.equal(normalizeChapterNumber(7.099999904632568), 7.1);
        assert.ok(isSameChapter(7.1, 7.099999904632568));
        assert.ok(!isSameChapter(7.1, 7.2));
    });

    test('types of a target, toggling and names', () => {
        assert.deepEqual(getBookmarkTypeIds(moonlit.bookmarks, { mangaId: 1, chapterNumber: 7.099999904632568, sceneId: '0' }), [5]);
        assert.deepEqual(getBookmarkTypeIds(moonlit.bookmarks, { mangaId: 1, chapterNumber: 3, sceneId: '0' }), []);
        assert.deepEqual(toggleTypeId([1, 5], 5), [1]);
        assert.deepEqual(toggleTypeId([1], 5), [1, 5]);
        assert.equal(getTypeName({ id: 1, name: '', isFavorite: true }, 'Favorite'), 'Favorite');
        assert.equal(getTypeName({ id: 5, name: 'Funny', isFavorite: false }, 'Favorite'), 'Funny');
        assert.ok(isTypeNameTaken([{ id: 5, name: 'Funny', isFavorite: false }], ' funny '));
        assert.ok(!isTypeNameTaken([{ id: 1, name: '', isFavorite: true }], ''));
    });
});

describe('getBookmarkGroup', () => {
    const group = getBookmarkGroup(moonlit);

    test('lists typed bookmarks and chapters only bookmarked in Suwayomi, newest chapter first', () => {
        assert.deepEqual(
            group.items.map((item) => `${item.target.chapterNumber}/${item.target.sceneId}/${item.typeIds.join('+')}`),
            ['9/2099/5', '7.1/0/5', '3/2002/1+5', '2/0/', '1/0/1'],
        );
    });

    test('scenes carry their description and characters; chapters the source lacks have none', () => {
        const scene = group.items.find((item) => item.target.sceneId === '2002');
        assert.equal(scene?.scene?.description, 'The storm over the workshop');
        assert.deepEqual(scene?.characters.map((c) => c.name), ['Mira Vale', 'Tobin Ash']);
        assert.deepEqual(scene?.chapters.map((c) => c.id), [3]);
        assert.deepEqual(group.items[0].chapters, []);
        assert.equal(group.items[0].scene, null);
    });

    test('read state and last read time', () => {
        assert.equal(group.items.find((item) => item.target.chapterNumber === 1)?.isRead, true);
        assert.equal(group.lastReadAt, 500);
    });
});

describe('search, filters and sorting', () => {
    const groups = [getBookmarkGroup(moonlit), getBookmarkGroup(harbor)];

    test('the search matches titles, chapter names, characters, tags and descriptions', () => {
        assert.deepEqual(searchBookmarkGroups(groups, 'HARBOR', { kind: 'all' }).map((g) => g.title), ['harbor Lights']);
        const tobin = searchBookmarkGroups(groups, 'tobin', { kind: 'all' });
        assert.deepEqual(tobin.map((g) => g.items.map((i) => i.target.sceneId)), [['2002']]);
        assert.equal(searchBookmarkGroups(groups, 'storm', { kind: 'all' })[0].items.length, 1);
        assert.equal(searchBookmarkGroups(groups, 'chapter 2', { kind: 'all' })[0].items[0].target.chapterNumber, 2);
        assert.deepEqual(searchBookmarkGroups(groups, 'nothing like this', { kind: 'all' }), []);
    });

    test('filters by type and unread', () => {
        const funny = searchBookmarkGroups(groups, '', { kind: 'type', typeId: 5 });
        assert.deepEqual(funny.map((g) => g.items.length), [3]);
        const unread = searchBookmarkGroups(groups, '', { kind: 'unread' });
        assert.ok(unread[0].items.every((item) => !item.isRead));
        assert.equal(unread[0].items.length, 4);
    });

    test('sorts by last read, title and count', () => {
        assert.deepEqual(sortBookmarkGroups(groups, 'lastRead').map((g) => g.mangaId), [2, 1]);
        assert.deepEqual(sortBookmarkGroups(groups, 'title').map((g) => g.mangaId), [2, 1]);
        assert.deepEqual(sortBookmarkGroups(groups, 'count').map((g) => g.mangaId), [1, 2]);
    });
});

describe('notes and images', () => {
    const withMemory = {
        ...moonlit,
        chapters: [...moonlit.chapters, chapter(5, 4), chapter(6, 5), chapter(7, 11)],
        notes: [
            { chapterNumber: 4, text: 'Reread the storm' },
            { chapterNumber: 11, text: 'Only a note here' },
        ],
        images: [{ chapterNumber: 3 }, { chapterNumber: 5 }, { chapterNumber: 12 }],
    };
    const group = getBookmarkGroup(withMemory);

    test('a scene covers the chapters from its first to its last', () => {
        assert.deepEqual(getItemChapterNumbers(3, { chapterStart: 3, chapterEnd: 5 }, withMemory.chapters), [3, 4, 5]);
        // the first chapter counts even when the source doesn't have it
        assert.deepEqual(getItemChapterNumbers(6, { chapterStart: 6, chapterEnd: 6 }, withMemory.chapters), [6]);
        assert.deepEqual(getItemChapterNumbers(7.099999904632568, null, withMemory.chapters), [7.1]);
        assert.deepEqual(getNotesOf(withMemory.notes, [3, 4, 5]), ['Reread the storm']);
        assert.equal(getImagesOf(withMemory.images, [3, 4, 5]).length, 2);
    });

    test('items carry the notes and image count of their chapters', () => {
        const scene = group.items.find((item) => item.target.sceneId === '2002');
        assert.deepEqual(scene?.notes, ['Reread the storm']);
        assert.equal(scene?.imageCount, 2);
        assert.equal(scene?.isBookmarked, true);
    });

    test('chapters with only a note or image are items, but not bookmarked', () => {
        const only = group.items.filter((item) => !item.isBookmarked).map((item) => item.target.chapterNumber);
        assert.deepEqual(only, [12, 11, 5, 4, 3]);
    });

    test('they are listed only when searched for or with the notes filter, like the Android app', () => {
        const listed = (query: string, filter: Parameters<typeof searchBookmarkGroups>[2]) =>
            searchBookmarkGroups([group], query, filter).flatMap((g) => g.items.map((i) => i.target.chapterNumber));
        assert.ok(!listed('', { kind: 'all' }).includes(11));
        assert.deepEqual(listed('only a note', { kind: 'all' }), [11]);
        assert.deepEqual(listed('', { kind: 'notes' }), [11, 4, 3]);
        // the scene over chapters 3-5 is found by the note on chapter 4
        assert.deepEqual(listed('reread the storm', { kind: 'all' }), [4, 3]);
    });
});
