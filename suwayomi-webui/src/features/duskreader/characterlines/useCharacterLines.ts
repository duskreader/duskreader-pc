/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { useMemo } from 'react';
import type { CharacterColor, SceneSegment } from '@/features/duskreader/characterlines/CharacterLines.logic.ts';
import {
    countLanes,
    getChapterListRows,
    getCharacterColors,
    getLaneWidth,
    getLinesWidth,
    getSceneSegments,
} from '@/features/duskreader/characterlines/CharacterLines.logic.ts';
import { usePornhwaDbSeries } from '@/features/pornhwadb/PornhwaDb.requests.ts';
import type { PornhwaDbCharacter, PornhwaDbScene } from '@/features/pornhwadb/PornhwaDb.types.ts';

export type CharacterLineSegment = SceneSegment<PornhwaDbScene, PornhwaDbCharacter>;

/** The character lines next to a chapter list, by row key. */
export type CharacterLines = {
    width: number;
    laneWidth: number;
    colors: Map<string, CharacterColor>;
    /** The segments of a chapter's row, and of the "Missing chapters" separator next to it */
    getChapterSegments: (chapterId: number) => CharacterLineSegment[];
    getGapSegments: (chapterId: number) => CharacterLineSegment[];
};

const NO_SEGMENTS: CharacterLineSegment[] = [];

/** The lines are a button, so a single one still has to be easy to hit. */
const MIN_BUTTON_WIDTH = 28;

/**
 * Lays out the lines of the PornhwaDB scenes next to the chapters the list shows, or null when the series has no
 * matched scenes with characters (then the list looks as in Suwayomi).
 */
export const useCharacterLines = <Chapter extends { id: number; chapterNumber: number }>(
    mangaId: number,
    chapters: readonly Chapter[],
    hasGapBefore: (index: number) => boolean,
    isSortDesc: boolean,
): CharacterLines | null => {
    const { data } = usePornhwaDbSeries(mangaId);
    const details = data?.pornhwaDbSeries.details;

    return useMemo(() => {
        if (!details?.scenes.length || !details.characters.length) {
            return null;
        }

        const rows = getChapterListRows(chapters, hasGapBefore, isSortDesc);
        const segments = getSceneSegments(
            rows.map(({ chapter }) => (chapter ? chapter.chapterNumber : null)),
            details.scenes,
            details.characters,
        );
        const byKey = new Map(rows.map((row, index) => [row.key, segments[index]]));
        const laneCount = Math.max(0, ...segments.map(countLanes));
        if (!laneCount) {
            return null;
        }

        return {
            width: Math.max(MIN_BUTTON_WIDTH, getLinesWidth(laneCount)),
            laneWidth: getLaneWidth(laneCount),
            colors: getCharacterColors(details.characters),
            getChapterSegments: (chapterId) => byKey.get(`chapter-${chapterId}`) ?? NO_SEGMENTS,
            getGapSegments: (chapterId) => byKey.get(`gap-${chapterId}`) ?? NO_SEGMENTS,
        };
    }, [details, chapters, hasGapBefore, isSortDesc]);
};
