/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Feature 12: hand-written GraphQL documents for the upload, kept out of src/lib/graphql like the other PornhwaDB
// documents.

import gql from 'graphql-tag';
import type { TypedDocumentNode } from '@apollo/client/core';
import type {
    CancelPornhwaDbUploadMutation,
    ChoosePornhwaDbUploadMutation,
    ChoosePornhwaDbUploadMutationVariables,
    GetPornhwaDbUploadQuery,
    GetPornhwaDbUploadQueryVariables,
    GetPornhwaDbUploadSettingsQuery,
    GetPornhwaDbUploadSettingsQueryVariables,
    MatchPornhwaDbUploadEntriesMutation,
    MatchPornhwaDbUploadEntriesMutationVariables,
    NoVariables,
    ResetPornhwaDbUploadMutation,
    SetPornhwaDbUploadSettingsMutation,
    SetPornhwaDbUploadSettingsMutationVariables,
    StartPornhwaDbUploadMatchingMutation,
    StartPornhwaDbUploadMutation,
} from '@/features/duskreader/upload/Upload.types.ts';

const SETTINGS_FIELDS = gql`
    fragment PORNHWADB_UPLOAD_SETTINGS_FIELDS on PornhwaDbUploadSettingsPayload {
        canUpload
        hasApiKey
        sendReadChapters
        keepNewEntriesPrivate
        totalCount
        includedCount
        categories {
            id
            name
            isDefault
            count
            isIncluded
        }
    }
`;

const PROGRESS_FIELDS = gql`
    fragment PORNHWADB_UPLOAD_PROGRESS_FIELDS on PornhwaDbUploadProgressNode {
        status
        currentChapter
        isPrivate
    }
`;

const STATE_FIELDS = gql`
    ${PROGRESS_FIELDS}
    fragment PORNHWADB_UPLOAD_STATE_FIELDS on PornhwaDbUploadStatePayload {
        phase
        current
        total
        uploadedCount
        failedCount
        pausedUntil
        status
        missingPermission
        isMatching
        uploadCount
        titles {
            seriesId
            seriesTitle
            remoteChapter
            readChapter
            lastChapter
            choices
            choice
            readSoFar {
                ...PORNHWADB_UPLOAD_PROGRESS_FIELDS
            }
            completed {
                ...PORNHWADB_UPLOAD_PROGRESS_FIELDS
            }
            entries {
                mangaId
                title
                thumbnailUrl
            }
        }
        unmatched {
            mangaId
            title
            thumbnailUrl
        }
    }
`;

export const GET_PORNHWADB_UPLOAD_SETTINGS: TypedDocumentNode<
    GetPornhwaDbUploadSettingsQuery,
    GetPornhwaDbUploadSettingsQueryVariables
> = gql`
    ${SETTINGS_FIELDS}
    query GET_PORNHWADB_UPLOAD_SETTINGS {
        pornhwaDbUploadSettings {
            ...PORNHWADB_UPLOAD_SETTINGS_FIELDS
        }
    }
`;

export const GET_PORNHWADB_UPLOAD: TypedDocumentNode<GetPornhwaDbUploadQuery, GetPornhwaDbUploadQueryVariables> = gql`
    ${STATE_FIELDS}
    query GET_PORNHWADB_UPLOAD {
        pornhwaDbUpload {
            ...PORNHWADB_UPLOAD_STATE_FIELDS
        }
    }
`;

export const SET_PORNHWADB_UPLOAD_SETTINGS: TypedDocumentNode<
    SetPornhwaDbUploadSettingsMutation,
    SetPornhwaDbUploadSettingsMutationVariables
> = gql`
    ${SETTINGS_FIELDS}
    mutation SET_PORNHWADB_UPLOAD_SETTINGS(
        $sendReadChapters: Boolean
        $keepNewEntriesPrivate: Boolean
        $excludedCategoryIds: [Int!]
    ) {
        setPornhwaDbUploadSettings(
            input: {
                sendReadChapters: $sendReadChapters
                keepNewEntriesPrivate: $keepNewEntriesPrivate
                excludedCategoryIds: $excludedCategoryIds
            }
        ) {
            settings {
                ...PORNHWADB_UPLOAD_SETTINGS_FIELDS
            }
        }
    }
`;

export const START_PORNHWADB_UPLOAD_MATCHING: TypedDocumentNode<StartPornhwaDbUploadMatchingMutation, NoVariables> =
    gql`
        ${STATE_FIELDS}
        mutation START_PORNHWADB_UPLOAD_MATCHING {
            startPornhwaDbUploadMatching(input: {}) {
                accepted
                upload {
                    ...PORNHWADB_UPLOAD_STATE_FIELDS
                }
            }
        }
    `;

export const CHOOSE_PORNHWADB_UPLOAD: TypedDocumentNode<
    ChoosePornhwaDbUploadMutation,
    ChoosePornhwaDbUploadMutationVariables
> = gql`
    ${STATE_FIELDS}
    mutation CHOOSE_PORNHWADB_UPLOAD($seriesId: LongString, $choice: PornhwaDbUploadChoice!) {
        choosePornhwaDbUpload(input: { seriesId: $seriesId, choice: $choice }) {
            accepted
            upload {
                ...PORNHWADB_UPLOAD_STATE_FIELDS
            }
        }
    }
`;

export const MATCH_PORNHWADB_UPLOAD_ENTRIES: TypedDocumentNode<
    MatchPornhwaDbUploadEntriesMutation,
    MatchPornhwaDbUploadEntriesMutationVariables
> = gql`
    ${STATE_FIELDS}
    mutation MATCH_PORNHWADB_UPLOAD_ENTRIES($mangaIds: [Int!]!, $seriesId: LongString!) {
        matchPornhwaDbUploadEntries(input: { mangaIds: $mangaIds, seriesId: $seriesId }) {
            accepted
            upload {
                ...PORNHWADB_UPLOAD_STATE_FIELDS
            }
        }
    }
`;

export const START_PORNHWADB_UPLOAD: TypedDocumentNode<StartPornhwaDbUploadMutation, NoVariables> = gql`
    ${STATE_FIELDS}
    mutation START_PORNHWADB_UPLOAD {
        startPornhwaDbUpload(input: {}) {
            accepted
            upload {
                ...PORNHWADB_UPLOAD_STATE_FIELDS
            }
        }
    }
`;

export const CANCEL_PORNHWADB_UPLOAD: TypedDocumentNode<CancelPornhwaDbUploadMutation, NoVariables> = gql`
    ${STATE_FIELDS}
    mutation CANCEL_PORNHWADB_UPLOAD {
        cancelPornhwaDbUpload(input: {}) {
            accepted
            upload {
                ...PORNHWADB_UPLOAD_STATE_FIELDS
            }
        }
    }
`;

export const RESET_PORNHWADB_UPLOAD: TypedDocumentNode<ResetPornhwaDbUploadMutation, NoVariables> = gql`
    ${STATE_FIELDS}
    mutation RESET_PORNHWADB_UPLOAD {
        resetPornhwaDbUpload(input: {}) {
            accepted
            upload {
                ...PORNHWADB_UPLOAD_STATE_FIELDS
            }
        }
    }
`;
