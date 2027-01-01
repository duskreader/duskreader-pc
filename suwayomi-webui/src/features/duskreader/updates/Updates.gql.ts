/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Hand-written GraphQL documents for updating from inside the app, kept out of src/lib/graphql like the other
// Duskreader features.

import gql from 'graphql-tag';
import type { TypedDocumentNode } from '@apollo/client/core';
import type { DuskreaderUpdateStatus } from '@/features/duskreader/updates/Updates.types.ts';

const RELEASE_FIELDS = gql`
    fragment DUSKREADER_RELEASE_FIELDS on DuskreaderRelease {
        version
        name
        notes
        url
        publishedAt
        assetName
        assetSize
    }
`;

const STATUS_FIELDS = gql`
    ${RELEASE_FIELDS}

    fragment DUSKREADER_UPDATE_STATUS_FIELDS on DuskreaderUpdateStatus {
        canUpdate
        currentVersion
        autoCheck
        state
        problem
        lastCheckedAt
        retryAt
        downloadVersion
        downloadedBytes
        totalBytes
        installBlockedBy
        skippedVersion
        releasesPage
        release {
            ...DUSKREADER_RELEASE_FIELDS
        }
        newerReleases {
            ...DUSKREADER_RELEASE_FIELDS
        }
        lastInstall {
            fromVersion
            toVersion
            status
            message
            finishedAt
        }
    }
`;

export const GET_DUSKREADER_UPDATE: TypedDocumentNode<
    { duskreaderUpdate: DuskreaderUpdateStatus },
    Record<string, never>
> = gql`
    ${STATUS_FIELDS}

    query GET_DUSKREADER_UPDATE {
        duskreaderUpdate {
            ...DUSKREADER_UPDATE_STATUS_FIELDS
        }
    }
`;

type Payload<Name extends string> = { [key in Name]: { update: DuskreaderUpdateStatus } };

export const CHECK_DUSKREADER_UPDATE: TypedDocumentNode<Payload<'checkDuskreaderUpdate'>, Record<string, never>> = gql`
    ${STATUS_FIELDS}

    mutation CHECK_DUSKREADER_UPDATE {
        checkDuskreaderUpdate(input: {}) {
            update {
                ...DUSKREADER_UPDATE_STATUS_FIELDS
            }
        }
    }
`;

export const SET_DUSKREADER_UPDATE_SETTINGS: TypedDocumentNode<
    Payload<'setDuskreaderUpdateSettings'>,
    { autoCheck?: boolean; skippedVersion?: string }
> = gql`
    ${STATUS_FIELDS}

    mutation SET_DUSKREADER_UPDATE_SETTINGS($autoCheck: Boolean, $skippedVersion: String) {
        setDuskreaderUpdateSettings(input: { autoCheck: $autoCheck, skippedVersion: $skippedVersion }) {
            update {
                ...DUSKREADER_UPDATE_STATUS_FIELDS
            }
        }
    }
`;

export const DOWNLOAD_DUSKREADER_UPDATE: TypedDocumentNode<
    Payload<'downloadDuskreaderUpdate'>,
    { version: string }
> = gql`
    ${STATUS_FIELDS}

    mutation DOWNLOAD_DUSKREADER_UPDATE($version: String!) {
        downloadDuskreaderUpdate(input: { version: $version }) {
            update {
                ...DUSKREADER_UPDATE_STATUS_FIELDS
            }
        }
    }
`;

export const DISCARD_DUSKREADER_UPDATE: TypedDocumentNode<
    Payload<'discardDuskreaderUpdate'>,
    Record<string, never>
> = gql`
    ${STATUS_FIELDS}

    mutation DISCARD_DUSKREADER_UPDATE {
        discardDuskreaderUpdate(input: {}) {
            update {
                ...DUSKREADER_UPDATE_STATUS_FIELDS
            }
        }
    }
`;

export const INSTALL_DUSKREADER_UPDATE: TypedDocumentNode<
    Payload<'installDuskreaderUpdate'>,
    { version: string }
> = gql`
    ${STATUS_FIELDS}

    mutation INSTALL_DUSKREADER_UPDATE($version: String!) {
        installDuskreaderUpdate(input: { version: $version }) {
            update {
                ...DUSKREADER_UPDATE_STATUS_FIELDS
            }
        }
    }
`;

/** A small question that works while the server is back up after a restart, to know when to reload. */
export const GET_DUSKREADER_VERSION: TypedDocumentNode<
    { duskreaderUpdate: { currentVersion: string } },
    Record<string, never>
> = gql`
    query GET_DUSKREADER_VERSION {
        duskreaderUpdate {
            currentVersion
        }
    }
`;
