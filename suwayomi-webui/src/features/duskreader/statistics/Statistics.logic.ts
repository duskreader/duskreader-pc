/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.domain.stats.interactor.GetReadingHighlights, eu.kanade.presentation.more.stats.components.Highlights).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

// Pure logic of the Statistics page, without imports so tests/webui can run it with node --test. The counting itself
// happens on the server (ReadingStatistics.kt); this file only works out the periods and what a row shows.

export type StatisticsPeriod = 'month' | 'year' | 'allTime';

export type StatisticsKind = 'tags' | 'characters' | 'artists';

export const STATISTICS_PERIODS: readonly StatisticsPeriod[] = ['month', 'year', 'allTime'];

export const STATISTICS_KINDS: readonly StatisticsKind[] = ['tags', 'characters', 'artists'];

/** As on Android, the page opens on all time. */
export const DEFAULT_PERIOD: StatisticsPeriod = 'allTime';

export const DEFAULT_KIND: StatisticsKind = 'tags';

type NamedCount = { name: string; chapterCount: number };

type CharacterCount = {
    mangaId: number;
    mangaTitle: string;
    characterId: string;
    name: string;
    image?: string | null;
    chapterCount: number;
};

type Highlights = {
    chapterCount: number;
    tags: NamedCount[];
    artists: NamedCount[];
    characters: CharacterCount[];
};

/** What one row of the list shows. */
export type StatisticsRow = {
    key: string;
    name: string;
    /** the series of a character */
    detail?: string;
    chapterCount: number;
    /** 0 to 100, how long the bar is next to the row with the most chapters */
    percent: number;
    /** the series a character row opens */
    mangaId?: number;
    image?: string | null;
};

export const parsePeriod = (value: string | null | undefined): StatisticsPeriod =>
    STATISTICS_PERIODS.find((period) => period === value) ?? DEFAULT_PERIOD;

export const parseKind = (value: string | null | undefined): StatisticsKind =>
    STATISTICS_KINDS.find((kind) => kind === value) ?? DEFAULT_KIND;

/**
 * The starts of the current month and year in the browser's time zone, in seconds since the epoch, for the server,
 * which doesn't know the user's time zone. Like the Android app, a month starts at midnight on its first day.
 */
export const getPeriodStarts = (now: Date): { monthStart: number; yearStart: number } => ({
    monthStart: Math.floor(new Date(now.getFullYear(), now.getMonth(), 1).getTime() / 1000),
    yearStart: Math.floor(new Date(now.getFullYear(), 0, 1).getTime() / 1000),
});

/** The length of a row's bar, as on Android: relative to the row with the most chapters. */
export const getBarPercent = (chapterCount: number, highestCount: number): number => {
    if (highestCount <= 0 || chapterCount <= 0) {
        return 0;
    }
    return Math.min(100, Math.round((chapterCount / highestCount) * 100));
};

/** The rows of one list, in the server's order (most chapters first). */
export const getRows = (highlights: Highlights, kind: StatisticsKind): StatisticsRow[] => {
    if (kind === 'characters') {
        const highest = Math.max(0, ...highlights.characters.map((character) => character.chapterCount));
        return highlights.characters.map((character) => ({
            key: `${character.mangaId}-${character.characterId}`,
            name: character.name,
            detail: character.mangaTitle,
            chapterCount: character.chapterCount,
            percent: getBarPercent(character.chapterCount, highest),
            mangaId: character.mangaId,
            image: character.image ?? null,
        }));
    }
    const names = kind === 'tags' ? highlights.tags : highlights.artists;
    const highest = Math.max(0, ...names.map((name) => name.chapterCount));
    return names.map((name) => ({
        key: name.name,
        name: name.name,
        chapterCount: name.chapterCount,
        percent: getBarPercent(name.chapterCount, highest),
    }));
};

/**
 * Why a list is empty: nothing was read in the period, or what was read has no tags, characters or artists.
 * Null when it has rows.
 */
export const getEmptyReason = (highlights: Highlights, kind: StatisticsKind): 'nothingRead' | 'noData' | null => {
    if (!highlights.chapterCount) {
        return 'nothingRead';
    }
    const lists = { tags: highlights.tags, characters: highlights.characters, artists: highlights.artists };
    return lists[kind].length ? null : 'noData';
};

/**
 * What a tag or artist row searches the library for. Android searches with Mihon's `genre:"…"` syntax, which
 * Suwayomi's library search doesn't have; its plain search already looks in genres, artists and authors.
 */
export const getLibrarySearch = (name: string): string => name.trim();
