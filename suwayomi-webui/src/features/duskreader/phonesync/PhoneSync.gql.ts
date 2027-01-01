/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Hand-written GraphQL documents for Settings → Phone sync, kept out of src/lib/graphql like those of
// src/features/pornhwadb.

import gql from 'graphql-tag';
import type { TypedDocumentNode } from '@apollo/client/core';
import type {
    CreateDuskreaderPairingCodeMutation,
    GetDuskreaderSyncDevicesQuery,
    GetDuskreaderSyncStatusQuery,
    RenameDuskreaderDeviceMutation,
    SetDuskreaderSyncSettingsMutation,
    SyncSettingsChange,
    UnpairDuskreaderDeviceMutation,
} from '@/features/duskreader/phonesync/PhoneSync.types.ts';

const STATUS_FIELDS = gql`
    fragment DUSKREADER_SYNC_STATUS_FIELDS on DuskreaderSyncStatus {
        enabled
        listening
        httpsPort
        listenerError
        allowUnencrypted
        canChangeSettings
        certificateFingerprint
        addresses
        unencryptedAddresses
        listenAddress
        loginOff
        pairRefusal
        pending
        sourcesToInstall {
            sourceId
            entries
            titles
        }
        events {
            at
            type
            device
            text
        }
    }
`;

const DEVICE_FIELDS = gql`
    fragment DUSKREADER_SYNC_DEVICE_FIELDS on DuskreaderSyncDevice {
        id
        name
        pairedAt
        lastSeenAt
        lastAddress
        allowsUnencrypted
    }
`;

export const GET_DUSKREADER_SYNC_STATUS: TypedDocumentNode<GetDuskreaderSyncStatusQuery, Record<string, never>> = gql`
    ${STATUS_FIELDS}

    query GET_DUSKREADER_SYNC_STATUS {
        duskreaderSyncStatus {
            ...DUSKREADER_SYNC_STATUS_FIELDS
        }
    }
`;

export const GET_DUSKREADER_SYNC_DEVICES: TypedDocumentNode<GetDuskreaderSyncDevicesQuery, Record<string, never>> = gql`
    ${DEVICE_FIELDS}

    query GET_DUSKREADER_SYNC_DEVICES {
        duskreaderSyncDevices {
            ...DUSKREADER_SYNC_DEVICE_FIELDS
        }
    }
`;

export const CREATE_DUSKREADER_PAIRING_CODE: TypedDocumentNode<
    CreateDuskreaderPairingCodeMutation,
    Record<string, never>
> = gql`
    mutation CREATE_DUSKREADER_PAIRING_CODE {
        createDuskreaderPairingCode(input: {}) {
            result
            pairingCode {
                code
                expiresAt
                qrText
                addresses
                certificateFingerprint
            }
        }
    }
`;

export const RENAME_DUSKREADER_DEVICE: TypedDocumentNode<RenameDuskreaderDeviceMutation, { id: number; name: string }> =
    gql`
        ${DEVICE_FIELDS}

        mutation RENAME_DUSKREADER_DEVICE($id: Int!, $name: String!) {
            renameDuskreaderDevice(input: { id: $id, name: $name }) {
                result
                devices {
                    ...DUSKREADER_SYNC_DEVICE_FIELDS
                }
            }
        }
    `;

export const UNPAIR_DUSKREADER_DEVICE: TypedDocumentNode<UnpairDuskreaderDeviceMutation, { id: number }> = gql`
    ${DEVICE_FIELDS}

    mutation UNPAIR_DUSKREADER_DEVICE($id: Int!) {
        unpairDuskreaderDevice(input: { id: $id }) {
            result
            devices {
                ...DUSKREADER_SYNC_DEVICE_FIELDS
            }
        }
    }
`;

export const SET_DUSKREADER_SYNC_SETTINGS: TypedDocumentNode<SetDuskreaderSyncSettingsMutation, SyncSettingsChange> =
    gql`
        ${STATUS_FIELDS}

        mutation SET_DUSKREADER_SYNC_SETTINGS($enabled: Boolean, $httpsPort: Int, $allowUnencrypted: Boolean) {
            setDuskreaderSyncSettings(
                input: { enabled: $enabled, httpsPort: $httpsPort, allowUnencrypted: $allowUnencrypted }
            ) {
                result
                status {
                    ...DUSKREADER_SYNC_STATUS_FIELDS
                }
            }
        }
    `;
