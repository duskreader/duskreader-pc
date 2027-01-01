/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Hand-written GraphQL documents for the import of an Android Duskreader backup, kept out of src/lib/graphql like those
// of src/features/pornhwadb.

import gql from 'graphql-tag';
import type { TypedDocumentNode } from '@apollo/client/core';
import type {
    GetDuskreaderImagesFolderQuery,
    ImportDuskreaderBackupMutation,
    SetDuskreaderImagesFolderMutation,
} from '@/features/duskreader/backupimport/BackupImport.types.ts';

const IMAGES_FOLDER_FIELDS = gql`
    fragment DUSKREADER_IMAGES_FOLDER_FIELDS on DuskreaderImagesFolder {
        path
        defaultPath
        isDefault
        exists
        isWritable
        canChange
    }
`;

export const GET_DUSKREADER_IMAGES_FOLDER: TypedDocumentNode<
    GetDuskreaderImagesFolderQuery,
    Record<string, never>
> = gql`
    ${IMAGES_FOLDER_FIELDS}

    query GET_DUSKREADER_IMAGES_FOLDER {
        duskreaderImagesFolder {
            ...DUSKREADER_IMAGES_FOLDER_FIELDS
        }
    }
`;

export const SET_DUSKREADER_IMAGES_FOLDER: TypedDocumentNode<SetDuskreaderImagesFolderMutation, { path: string }> = gql`
    ${IMAGES_FOLDER_FIELDS}

    mutation SET_DUSKREADER_IMAGES_FOLDER($path: String!) {
        setDuskreaderImagesFolder(input: { path: $path }) {
            result
            folder {
                ...DUSKREADER_IMAGES_FOLDER_FIELDS
            }
        }
    }
`;

export const IMPORT_DUSKREADER_BACKUP: TypedDocumentNode<
    ImportDuskreaderBackupMutation,
    { backup: File; restoreLibraryFirst: boolean }
> = gql`
    mutation IMPORT_DUSKREADER_BACKUP($backup: Upload!, $restoreLibraryFirst: Boolean!) {
        importDuskreaderBackup(input: { backup: $backup, restoreLibraryFirst: $restoreLibraryFirst }) {
            result {
                libraryRestore
                entries
                entriesMatched
                entriesSkipped
                skippedTitles
                bookmarkTypesAdded
                bookmarkTypesSkipped
                bookmarksAdded
                bookmarksAlreadyThere
                bookmarksSkipped
                notesAdded
                notesAlreadyThere
                notesKept
                imagesAdded
                imagesAlreadyThere
                imagesMissing
                missingImageNames
                imagesRefused
                collectionsAdded
                collectionsSkipped
                collectionItemsAdded
                collectionItemsAlreadyThere
                collectionItemsSkipped
                seriesMatchesAdded
                seriesMatchesKept
            }
        }
    }
`;
