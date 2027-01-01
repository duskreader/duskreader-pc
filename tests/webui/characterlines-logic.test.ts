/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Tests for the layout of the coloured character lines in the chapter list, with made-up data.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
    countLanes,
    getChapterListRows,
    getCharacterColors,
    getLinesWidth,
    getSceneSegments,
} from '../../suwayomi-webui/src/features/duskreader/characterlines/CharacterLines.logic.ts';

const characters = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
const scene = (id: string, chapterStart: number, chapterEnd: number | null, characterIds: string[]) => ({
    id,
    chapterStart,
    chapterEnd,
    characterIds,
});

/** lanes of each row as "scene:lane,lane" */
const lanes = (rows: ReturnType<typeof getSceneSegments>) =>
    rows.map((row) =>
        row.map((s) => `${s.scene.id}:${s.characters.map((_, i) => s.firstLane + i).join(',')}`).join(' '),
    );

describe('getSceneSegments', () => {
    test('a scene gets a line for each character on the rows of its chapters, newest first', () => {
        const rows = getSceneSegments([3, 2, 1], [scene('s1', 1, 2, ['a', 'b'])], characters);
        assert.deepEqual(lanes(rows), ['', 's1:0,1', 's1:0,1']);
        assert.equal(rows[1][0].isTop, true);
        assert.equal(rows[1][0].isBottom, false);
        assert.equal(rows[2][0].isTop, false);
        assert.equal(rows[2][0].isBottom, true);
    });

    test('scenes that share a chapter sit next to each other and keep their lanes', () => {
        const rows = getSceneSegments(
            [1, 2, 3, 4],
            [scene('s1', 1, 3, ['a']), scene('s2', 2, 4, ['b', 'c']), scene('s3', 4, null, ['a'])],
            characters,
        );
        assert.deepEqual(lanes(rows), ['s1:0', 's1:0 s2:1,2', 's1:0 s2:1,2', 's2:1,2 s3:0']);
        assert.deepEqual(rows.map(countLanes), [1, 3, 3, 3]);
    });

    test('lines run through a gap only when the scene goes on on both sides', () => {
        const rows = getSceneSegments([5, null, 3, null, 1], [scene('s1', 3, 5, ['a']), scene('s2', 1, null, ['b'])], characters);
        assert.deepEqual(lanes(rows), ['s1:0', 's1:0', 's1:0', '', 's2:0']);
        assert.equal(rows[1][0].isTop || rows[1][0].isBottom, false);
    });

    test('unknown characters, scenes without characters and chapters without a number are left out', () => {
        const rows = getSceneSegments(
            [1, -1, 2],
            [scene('s1', 1, null, ['a', 'zzz', 'a']), scene('s2', 2, null, [])],
            characters,
        );
        assert.deepEqual(lanes(rows), ['s1:0', '', '']);
    });

    test('decimal chapters are matched', () => {
        assert.deepEqual(lanes(getSceneSegments([7.5, 7], [scene('s1', 7.5, null, ['c'])], characters)), ['s1:0', '']);
    });
});

describe('sizes and colours', () => {
    test('no lanes take no room; many lanes get narrower', () => {
        assert.equal(getLinesWidth(0), 0);
        assert.equal(getLinesWidth(2), 6 + 7 * 2 + 2);
        assert.equal(getLinesWidth(16), 6 + 56 + 2);
    });

    test('characters get the Android app\u2019s colours in order, darker in light mode', () => {
        const colors = getCharacterColors([{ id: 'x' }, { id: 'y' }]);
        assert.deepEqual(colors.get('x'), { light: '#5081CA', dark: '#5B93E6' });
        assert.equal(colors.get('y')?.dark, '#E9C53F');
        const many = getCharacterColors(Array.from({ length: 13 }, (_, i) => ({ id: String(i) })));
        assert.equal(many.get('12')?.dark, many.get('0')?.dark);
    });
});

describe('getChapterListRows', () => {
    const chapters = [{ id: 10 }, { id: 20 }];
    test('the gap row comes below the chapter when the newest come first, above it otherwise', () => {
        assert.deepEqual(
            getChapterListRows(chapters, (i) => i === 0, true).map((r) => r.key),
            ['chapter-10', 'gap-10', 'chapter-20'],
        );
        assert.deepEqual(
            getChapterListRows(chapters, (i) => i === 1, false).map((r) => r.key),
            ['chapter-10', 'gap-20', 'chapter-20'],
        );
    });
});
