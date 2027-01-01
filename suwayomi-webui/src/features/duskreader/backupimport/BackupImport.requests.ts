/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { useQuery } from '@apollo/client/react';
import { requestManager } from '@/lib/requests/RequestManager.ts';
import {
    GET_DUSKREADER_IMAGES_FOLDER,
    IMPORT_DUSKREADER_BACKUP,
    SET_DUSKREADER_IMAGES_FOLDER,
} from '@/features/duskreader/backupimport/BackupImport.gql.ts';
import type {
    DuskreaderImagesFolder,
    DuskreaderImportResult,
    SetImagesFolderResult,
} from '@/features/duskreader/backupimport/BackupImport.types.ts';

// Suwayomi's own Apollo client, so authentication and the server address work as everywhere else
const getClient = () => requestManager.graphQLClient.client;

/** What an import may have added, so every page that shows it reads it again. */
const DUSKREADER_FIELDS = [
    'duskreaderBookmarkTypes',
    'duskreaderSaved',
    'duskreaderSavedEntries',
    'duskreaderGallery',
    'duskreaderCollections',
    'duskreaderReadingStatistics',
    'pornhwaDbSeries',
    'pornhwaDbSimilarSeries',
    'pornhwaDbUploadSettings',
];

/** What Suwayomi's restore may have added. */
const LIBRARY_FIELDS = ['mangas', 'manga', 'categories', 'chapters'];

const forgetImported = (libraryChanged: boolean) => {
    const { cache } = getClient();
    [...DUSKREADER_FIELDS, ...(libraryChanged ? LIBRARY_FIELDS : [])].forEach((fieldName) =>
        cache.evict({ fieldName }),
    );
    cache.gc();
};

export const useImagesFolder = () =>
    useQuery(GET_DUSKREADER_IMAGES_FOLDER, {
        client: getClient(),
        fetchPolicy: 'cache-and-network',
        nextFetchPolicy: 'cache-first',
    });

export class BackupImportRequests {
    static async setImagesFolder(
        path: string,
    ): Promise<{ result: SetImagesFolderResult; folder: DuskreaderImagesFolder }> {
        const { data } = await getClient().mutate({ mutation: SET_DUSKREADER_IMAGES_FOLDER, variables: { path } });
        if (!data) {
            throw new Error('BackupImportRequests::setImagesFolder: no data');
        }

        const { result, folder } = data.setDuskreaderImagesFolder;
        getClient().writeQuery({ query: GET_DUSKREADER_IMAGES_FOLDER, data: { duskreaderImagesFolder: folder } });
        // images of another folder may show now
        getClient().cache.evict({ fieldName: 'duskreaderSaved' });
        getClient().cache.evict({ fieldName: 'duskreaderGallery' });
        getClient().cache.gc();
        return { result, folder };
    }

    static async importBackup(backup: File, restoreLibraryFirst: boolean): Promise<DuskreaderImportResult> {
        const { data } = await getClient().mutate({
            mutation: IMPORT_DUSKREADER_BACKUP,
            variables: { backup, restoreLibraryFirst },
        });
        if (!data) {
            throw new Error('BackupImportRequests::importBackup: no data');
        }

        const { result } = data.importDuskreaderBackup;
        forgetImported(result.libraryRestore === 'RESTORED');
        return result;
    }
}
