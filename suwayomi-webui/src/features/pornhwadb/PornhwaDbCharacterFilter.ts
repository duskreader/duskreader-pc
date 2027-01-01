/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { useSyncExternalStore } from 'react';
import type { PornhwaDbChapterRange } from '@/features/pornhwadb/PornhwaDb.logic.ts';
import { filterChaptersByRanges } from '@/features/pornhwadb/PornhwaDb.logic.ts';

/** The character picked on a series page, shared between the PornhwaDB section and the chapter list. */
export type PornhwaDbCharacterFilterState = {
    characterId: string;
    name: string;
    ranges: PornhwaDbChapterRange[];
};

const filters = new Map<number, PornhwaDbCharacterFilterState>();
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((listener) => listener());

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

export class PornhwaDbCharacterFilter {
    static get(mangaId: number): PornhwaDbCharacterFilterState | null {
        return filters.get(mangaId) ?? null;
    }

    static set(mangaId: number, filter: PornhwaDbCharacterFilterState): void {
        filters.set(mangaId, filter);
        notify();
    }

    static clear(mangaId: number): void {
        if (!filters.has(mangaId)) {
            return;
        }

        filters.delete(mangaId);
        notify();
    }
}

export const usePornhwaDbCharacterFilter = (mangaId: number): PornhwaDbCharacterFilterState | null =>
    useSyncExternalStore(subscribe, () => PornhwaDbCharacterFilter.get(mangaId));

/** The chapters of the picked character, or all chapters when none is picked. */
export const applyPornhwaDbCharacterFilter = <Chapter extends { chapterNumber: number }>(
    chapters: Chapter[],
    filter: PornhwaDbCharacterFilterState | null,
): Chapter[] => (filter ? filterChaptersByRanges(chapters, filter.ranges) : chapters);
