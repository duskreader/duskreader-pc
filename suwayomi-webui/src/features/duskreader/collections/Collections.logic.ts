/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.feature.collections.CollectionItems, CollectionsScreen and mihon.feature.saved.SavedViewModel).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).
//
// Pure logic for collections. No imports on purpose, so the tests in tests/webui can run it with Node's built-in test
// runner; the few helpers it shares with Bookmarks.logic.ts are repeated here for that reason.

/** The longest name the server keeps. */
export const MAX_COLLECTION_NAME_LENGTH = 100;

type TargetLike = { mangaId: number; chapterNumber: number; sceneId: string };

const normalizeChapterNumber = (chapterNumber: number): number => Math.round(chapterNumber * 10_000) / 10_000;

export const isSameTarget = (a: TargetLike, b: TargetLike): boolean =>
    a.mangaId === b.mangaId &&
    a.sceneId === b.sceneId &&
    normalizeChapterNumber(a.chapterNumber) === normalizeChapterNumber(b.chapterNumber);

/** A key that tells chapters and scenes apart, for React and for lookups. */
export const getTargetKey = ({ mangaId, chapterNumber, sceneId }: TargetLike): string =>
    `${mangaId}-${normalizeChapterNumber(chapterNumber)}-${sceneId}`;

// --- Names ----------------------------------------------------------------------------------------------------------

type CollectionLike = { id: number; name: string };

export type CollectionNameProblem = 'empty' | 'tooLong' | 'taken';

/**
 * Why a name can't be used, like the server checks it: spaces around it don't count, and another collection may not
 * have it in any case. A collection's own name in another case is fine when it is renamed.
 */
export const getCollectionNameProblem = (
    collections: readonly CollectionLike[],
    name: string,
    exceptId?: number,
): CollectionNameProblem | null => {
    const trimmed = name.trim();
    if (!trimmed) {
        return 'empty';
    }
    if (trimmed.length > MAX_COLLECTION_NAME_LENGTH) {
        return 'tooLong';
    }
    const lower = trimmed.toLowerCase();
    if (collections.some((collection) => collection.id !== exceptId && collection.name.toLowerCase() === lower)) {
        return 'taken';
    }
    return null;
};

// --- Order ----------------------------------------------------------------------------------------------------------

/** The list with the element at [from] moved to [to]; the same list when either is outside it. */
export const moveTo = <T>(list: readonly T[], from: number, to: number): T[] => {
    if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) {
        return [...list];
    }
    const moved = [...list];
    const [element] = moved.splice(from, 1);
    moved.splice(to, 0, element);
    return moved;
};

/** The list with the element at [index] one place up, towards the start. */
export const moveUp = <T>(list: readonly T[], index: number): T[] => moveTo(list, index, index - 1);

/** The list with the element at [index] one place down, towards the end. */
export const moveDown = <T>(list: readonly T[], index: number): T[] => moveTo(list, index, index + 1);

/**
 * The whole new order of a collection when only some of its items are shown: the shown ones take the places that
 * shown items had, in their new order, and the hidden ones (whose bookmark was removed elsewhere) keep their places.
 */
export const mergeShownOrder = <T extends TargetLike>(
    all: readonly T[],
    shownInNewOrder: readonly TargetLike[],
): T[] => {
    const shown = shownInNewOrder
        .map((target) => all.find((item) => isSameTarget(item, target)))
        .filter((item, index, list): item is T => item !== undefined && list.indexOf(item) === index);
    let next = 0;
    return all.map((item) => (shown.some((s) => isSameTarget(s, item)) ? shown[next++] : item));
};

// --- Items ----------------------------------------------------------------------------------------------------------

type BookmarkItemLike = { target: TargetLike; isBookmarked: boolean };
type GroupLike = { mangaId: number; items: readonly BookmarkItemLike[] };

export type CollectionEntry<Group, Item> = { group: Group; item: Item };

/**
 * What a collection shows: its items that are bookmarked now, in its order, each with its series. Items whose bookmark
 * is gone, or whose series isn't in the library any more, are left out, like in the Android app.
 *
 * @param groups the bookmark groups of the Bookmarks page (getBookmarkGroup), one for each series
 */
export const getCollectionEntries = <Group extends GroupLike>(
    targets: readonly TargetLike[],
    groups: readonly Group[],
): CollectionEntry<Group, Group['items'][number]>[] => {
    const byKey = new Map<string, CollectionEntry<Group, Group['items'][number]>>();
    groups.forEach((group) =>
        group.items
            .filter((item) => item.isBookmarked)
            .forEach((item) => byKey.set(getTargetKey(item.target), { group, item })),
    );
    const seen = new Set<string>();
    return targets.flatMap((target) => {
        const key = getTargetKey(target);
        const entry = byKey.get(key);
        if (!entry || seen.has(key)) {
            return [];
        }
        seen.add(key);
        return [entry];
    });
};

/** Whether every one of [targets] is in the collection, as the menu's checkbox shows it. */
export const isInCollection = (collection: { items: readonly TargetLike[] }, targets: readonly TargetLike[]): boolean =>
    targets.length > 0 && targets.every((target) => collection.items.some((item) => isSameTarget(item, target)));
