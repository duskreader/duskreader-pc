/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// The GraphQL shapes of "Update from inside the app" (duskreader/graphql/DuskreaderUpdateTypes.kt). Longs come as
// strings, like everywhere in Suwayomi's API.

export type DuskreaderUpdateState =
    | 'IDLE'
    | 'CHECKING'
    | 'UP_TO_DATE'
    | 'AVAILABLE'
    | 'DOWNLOADING'
    | 'VERIFYING'
    | 'READY'
    | 'INSTALLING'
    | 'FAILED';

export type DuskreaderUpdateProblem =
    | 'OFFLINE'
    | 'RATE_LIMITED'
    | 'NO_WINDOWS_FILE'
    | 'NO_CHECKSUM'
    | 'DOWNLOAD_FAILED'
    | 'TOO_LARGE'
    | 'CHECKSUM_MISMATCH'
    | 'BAD_PACKAGE'
    | 'INSTALL_FAILED';

export type DuskreaderInstallBlock = 'NOT_WINDOWS' | 'NOT_PACKAGED' | 'DATA_INSIDE_APP_FOLDER';

export interface DuskreaderRelease {
    version: string;
    name: string;
    notes: string;
    url: string;
    publishedAt: string | null;
    assetName: string | null;
    assetSize: string | null;
}

export interface DuskreaderUpdateResult {
    fromVersion: string;
    toVersion: string;
    status: 'done' | 'rolled-back' | 'failed' | string;
    message: string | null;
    finishedAt: string | null;
}

export interface DuskreaderUpdateStatus {
    canUpdate: boolean;
    currentVersion: string;
    autoCheck: boolean;
    state: DuskreaderUpdateState;
    problem: DuskreaderUpdateProblem | null;
    lastCheckedAt: string | null;
    retryAt: string | null;
    release: DuskreaderRelease | null;
    newerReleases: DuskreaderRelease[];
    downloadVersion: string | null;
    downloadedBytes: string;
    totalBytes: string | null;
    installBlockedBy: DuskreaderInstallBlock | null;
    skippedVersion: string | null;
    lastInstall: DuskreaderUpdateResult | null;
    releasesPage: string;
}
