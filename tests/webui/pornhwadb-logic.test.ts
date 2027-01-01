/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Tests for the pure logic of the web interface's PornhwaDB feature, with made-up data.
// Run from the repository root with Node.js 22.18 or newer (which runs TypeScript directly):
//     node --test "tests/webui/*.test.ts"

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
    countCharacterScenes,
    findSceneChapter,
    formatChapter,
    filterChaptersByRanges,
    formatSceneChapters,
    getCharacterChapterRanges,
    getInitials,
    getKnownSceneCharacters,
    getSceneRange,
    getSearchErrorReason,
    shortenErrorMessage,
    isChapterInRanges,
    isSingleChapterScene,
    sortScenesByChapter,
} from '../../suwayomi-webui/src/features/pornhwadb/PornhwaDb.logic.ts';

const scenes = [
    { id: '6', chapterStart: 11, chapterEnd: 12, characterIds: ['1', '3'] },
    { id: '2', chapterStart: 3, chapterEnd: 5, characterIds: ['2'] },
    { id: '4', chapterStart: 7.5, chapterEnd: null, characterIds: ['1', '99'] },
    { id: '1', chapterStart: 1, characterIds: ['1', '2'] },
    { id: '5', chapterStart: 9, chapterEnd: 9, characterIds: [] },
];

const characters = [
    { id: '1', name: 'Mira Vale' },
    { id: '2', name: 'Theo' },
    { id: '3', name: 'Old Keeper of the Lamps' },
];

const chapters = [1, 2, 3, 4, 5, 6, 7, 7.5, 8, 9, 10, 11, 12, -1].map((chapterNumber) => ({
    id: chapterNumber * 10,
    chapterNumber,
}));

describe('scene ranges', () => {
    test('a missing end means a single chapter', () => {
        assert.deepEqual(getSceneRange({ chapterStart: 7.5, chapterEnd: null }), { start: 7.5, end: 7.5 });
        assert.deepEqual(getSceneRange({ chapterStart: 4 }), { start: 4, end: 4 });
    });

    test('an end before the start is treated as the start', () => {
        assert.deepEqual(getSceneRange({ chapterStart: 6, chapterEnd: 2 }), { start: 6, end: 6 });
    });

    test('labels', () => {
        assert.equal(formatSceneChapters({ chapterStart: 3, chapterEnd: 5 }), '3–5');
        assert.equal(formatSceneChapters({ chapterStart: 7.5 }), '7.5');
        assert.equal(formatSceneChapters({ chapterStart: 9, chapterEnd: 9 }), '9');
        assert.equal(formatSceneChapters({ chapterStart: 0.1 + 0.2 }), '0.3');
        assert.equal(isSingleChapterScene({ chapterStart: 9, chapterEnd: 9 }), true);
        assert.equal(isSingleChapterScene({ chapterStart: 3, chapterEnd: 5 }), false);
    });

    test('sorting by chapter', () => {
        assert.deepEqual(
            sortScenesByChapter(scenes).map((scene) => scene.id),
            ['1', '2', '4', '5', '6'],
        );
        // the input is left as it was
        assert.equal(scenes[0].id, '6');
    });
});

describe('character filter', () => {
    test('ranges of a character', () => {
        assert.deepEqual(getCharacterChapterRanges(scenes, '1'), [
            { start: 11, end: 12 },
            { start: 7.5, end: 7.5 },
            { start: 1, end: 1 },
        ]);
        assert.deepEqual(getCharacterChapterRanges(scenes, '404'), []);
        assert.equal(countCharacterScenes(scenes, '1'), 3);
        assert.equal(countCharacterScenes(scenes, '2'), 2);
    });

    test('chapter in ranges', () => {
        const ranges = [{ start: 3, end: 5 }];
        assert.equal(isChapterInRanges(3, ranges), true);
        assert.equal(isChapterInRanges(4.5, ranges), true);
        assert.equal(isChapterInRanges(5, ranges), true);
        assert.equal(isChapterInRanges(5.5, ranges), false);
        assert.equal(isChapterInRanges(-1, [{ start: -5, end: 5 }]), false);
        assert.equal(isChapterInRanges(Number.NaN, ranges), false);
        assert.equal(isChapterInRanges(4, []), false);
    });

    test('filtering chapters keeps their order', () => {
        const mira = filterChaptersByRanges(chapters, getCharacterChapterRanges(scenes, '1'));
        assert.deepEqual(
            mira.map((chapter) => chapter.chapterNumber),
            [1, 7.5, 11, 12],
        );

        const reversed = [...chapters].reverse();
        const theo = filterChaptersByRanges(reversed, getCharacterChapterRanges(scenes, '2'));
        assert.deepEqual(
            theo.map((chapter) => chapter.chapterNumber),
            [5, 4, 3, 1],
        );
    });

    test('a character without scenes has no chapters', () => {
        assert.deepEqual(filterChaptersByRanges(chapters, getCharacterChapterRanges(scenes, '3x')), []);
    });
});

