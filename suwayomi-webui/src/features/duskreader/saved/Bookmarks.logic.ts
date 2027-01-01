/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.feature.saved.BookmarkGroup, SavedItem and components.SavedList).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).
//
// Pure logic for bookmarks and the Bookmarks page. No imports on purpose, so the tests in tests/webui can run it with
// Node's built-in test runner.

export const CHAPTER_SCENE_ID = '0';

/** Chapter numbers are kept to four decimals, like on the server, so 7.1 stored as a 32-bit float still matches. */
export const normalizeChapterNumber = (chapterNumber: number): number => Math.round(chapterNumber * 10_000) / 10_000;

export const isSameChapter = (a: number, b: number): boolean => normalizeChapterNumber(a) === normalizeChapterNumber(b);

type TargetLike = { mangaId: number; chapterNumber: number; sceneId: string };
type BookmarkLike = TargetLike & { typeIds: readonly number[] };

export const isSameTarget = (a: TargetLike, b: TargetLike): boolean =>
    a.mangaId === b.mangaId && a.sceneId === b.sceneId && isSameChapter(a.chapterNumber, b.chapterNumber);

/** The types a chapter or scene is bookmarked with, none when it isn't. */
export const getBookmarkTypeIds = (bookmarks: readonly BookmarkLike[], target: TargetLike): number[] => [
    ...(bookmarks.find((bookmark) => isSameTarget(bookmark, target))?.typeIds ?? []),
];

/** Adds the type, or takes it away when the bookmark has it already. */
export const toggleTypeId = (typeIds: readonly number[], typeId: number): number[] =>
    typeIds.includes(typeId) ? typeIds.filter((id) => id !== typeId) : [...typeIds, typeId];

type TypeLike = { id: number; name: string; isFavorite: boolean };

/** The name to show: the favourite has none of its own. */
export const getTypeName = (type: TypeLike, favoriteName: string): string =>
    type.isFavorite ? favoriteName : type.name;

/** Whether another type already has this name, ignoring case and spaces around it, like the server. */
export const isTypeNameTaken = (types: readonly TypeLike[], name: string): boolean =>
    types.some((type) => !type.isFavorite && type.name.trim().toLowerCase() === name.trim().toLowerCase());

// --- The Bookmarks page ---------------------------------------------------------------------------------------------

type ChapterLike = {
    id: number;
    name: string;
    chapterNumber: number;
    sourceOrder: number;
    isRead: boolean;
    isBookmarked: boolean;
    lastReadAt: string;
};

type SceneLike = {
    id: string;
    chapterStart: number;
    chapterEnd?: number | null;
    description?: string | null;
    tags: readonly string[];
    characterIds: readonly string[];
};

type CharacterLike = { id: string; name: string };

type NoteLike = { chapterNumber: number; text: string };
type ImageLike = { chapterNumber: number };

type EntryLike<Chapter extends ChapterLike> = {
    mangaId: number;
    title: string;
    chapters: readonly Chapter[];
    bookmarks: readonly BookmarkLike[];
    notes?: readonly NoteLike[];
    images?: readonly ImageLike[];
    details?: { scenes: readonly SceneLike[]; characters: readonly CharacterLike[] } | null;
};

/**
 * The chapters a chapter or scene covers, whose notes and images it shows: the chapter itself, or the source's chapters
 * from the scene's first to its last, always with the first.
 */
export const getItemChapterNumbers = (
    chapterNumber: number,
    scene: Pick<SceneLike, 'chapterStart' | 'chapterEnd'> | null,
    chapters: readonly { chapterNumber: number }[],
): number[] => {
    const first = normalizeChapterNumber(chapterNumber);
    if (!scene) {
        return [first];
    }
    const end = normalizeChapterNumber(scene.chapterEnd ?? scene.chapterStart);
    const numbers = chapters
        .map((chapter) => normalizeChapterNumber(chapter.chapterNumber))
        .filter((number) => number >= first && number <= end);
    return [...new Set([first, ...numbers])].sort((a, b) => a - b);
};

/** What the chapters keep, in the order of the chapters. */
export const getNotesOf = (notes: readonly NoteLike[], chapterNumbers: readonly number[]): string[] =>
    chapterNumbers.flatMap((number) =>
        notes.filter((note) => isSameChapter(note.chapterNumber, number)).map((note) => note.text),
    );

export const getImagesOf = <Image extends ImageLike>(
    images: readonly Image[],
    chapterNumbers: readonly number[],
): Image[] => chapterNumbers.flatMap((number) => images.filter((image) => isSameChapter(image.chapterNumber, number)));

/** A bookmarked chapter or scene as the Bookmarks page lists it. */
export type BookmarkItem<Chapter extends ChapterLike = ChapterLike> = {
    target: TargetLike;
    /** The source's chapter with the number, the preferred one first; empty when the source doesn't have it */
    chapters: Chapter[];
    scene: SceneLike | null;
    characters: CharacterLike[];
    typeIds: number[];
    /** Whether it has a type or Suwayomi's own bookmark; chapters with only a note or image don't */
    isBookmarked: boolean;
    chapterNumbers: number[];
    notes: string[];
    imageCount: number;
    isRead: boolean;
};

export type BookmarkGroup<Chapter extends ChapterLike = ChapterLike> = {
    mangaId: number;
    title: string;
    items: BookmarkItem<Chapter>[];
    /** Seconds since the epoch of the last chapter read of the entry, 0 when none was */
    lastReadAt: number;
};

/**
 * The bookmarked chapters and scenes of an entry, the newest chapter first: those with types, and chapters that only
 * have Suwayomi's own bookmark (without a type), like the Android app lists chapters with its bookmark flag.
 */
