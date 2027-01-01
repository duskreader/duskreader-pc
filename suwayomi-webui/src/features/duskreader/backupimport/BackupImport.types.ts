/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

export type LibraryRestoreResult = 'NOT_ASKED' | 'RESTORED' | 'FAILED';

export type SetImagesFolderResult = 'DONE' | 'RESET' | 'NOT_ABSOLUTE' | 'NOT_FOUND' | 'NOT_A_FOLDER' | 'NOT_READABLE';

/** The folder on the server's computer that holds the images users keep for chapters. */
export type DuskreaderImagesFolder = {
    path: string;
    defaultPath: string;
    isDefault: boolean;
    exists: boolean;
    isWritable: boolean;
    /** Whether the signed-in user may choose another folder (the permission to manage the settings). */
    canChange: boolean;
};

/** What an import did; every count is of this import only. */
export type DuskreaderImportResult = {
    libraryRestore: LibraryRestoreResult;
    entries: number;
    entriesMatched: number;
    entriesSkipped: number;
    skippedTitles: string[];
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
    missingImageNames: string[];
    imagesRefused: number;
    collectionsAdded: number;
    collectionsSkipped: number;
    collectionItemsAdded: number;
    collectionItemsAlreadyThere: number;
    collectionItemsSkipped: number;
    seriesMatchesAdded: number;
    seriesMatchesKept: number;
};

export type GetDuskreaderImagesFolderQuery = { duskreaderImagesFolder: DuskreaderImagesFolder };

export type SetDuskreaderImagesFolderMutation = {
    setDuskreaderImagesFolder: { result: SetImagesFolderResult; folder: DuskreaderImagesFolder };
};

export type ImportDuskreaderBackupMutation = { importDuskreaderBackup: { result: DuskreaderImportResult } };