describe('scene characters', () => {
    test('unknown ids are left out', () => {
        assert.deepEqual(
            getKnownSceneCharacters(scenes[2], characters).map((character) => character.name),
            ['Mira Vale'],
        );
        assert.deepEqual(getKnownSceneCharacters(scenes[4], characters), []);
    });
});

describe('initials', () => {
    test('first and last word', () => {
        assert.equal(getInitials('Mira Vale'), 'MV');
        assert.equal(getInitials('Theo'), 'T');
        assert.equal(getInitials('  old keeper of the lamps '), 'OL');
        assert.equal(getInitials(''), '?');
        assert.equal(getInitials('Élodie Örn'), 'ÉÖ');
    });
});

describe('search errors', () => {
    test('the reason is read from the message', () => {
        assert.equal(
            getSearchErrorReason('Exception while fetching data (/searchPornhwaDbSeries) : OFFLINE'),
            'OFFLINE',
        );
        assert.equal(getSearchErrorReason('NO_API_KEY'), 'NO_API_KEY');
        assert.equal(getSearchErrorReason('something KEY_REJECTED'), 'KEY_REJECTED');
        assert.equal(getSearchErrorReason('RATE_LIMITED'), 'RATE_LIMITED');
        assert.equal(getSearchErrorReason('Failed to fetch'), 'UNKNOWN');
        assert.equal(getSearchErrorReason(undefined), 'UNKNOWN');
    });
});

describe('error messages', () => {
    test('only the first line is kept', () => {
        assert.equal(
            shortenErrorMessage('Exception while fetching data : boom\r\n\r\nsome.Exception: boom\n\tat a.b(C.kt:1)'),
            'Exception while fetching data : boom',
        );
        assert.equal(shortenErrorMessage('x'.repeat(300), 10), `${'x'.repeat(9)}…`);
        assert.equal(shortenErrorMessage(''), '');
    });
});

describe('findSceneChapter', () => {
    const chapter = (id: number, chapterNumber: number, scanlator = 'A') => ({ id, chapterNumber, scanlator });
    const chapters = [chapter(1, 1), chapter(2, 2), chapter(4, 4), chapter(5, 7.5), chapter(6, 2, 'B'), chapter(7, -1)];

    test('opens the chapter the scene starts in', () => {
        assert.deepEqual(findSceneChapter(chapters, { chapterStart: 1 }), { chapter: chapters[0], isStartChapter: true });
        assert.equal(findSceneChapter(chapters, { chapterStart: 7.5, chapterEnd: null })?.chapter.id, 5);
    });

    test('uses the first chapter the source has within the scene when the first one is missing', () => {
        assert.deepEqual(findSceneChapter(chapters, { chapterStart: 3, chapterEnd: 5 }), {
            chapter: chapters[2],
            isStartChapter: false,
        });
    });

    test('is null when the source has none of the scene\u2019s chapters', () => {
        assert.equal(findSceneChapter(chapters, { chapterStart: 5, chapterEnd: 6 }), null);
        assert.equal(findSceneChapter(chapters, { chapterStart: 9 }), null);
        assert.equal(findSceneChapter([], { chapterStart: 1 }), null);
    });

    test('prefers a chapter of a preferred scanlator, then the list order', () => {
        assert.equal(findSceneChapter(chapters, { chapterStart: 2 })?.chapter.id, 2);
        assert.equal(findSceneChapter(chapters, { chapterStart: 2 }, (c) => c.scanlator === 'B')?.chapter.id, 6);
    });

    test('tolerates decimals that went through JSON', () => {
        assert.equal(findSceneChapter([chapter(1, 7.500000000001)], { chapterStart: 7.5 })?.isStartChapter, true);
        assert.equal(formatChapter(7.5), '7.5');
        assert.equal(formatChapter(12), '12');
    });
});