export const getBookmarkGroup = <Chapter extends ChapterLike>(entry: EntryLike<Chapter>): BookmarkGroup<Chapter> => {
    const notes = entry.notes ?? [];
    const images = entry.images ?? [];
    const chaptersWith = (chapterNumber: number) =>
        entry.chapters.filter((chapter) => isSameChapter(chapter.chapterNumber, chapterNumber));
    const createItem = (
        target: TargetLike,
        scene: SceneLike | null,
        typeIds: number[],
        isBookmarked: boolean,
    ): BookmarkItem<Chapter> => {
        const chapters = chaptersWith(target.chapterNumber);
        const chapterNumbers = getItemChapterNumbers(target.chapterNumber, scene, entry.chapters);
        return {
            target,
            chapters,
            scene,
            characters: scene
                ? scene.characterIds
                      .map((id) => entry.details?.characters.find((character) => character.id === id))
                      .filter((character): character is CharacterLike => character !== undefined)
                : [],
            typeIds,
            isBookmarked,
            chapterNumbers,
            notes: getNotesOf(notes, chapterNumbers),
            imageCount: getImagesOf(images, chapterNumbers).length,
            isRead: chapters.some((chapter) => chapter.isRead),
        };
    };
    const chapterTarget = (chapterNumber: number) => ({
        mangaId: entry.mangaId,
        chapterNumber: normalizeChapterNumber(chapterNumber),
        sceneId: CHAPTER_SCENE_ID,
    });

    const items: BookmarkItem<Chapter>[] = entry.bookmarks
        .filter((bookmark) => bookmark.typeIds.length)
        .map((bookmark) => {
            const scene =
                bookmark.sceneId === CHAPTER_SCENE_ID
                    ? null
                    : (entry.details?.scenes.find(({ id }) => id === bookmark.sceneId) ?? null);
            return createItem(
                { mangaId: entry.mangaId, chapterNumber: bookmark.chapterNumber, sceneId: bookmark.sceneId },
                scene,
                [...bookmark.typeIds],
                true,
            );
        });

    const isListed = (target: TargetLike) => items.some((item) => isSameTarget(item.target, target));

    entry.chapters
        .filter((chapter) => chapter.isBookmarked && chapter.chapterNumber >= 0)
        .forEach((chapter) => {
            const target = chapterTarget(chapter.chapterNumber);
            if (!isListed(target)) {
                items.push(createItem(target, null, [], true));
            }
        });

    // chapters that only have a note or an image, which the page shows when they are searched for
    [...notes, ...images].forEach(({ chapterNumber }) => {
        const target = chapterTarget(chapterNumber);
        if (!isListed(target)) {
            items.push(createItem(target, null, [], false));
        }
    });

    items.sort(
        (a, b) =>
            b.target.chapterNumber - a.target.chapterNumber ||
            Number(a.target.sceneId !== CHAPTER_SCENE_ID) - Number(b.target.sceneId !== CHAPTER_SCENE_ID) ||
            a.target.sceneId.localeCompare(b.target.sceneId),
    );

    return {
        mangaId: entry.mangaId,
        title: entry.title,
        items,
        lastReadAt: Math.max(0, ...entry.chapters.map((chapter) => Number(chapter.lastReadAt) || 0)),
    };
};

export type BookmarkFilter =
    | { kind: 'all' }
    | { kind: 'unread' }
    | { kind: 'notes' }
    | { kind: 'type'; typeId: number };

export type BookmarkSort = 'lastRead' | 'title' | 'count';

const itemMatchesFilter = (item: BookmarkItem, filter: BookmarkFilter): boolean => {
    switch (filter.kind) {
        case 'unread':
            return !item.isRead;
        case 'notes':
            return item.notes.length > 0;
        case 'type':
            return item.typeIds.includes(filter.typeId);
        case 'all':
        default:
            return true;
    }
};

const itemTexts = (item: BookmarkItem): string[] => [
    ...item.chapters.map((chapter) => chapter.name),
    ...item.characters.map((character) => character.name),
    ...(item.scene?.tags ?? []),
    item.scene?.description ?? '',
    ...item.notes,
];

/**
 * Keeps the groups and items that match the search and the filter. The search looks at series titles, chapter names,
 * characters, tags and scene descriptions, ignoring case. An entry whose title matches keeps all its items.
 */
export const searchBookmarkGroups = <Chapter extends ChapterLike>(
    groups: readonly BookmarkGroup<Chapter>[],
    query: string,
    filter: BookmarkFilter,
): BookmarkGroup<Chapter>[] => {
    const needle = query.trim().toLowerCase();

    return groups
        .map((group) => {
            const titleMatches = !needle || group.title.toLowerCase().includes(needle);
            // like the Android app, chapters with only a note or an image are listed when searched for, or with the
            // notes filter
            const items = group.items.filter((item) => {
                const textMatches = !!needle && itemTexts(item).some((text) => text.toLowerCase().includes(needle));
                const isShown = titleMatches && (item.isBookmarked || filter.kind === 'notes');
                return itemMatchesFilter(item, filter) && (textMatches || isShown);
            });
            return { ...group, items };
        })
        .filter((group) => group.items.length);
};

const byTitle = (a: { title: string }, b: { title: string }) =>
    a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });

export const sortBookmarkGroups = <Group extends BookmarkGroup<ChapterLike>>(
    groups: readonly Group[],
    sort: BookmarkSort,
): Group[] => {
    switch (sort) {
        case 'title':
            return [...groups].sort(byTitle);
        case 'count':
            return [...groups].sort((a, b) => b.items.length - a.items.length || byTitle(a, b));
        case 'lastRead':
        default:
            return [...groups].sort((a, b) => b.lastReadAt - a.lastReadAt || byTitle(a, b));
    }
};
