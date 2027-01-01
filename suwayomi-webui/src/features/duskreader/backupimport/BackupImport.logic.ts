/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Pure logic of the Android backup import, without imports, so tests/webui can run it with node --test.

/** The counts of an import, as the server sends them (see BackupImport.types.ts). */
export type ImportCounts = {
    entries: number;
    entriesMatched: number;
    entriesSkipped: number;
    bookmarkTypesAdded: number;
    bookmarkTypesSkipped: number;
    bookmarksAdded: number;
    bookmarksAlreadyThere: number;
    bookmarksSkipped: number;
    notesAdded: number;
    notesAlreadyThere: number;
    notesKept: number;
    imagesAdded: number;
    imagesAlreadyThere: number;
    imagesMissing: number;
    imagesRefused: number;
    collectionsAdded: number;
    collectionsSkipped: number;
    collectionItemsAdded: number;
    collectionItemsAlreadyThere: number;
    collectionItemsSkipped: number;
    seriesMatchesAdded: number;
    seriesMatchesKept: number;
};

export type ImportRowKind =
    | 'series'
    | 'bookmarkTypes'
    | 'bookmarks'
    | 'notes'
    | 'images'
    | 'collections'
    | 'collectionItems'
    | 'seriesMatches';

/**
 * - added: new on the PC
 * - alreadyThere: the same was there already
 * - found / notFound: series of the backup that are, or aren't, on the server
 * - skipped: not imported (a name the PC doesn't accept, or nothing it can belong to)
 * - kept: something else was there already and stays as it is
 * - missing: an image whose file isn't in the images folder
 * - refused: an image whose name or file the server doesn't accept
 */
export type ImportPartKey =
    | 'added'
    | 'alreadyThere'
    | 'found'
    | 'notFound'
    | 'skipped'
    | 'kept'
    | 'missing'
    | 'refused';

export type ImportRow = { kind: ImportRowKind; parts: { key: ImportPartKey; count: number }[] };

const row = (kind: ImportRowKind, parts: [ImportPartKey, number][]): ImportRow => ({
    kind,
    parts: parts.filter(([, count]) => count > 0).map(([key, count]) => ({ key, count })),
});

/** One row for each kind of data the import touched, leaving out counts of 0 and rows with nothing in them. */
export const getImportRows = (counts: ImportCounts): ImportRow[] =>
    [
        row('series', [
            ['found', counts.entriesMatched],
            ['notFound', counts.entriesSkipped],
        ]),
        row('bookmarkTypes', [
            ['added', counts.bookmarkTypesAdded],
            ['skipped', counts.bookmarkTypesSkipped],
        ]),
        row('bookmarks', [
            ['added', counts.bookmarksAdded],
            ['alreadyThere', counts.bookmarksAlreadyThere],
            ['skipped', counts.bookmarksSkipped],
        ]),
        row('notes', [
            ['added', counts.notesAdded],
            ['alreadyThere', counts.notesAlreadyThere],
            ['kept', counts.notesKept],
        ]),
        row('images', [
            ['added', counts.imagesAdded],
            ['alreadyThere', counts.imagesAlreadyThere],
            ['missing', counts.imagesMissing],
            ['refused', counts.imagesRefused],
        ]),
        row('collections', [
            ['added', counts.collectionsAdded],
            ['skipped', counts.collectionsSkipped],
        ]),
        row('collectionItems', [
            ['added', counts.collectionItemsAdded],
            ['alreadyThere', counts.collectionItemsAlreadyThere],
            ['skipped', counts.collectionItemsSkipped],
        ]),
        row('seriesMatches', [
            ['added', counts.seriesMatchesAdded],
            ['kept', counts.seriesMatchesKept],
        ]),
    ].filter((r) => r.parts.length > 0);

/**
 * - empty: the backup has nothing from Duskreader (no entry with saved data, no types beyond the favourite, no
 *   collections), for example a Mihon backup or one made without chapters
 * - nothingNew: everything was there already
 * - imported: something was added
 */
export type ImportOutcome = 'empty' | 'nothingNew' | 'imported';

export const getImportOutcome = (counts: ImportCounts): ImportOutcome => {
    const added =
        counts.bookmarkTypesAdded +
        counts.bookmarksAdded +
        counts.notesAdded +
        counts.imagesAdded +
        counts.collectionsAdded +
        counts.collectionItemsAdded +
        counts.seriesMatchesAdded;
    if (added > 0) {
        return 'imported';
    }
    return getImportRows(counts).length === 0 ? 'empty' : 'nothingNew';
};

/** Whether something needs the user: series not on the server, or images that couldn't be used. */
export const needsAttention = (counts: ImportCounts): boolean =>
    counts.entriesSkipped > 0 || counts.imagesMissing > 0 || counts.imagesRefused > 0;

/** The file names Duskreader for Android and Suwayomi give their backups. */
export const isBackupFileName = (name: string): boolean => /\.(tachibk|proto\.gz)$/i.test(name.trim());

/** An absolute path on Windows (C:\…, \\server\share), macOS or Linux (/…). */
export const isAbsolutePath = (path: string): boolean => /^(\/|[A-Za-z]:[\\/]|\\\\[^\\]+\\[^\\]+)/.test(path.trim());

/**
 * What is wrong with a folder typed by the user, before it is sent: nothing for an empty one (the default folder) or an
 * absolute path; the server checks that it exists.
 */
export const getImagesFolderProblem = (path: string): 'notAbsolute' | null =>
    path.trim() === '' || isAbsolutePath(path) ? null : 'notAbsolute';

const cleanFolder = (path: string): string => {
    const trimmed = path.trim().replace(/[\\/]+$/, '');
    return /^[A-Za-z]:/.test(trimmed) ? trimmed.toLowerCase().replaceAll('/', '\\') : trimmed;
};

/** The same folder, ignoring spaces around it, a slash at the end and, on Windows, case. */
export const isSameFolder = (a: string, b: string): boolean => cleanFolder(a) === cleanFolder(b);

/** The first [max] names, and how many more there are. */
export const takeNames = (names: string[], max: number, total = names.length): { shown: string[]; more: number } => {
    const shown = names.slice(0, Math.max(0, max));
    return { shown, more: Math.max(0, total - shown.length) };
};
