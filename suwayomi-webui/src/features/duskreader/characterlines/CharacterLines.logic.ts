/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (eu.kanade.presentation.manga.components.SceneSegment and SceneLines).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).
//
// Pure logic for the coloured character lines of the chapter list. No imports on purpose, so the tests in
// tests/webui can run it with Node's built-in test runner.

type SceneLike = {
    id: string;
    chapterStart: number;
    chapterEnd?: number | null;
    characterIds: readonly string[];
};

type CharacterLike = {
    id: string;
};

/** The part of a scene next to one row of the chapter list, with a line for each character. */
export type SceneSegment<Scene extends SceneLike = SceneLike, Character extends CharacterLike = CharacterLike> = {
    scene: Scene;
    characters: Character[];
    /** Where the first character's line is, counted from the start edge. */
    firstLane: number;
    isTop: boolean;
    isBottom: boolean;
};

const isInScene = (chapterNumber: number, scene: Pick<SceneLike, 'chapterStart' | 'chapterEnd'>): boolean => {
    const end = Math.max(scene.chapterEnd ?? scene.chapterStart, scene.chapterStart);
    return chapterNumber >= 0 && chapterNumber > scene.chapterStart - 1e-6 && chapterNumber < end + 1e-6;
};

/**
 * Lays out the scenes next to rows with [chapterNumbers], in the order they are shown, where null is a gap between
 * chapters (Suwayomi's "Missing chapters" separator). Scenes that share a chapter get lanes next to each other and
 * keep them from their first to their last row.
 */
export const getSceneSegments = <Scene extends SceneLike, Character extends CharacterLike>(
    chapterNumbers: readonly (number | null)[],
    scenes: readonly Scene[],
    characters: readonly Character[],
): SceneSegment<Scene, Character>[][] => {
    const charactersById = new Map(characters.map((character) => [character.id, character]));
    const segments: SceneSegment<Scene, Character>[][] = chapterNumbers.map(() => []);

    [...scenes]
        .sort((a, b) => a.chapterStart - b.chapterStart)
        .forEach((scene) => {
            const sceneCharacters = [...new Set(scene.characterIds)]
                .map((id) => charactersById.get(id))
                .filter((character): character is Character => character !== undefined);
            const chapterRows = chapterNumbers
                .map((chapterNumber, row) => (chapterNumber !== null && isInScene(chapterNumber, scene) ? row : -1))
                .filter((row) => row !== -1);
            if (!sceneCharacters.length || !chapterRows.length) {
                return;
            }

            const chapterRowSet = new Set(chapterRows);
            const gapRows = chapterNumbers
                .map((chapterNumber, row) =>
                    chapterNumber === null && chapterRowSet.has(row - 1) && chapterRowSet.has(row + 1) ? row : -1,
                )
                .filter((row) => row !== -1);
            const rows = new Set([...chapterRows, ...gapRows]);
            const takenLanes = new Set<number>();
            rows.forEach((row) =>
                segments[row].forEach((segment) =>
                    segment.characters.forEach((_, index) => takenLanes.add(segment.firstLane + index)),
                ),
            );
            let firstLane = 0;
            while (sceneCharacters.some((_, index) => takenLanes.has(firstLane + index))) {
                firstLane += 1;
            }

            [...rows]
                .sort((a, b) => a - b)
                .forEach((row) => {
                    segments[row].push({
                        scene,
                        characters: sceneCharacters,
                        firstLane,
                        isTop: !rows.has(row - 1),
                        isBottom: !rows.has(row + 1),
                    });
                });
        });

    return segments;
};

/** How many lanes a row needs. */
export const countLanes = (row: readonly SceneSegment[]): number =>
    row.reduce((lanes, segment) => Math.max(lanes, segment.firstLane + segment.characters.length), 0);

export const CHARACTER_LINE_SIZES = {
    edge: 6,
    laneWidth: 7,
    laneSpacing: 2,
    maxLanesWidth: 56,
} as const;

/** The width of one lane: narrower when many lanes have to share the room. */
export const getLaneWidth = (laneCount: number): number =>
    Math.min(CHARACTER_LINE_SIZES.laneWidth, CHARACTER_LINE_SIZES.maxLanesWidth / Math.max(laneCount, 1));

/** The width the lines take next to every row, so the chapters still line up, or 0 when there are none. */
export const getLinesWidth = (laneCount: number): number =>
    laneCount ? CHARACTER_LINE_SIZES.edge + getLaneWidth(laneCount) * laneCount + CHARACTER_LINE_SIZES.laneSpacing : 0;

const CHARACTER_COLORS = [
    '#5B93E6',
    '#E9C53F',
    '#E8635A',
    '#45B787',
    '#B07BE0',
    '#EF8D3C',
    '#EC86BC',
    '#3FBCCB',
    '#A8C23F',
    '#B0836A',
    '#94A0B4',
    '#D04FC4',
] as const;

/** Bright lines fade into a light background, so they are darkened a little there. */
const LIGHT_THEME_SHADE = 0.12;

const shade = (color: string, amount: number): string => {
    const channels = [1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16));
    return `#${channels
        .map((channel) => Math.round(channel * (1 - amount)))
        .map((channel) => channel.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase()}`;
};

export type CharacterColor = { light: string; dark: string };

/** The colour of the character at [index] in the order PornhwaDB lists them, the same as the Android app. */
export const getCharacterColor = (index: number): CharacterColor => {
    const color = CHARACTER_COLORS[index % CHARACTER_COLORS.length];
    return { light: shade(color, LIGHT_THEME_SHADE), dark: color };
};

export const getCharacterColors = (characters: readonly CharacterLike[]): Map<string, CharacterColor> =>
    new Map(characters.map((character, index) => [character.id, getCharacterColor(index)]));

export type ChapterListRow<Chapter> = { key: string; chapter: Chapter } | { key: string; chapter: null };

/**
 * The rows of the chapter list in the order they are shown: each chapter, and a gap row where Suwayomi shows its
 * "Missing chapters" separator, which is below the chapter when the newest chapters come first and above it
 * otherwise.
 */
export const getChapterListRows = <Chapter extends { id: number }>(
    chapters: readonly Chapter[],
    hasGapBefore: (index: number) => boolean,
    isSortDesc: boolean,
): ChapterListRow<Chapter>[] =>
    chapters.flatMap((chapter, index) => {
        const chapterRow = { key: `chapter-${chapter.id}`, chapter };
        if (!hasGapBefore(index)) {
            return [chapterRow];
        }
        const gapRow = { key: `gap-${chapter.id}`, chapter: null };
        return isSortDesc ? [chapterRow, gapRow] : [gapRow, chapterRow];
    });
