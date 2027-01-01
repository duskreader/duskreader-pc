/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Tests for the logic of the Statistics page, with made-up data.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
    DEFAULT_KIND,
    DEFAULT_PERIOD,
    getBarPercent,
    getEmptyReason,
    getLibrarySearch,
    getPeriodStarts,
    getRows,
    parseKind,
    parsePeriod,
} from '../../suwayomi-webui/src/features/duskreader/statistics/Statistics.logic.ts';

const highlights = (extra: Partial<Parameters<typeof getRows>[0]> = {}) => ({
    chapterCount: 7,
    tags: [
        { name: 'Drama', chapterCount: 6 },
        { name: 'Slice of Life', chapterCount: 3 },
        { name: 'Mystery', chapterCount: 1 },
    ],
    artists: [{ name: 'Owen Hart', chapterCount: 4 }],
    characters: [
        {
            mangaId: 3,
            mangaTitle: 'Moonlit Workshop',
            characterId: '1001',
            name: 'Mira Vale',
            image: 'https://example.invalid/1001.png',
            chapterCount: 5,
        },
        { mangaId: 4, mangaTitle: 'Harbor Lights', characterId: '1101', name: 'Ned Harlow', chapterCount: 2 },
    ],
    ...extra,
});

describe('periods and lists from the address', () => {
    test('known values are kept', () => {
        assert.equal(parsePeriod('month'), 'month');
        assert.equal(parsePeriod('year'), 'year');
        assert.equal(parseKind('characters'), 'characters');
        assert.equal(parseKind('artists'), 'artists');
    });

    test('anything else is all time and tags, like the Android app opens', () => {
        assert.equal(DEFAULT_PERIOD, 'allTime');
        assert.equal(DEFAULT_KIND, 'tags');
        assert.equal(parsePeriod(null), 'allTime');
        assert.equal(parsePeriod('week'), 'allTime');
        assert.equal(parseKind(undefined), 'tags');
        assert.equal(parseKind('CHARACTERS'), 'tags');
    });
});

describe('getPeriodStarts', () => {
    test('the month and year start at local midnight on their first day, in seconds', () => {
        const starts = getPeriodStarts(new Date(2026, 4, 10, 12, 30));
        assert.equal(starts.monthStart, new Date(2026, 4, 1).getTime() / 1000);
        assert.equal(starts.yearStart, new Date(2026, 0, 1).getTime() / 1000);
    });

    test('the first moment of a month belongs to it, the last moment of the month before does not', () => {
        assert.equal(getPeriodStarts(new Date(2026, 4, 1, 0, 0, 0)).monthStart, new Date(2026, 4, 1).getTime() / 1000);
        assert.equal(
            getPeriodStarts(new Date(2026, 3, 30, 23, 59, 59)).monthStart,
            new Date(2026, 3, 1).getTime() / 1000,
        );
    });

    test('in January the month and the year start together', () => {
        const starts = getPeriodStarts(new Date(2027, 0, 1, 9));
        assert.equal(starts.monthStart, starts.yearStart);
        assert.ok(Number.isInteger(starts.monthStart));
    });
});

describe('getBarPercent', () => {
    test('is relative to the row with the most chapters', () => {
        assert.equal(getBarPercent(6, 6), 100);
        assert.equal(getBarPercent(3, 6), 50);
        assert.equal(getBarPercent(1, 3), 33);
    });

    test('nothing to compare with is an empty bar', () => {
        assert.equal(getBarPercent(0, 0), 0);
        assert.equal(getBarPercent(2, 0), 0);
        assert.equal(getBarPercent(0, 5), 0);
    });
});

describe('getRows', () => {
    test('tags keep the server order with bars', () => {
        assert.deepEqual(getRows(highlights(), 'tags'), [
            { key: 'Drama', name: 'Drama', chapterCount: 6, percent: 100 },
            { key: 'Slice of Life', name: 'Slice of Life', chapterCount: 3, percent: 50 },
            { key: 'Mystery', name: 'Mystery', chapterCount: 1, percent: 17 },
        ]);
    });

    test('artists come from their own list', () => {
        assert.deepEqual(
            getRows(highlights(), 'artists').map((row) => row.name),
            ['Owen Hart'],
        );
    });

    test('characters show their series and open it', () => {
        const [mira, ned] = getRows(highlights(), 'characters');
        assert.deepEqual(mira, {
            key: '3-1001',
            name: 'Mira Vale',
            detail: 'Moonlit Workshop',
            chapterCount: 5,
            percent: 100,
            mangaId: 3,
            image: 'https://example.invalid/1001.png',
        });
        assert.equal(ned.image, null);
        assert.equal(ned.percent, 40);
    });

    test('the same character id in two series gives two rows with their own keys', () => {
        const twice = highlights({
            characters: [
                { mangaId: 1, mangaTitle: 'A', characterId: '9', name: 'Same', chapterCount: 2 },
                { mangaId: 2, mangaTitle: 'B', characterId: '9', name: 'Same', chapterCount: 2 },
            ],
        });
        assert.deepEqual(
            getRows(twice, 'characters').map((row) => row.key),
            ['1-9', '2-9'],
        );
    });
});

describe('getEmptyReason', () => {
    test('nothing read in the period', () => {
        const nothing = highlights({ chapterCount: 0, tags: [], artists: [], characters: [] });
        assert.equal(getEmptyReason(nothing, 'tags'), 'nothingRead');
        assert.equal(getEmptyReason(nothing, 'characters'), 'nothingRead');
    });

    test('chapters read, but none with characters', () => {
        const noCharacters = highlights({ characters: [] });
        assert.equal(getEmptyReason(noCharacters, 'characters'), 'noData');
        assert.equal(getEmptyReason(noCharacters, 'tags'), null);
    });
});

test('a tag or artist searches the library for its name', () => {
    assert.equal(getLibrarySearch(' Slice of Life '), 'Slice of Life');
});
