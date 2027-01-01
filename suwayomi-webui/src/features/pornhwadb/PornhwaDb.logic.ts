/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Pure logic for the PornhwaDB feature. This file has no imports on purpose, so the tests in
// tests/webui can run it with Node's built-in test runner.

export type PornhwaDbChapterRange = {
    start: number;
    end: number;
};

type SceneLike = {
    chapterStart: number;
    chapterEnd?: number | null;
    characterIds: readonly string[];
};

type CharacterLike = {
    id: string;
};

/** The chapters a scene covers, with a missing or smaller end meaning the scene is in a single chapter. */
export const getSceneRange = (scene: Pick<SceneLike, 'chapterStart' | 'chapterEnd'>): PornhwaDbChapterRange => {
    const end = scene.chapterEnd ?? scene.chapterStart;

    return { start: scene.chapterStart, end: Math.max(end, scene.chapterStart) };
};

const formatChapterNumber = (chapterNumber: number): string => {
    if (Number.isInteger(chapterNumber)) {
        return chapterNumber.toString();
    }

    // avoid floating point noise like 7.499999999
    return Number(chapterNumber.toFixed(3)).toString();
};

/** "3" for a single chapter, "3–5" for several. */
export const formatSceneChapters = (scene: Pick<SceneLike, 'chapterStart' | 'chapterEnd'>): string => {
    const { start, end } = getSceneRange(scene);

    if (start === end) {
        return formatChapterNumber(start);
    }

    return `${formatChapterNumber(start)}–${formatChapterNumber(end)}`;
};

export const isSingleChapterScene = (scene: Pick<SceneLike, 'chapterStart' | 'chapterEnd'>): boolean => {
    const { start, end } = getSceneRange(scene);

    return start === end;
};

export const sortScenesByChapter = <Scene extends Pick<SceneLike, 'chapterStart' | 'chapterEnd'>>(
    scenes: readonly Scene[],
): Scene[] =>
    [...scenes].sort((a, b) => {
        const rangeA = getSceneRange(a);
        const rangeB = getSceneRange(b);

        return rangeA.start - rangeB.start || rangeA.end - rangeB.end;
    });

export const sceneHasCharacter = (scene: Pick<SceneLike, 'characterIds'>, characterId: string): boolean =>
    scene.characterIds.includes(characterId);

/** The chapter ranges of the scenes a character is in. */
export const getCharacterChapterRanges = (scenes: readonly SceneLike[], characterId: string): PornhwaDbChapterRange[] =>
    scenes.filter((scene) => sceneHasCharacter(scene, characterId)).map((scene) => getSceneRange(scene));

export const countCharacterScenes = (scenes: readonly SceneLike[], characterId: string): number =>
    scenes.filter((scene) => sceneHasCharacter(scene, characterId)).length;

/**
 * Whether a chapter number lies in one of the ranges. Chapters without a number (Suwayomi uses -1 for them) are never
 * in a range.
 */
export const isChapterInRanges = (chapterNumber: number, ranges: readonly PornhwaDbChapterRange[]): boolean => {
    if (!Number.isFinite(chapterNumber) || chapterNumber < 0) {
        return false;
    }

    return ranges.some(({ start, end }) => chapterNumber >= start && chapterNumber <= end);
};

/** The chapters that lie in one of the ranges, in their original order. */
export const filterChaptersByRanges = <Chapter extends { chapterNumber: number }>(
    chapters: readonly Chapter[],
    ranges: readonly PornhwaDbChapterRange[],
): Chapter[] => chapters.filter((chapter) => isChapterInRanges(chapter.chapterNumber, ranges));

/** The ids a scene lists that belong to known characters, so unknown ids don't show as empty chips. */
export const getKnownSceneCharacters = <Character extends CharacterLike>(
    scene: Pick<SceneLike, 'characterIds'>,
    characters: readonly Character[],
): Character[] =>
    scene.characterIds
        .map((id) => characters.find((character) => character.id === id))
        .filter((character): character is Character => character !== undefined);

/** Up to two initials for a portrait without a picture. */
export const getInitials = (name: string): string => {
    const words = name
        .trim()
        .split(/\s+/)
        .filter((word) => word.length > 0);

    if (!words.length) {
        return '?';
    }

    const first = Array.from(words[0])[0] ?? '';
    const last = words.length > 1 ? (Array.from(words[words.length - 1])[0] ?? '') : '';

    return `${first}${last}`.toUpperCase();
};

export const PORNHWADB_SEARCH_ERRORS = ['NO_API_KEY', 'KEY_REJECTED', 'RATE_LIMITED', 'OFFLINE'] as const;
export type PornhwaDbSearchError = (typeof PORNHWADB_SEARCH_ERRORS)[number] | 'UNKNOWN';

/** Maps an error message of the "Find series" search to the reason the server gave. */
export const getSearchErrorReason = (message: string | null | undefined): PornhwaDbSearchError =>
    PORNHWADB_SEARCH_ERRORS.find((reason) => !!message?.includes(reason)) ?? 'UNKNOWN';

/** The first line of an error message, without the stack trace the server appends, cut to a readable length. */
export const shortenErrorMessage = (message: string, maxLength: number = 200): string => {
    const firstLine = message.split(/\r?\n/)[0].trim();

    if (firstLine.length <= maxLength) {
        return firstLine;
    }

    return `${firstLine.slice(0, maxLength - 1)}…`;
};

/** Chapter numbers are decimals that went through JSON, so they are compared with a little room. */
const isSameChapterNumber = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6;

export type PornhwaDbSceneChapter<Chapter> = {
    chapter: Chapter;
    /** Whether it is the chapter the scene starts in; otherwise the source lacks that one and a later one is used. */
    isStartChapter: boolean;
};

/**
 * The chapter a scene opens, like the Android app: the one with the scene's first chapter number. When the source
 * doesn't have that one, the first chapter it has within the scene is used, and null means it has none of them.
 * When several chapters share the number (several scanlators), a preferred one comes first, then the list's order.
 */
export const findSceneChapter = <Chapter extends { chapterNumber: number }>(
    chapters: readonly Chapter[],
    scene: Pick<SceneLike, 'chapterStart' | 'chapterEnd'>,
    isPreferred: (chapter: Chapter) => boolean = () => true,
): PornhwaDbSceneChapter<Chapter> | null => {
    const { start, end } = getSceneRange(scene);
    const candidates = chapters.filter(
        ({ chapterNumber }) =>
            Number.isFinite(chapterNumber) &&
            chapterNumber >= 0 &&
            chapterNumber > start - 1e-6 &&
            chapterNumber < end + 1e-6,
    );
    if (!candidates.length) {
        return null;
    }

    const lowest = Math.min(...candidates.map((chapter) => chapter.chapterNumber));
    const sameNumber = candidates.filter((chapter) => isSameChapterNumber(chapter.chapterNumber, lowest));
    const chapter = sameNumber.find(isPreferred) ?? sameNumber[0];

    return { chapter, isStartChapter: isSameChapterNumber(chapter.chapterNumber, start) };
};

/** "3" or "7.5", for messages about one chapter. */
export const formatChapter = (chapterNumber: number): string => formatChapterNumber(chapterNumber);
