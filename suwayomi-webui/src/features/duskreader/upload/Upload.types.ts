/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Feature 12: hand-written types for the upload part of the server's GraphQL API, like those of src/features/pornhwadb.
// PornhwaDB series ids and times in milliseconds arrive as strings (the server's LongString).

import type { PornhwaDbRequestStatus } from '@/features/duskreader/pornhwadb-status/RequestStatus.logic.ts';
import type { UploadChoice, UploadPhase } from '@/features/duskreader/upload/Upload.logic.ts';

/** The server's PornhwaDbLibraryStatus (feature 9). */
export type PornhwaDbLibraryStatus = 'READING' | 'COMPLETED' | 'PLAN_TO_READ' | 'DROPPED' | 'ON_HOLD' | 'RE_READING';

export type PornhwaDbUploadCategory = {
    id: number;
    name: string;
    isDefault: boolean;
    count: number;
    isIncluded: boolean;
};

export type PornhwaDbUploadSettings = {
    canUpload: boolean;
    hasApiKey: boolean;
    sendReadChapters: boolean;
    keepNewEntriesPrivate: boolean;
    categories: PornhwaDbUploadCategory[];
    totalCount: number;
    includedCount: number;
};

export type PornhwaDbUploadEntry = {
    mangaId: number;
    title: string;
    thumbnailUrl: string | null;
};

export type PornhwaDbUploadProgress = {
    status: PornhwaDbLibraryStatus | null;
    currentChapter: number | null;
    isPrivate: boolean;
};

export type PornhwaDbUploadSeries = {
    seriesId: string;
    seriesTitle: string;
    entries: PornhwaDbUploadEntry[];
    remoteChapter: number | null;
    readChapter: number;
    lastChapter: number;
    readSoFar: PornhwaDbUploadProgress | null;
    completed: PornhwaDbUploadProgress | null;
    choices: UploadChoice[];
    choice: UploadChoice;
};

export type PornhwaDbUploadState = {
    phase: UploadPhase;
    current: number;
    total: number;
    uploadedCount: number;
    failedCount: number;
    pausedUntil: string | null;
    status: PornhwaDbRequestStatus | null;
    missingPermission: string | null;
    isMatching: boolean;
    titles: PornhwaDbUploadSeries[];
    unmatched: PornhwaDbUploadEntry[];
    uploadCount: number;
};

export type PornhwaDbUploadPayload = {
    accepted: boolean;
    upload: PornhwaDbUploadState;
};

export type GetPornhwaDbUploadSettingsQuery = { pornhwaDbUploadSettings: PornhwaDbUploadSettings };
export type GetPornhwaDbUploadSettingsQueryVariables = Record<string, never>;

export type GetPornhwaDbUploadQuery = { pornhwaDbUpload: PornhwaDbUploadState };
export type GetPornhwaDbUploadQueryVariables = Record<string, never>;

export type SetPornhwaDbUploadSettingsMutation = {
    setPornhwaDbUploadSettings: { settings: PornhwaDbUploadSettings };
};
export type SetPornhwaDbUploadSettingsMutationVariables = {
    sendReadChapters?: boolean | null;
    keepNewEntriesPrivate?: boolean | null;
    excludedCategoryIds?: number[] | null;
};

export type StartPornhwaDbUploadMatchingMutation = { startPornhwaDbUploadMatching: PornhwaDbUploadPayload };
export type StartPornhwaDbUploadMutation = { startPornhwaDbUpload: PornhwaDbUploadPayload };
export type CancelPornhwaDbUploadMutation = { cancelPornhwaDbUpload: PornhwaDbUploadPayload };
export type ResetPornhwaDbUploadMutation = { resetPornhwaDbUpload: PornhwaDbUploadPayload };
export type NoVariables = Record<string, never>;

export type ChoosePornhwaDbUploadMutation = { choosePornhwaDbUpload: PornhwaDbUploadPayload };
export type ChoosePornhwaDbUploadMutationVariables = { seriesId: string | null; choice: UploadChoice };

export type MatchPornhwaDbUploadEntriesMutation = { matchPornhwaDbUploadEntries: PornhwaDbUploadPayload };
export type MatchPornhwaDbUploadEntriesMutationVariables = { mangaIds: number[]; seriesId: string };
