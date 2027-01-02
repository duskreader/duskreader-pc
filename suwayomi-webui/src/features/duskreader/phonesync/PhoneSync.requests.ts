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
    CREATE_DUSKREADER_PAIRING_CODE,
    GET_DUSKREADER_SYNC_DEVICES,
    GET_DUSKREADER_SYNC_STATUS,
    RENAME_DUSKREADER_DEVICE,
    SET_DUSKREADER_SYNC_SETTINGS,
    UNPAIR_DUSKREADER_DEVICE,
} from '@/features/duskreader/phonesync/PhoneSync.gql.ts';
import type {
    DuskreaderPairingCode,
    DuskreaderSyncDevice,
    DuskreaderSyncDevicesPayload,
    DuskreaderSyncStatus,
    PairingCodeResult,
    SyncSettingsChange,
    SyncSettingsResult,
} from '@/features/duskreader/phonesync/PhoneSync.types.ts';

// Suwayomi's own Apollo client, so authentication and the server address work as everywhere else
const getClient = () => requestManager.graphQLClient.client;

export const useSyncStatus = (pollInterval: number) =>
    useQuery(GET_DUSKREADER_SYNC_STATUS, {
        client: getClient(),
        fetchPolicy: 'cache-and-network',
        nextFetchPolicy: 'cache-first',
        pollInterval,
    });

export const useSyncDevices = (pollInterval: number) =>
    useQuery(GET_DUSKREADER_SYNC_DEVICES, {
        client: getClient(),
        fetchPolicy: 'cache-and-network',
        nextFetchPolicy: 'cache-first',
        pollInterval,
    });

const writeDevices = (devices: DuskreaderSyncDevice[]) =>
    getClient().writeQuery({ query: GET_DUSKREADER_SYNC_DEVICES, data: { duskreaderSyncDevices: devices } });

const writeStatus = (status: DuskreaderSyncStatus) =>
    getClient().writeQuery({ query: GET_DUSKREADER_SYNC_STATUS, data: { duskreaderSyncStatus: status } });

/** The events changed on the server (an unpairing adds one): read the status again. */
const refreshStatus = () => getClient().refetchQueries({ include: [GET_DUSKREADER_SYNC_STATUS] });

export class PhoneSyncRequests {
    static async createPairingCode(): Promise<{
        result: PairingCodeResult;
        pairingCode: DuskreaderPairingCode | null;
    }> {
        const { data } = await getClient().mutate({ mutation: CREATE_DUSKREADER_PAIRING_CODE });
        if (!data) {
            throw new Error('PhoneSyncRequests::createPairingCode: no data');
        }
        return data.createDuskreaderPairingCode;
    }

    static async renameDevice(id: number, name: string): Promise<DuskreaderSyncDevicesPayload> {
        const { data } = await getClient().mutate({ mutation: RENAME_DUSKREADER_DEVICE, variables: { id, name } });
        if (!data) {
            throw new Error('PhoneSyncRequests::renameDevice: no data');
        }
        writeDevices(data.renameDuskreaderDevice.devices);
        return data.renameDuskreaderDevice;
    }

    static async unpairDevice(id: number): Promise<DuskreaderSyncDevicesPayload> {
        const { data } = await getClient().mutate({ mutation: UNPAIR_DUSKREADER_DEVICE, variables: { id } });
        if (!data) {
            throw new Error('PhoneSyncRequests::unpairDevice: no data');
        }
        writeDevices(data.unpairDuskreaderDevice.devices);
        await refreshStatus();
        return data.unpairDuskreaderDevice;
    }

    /** Only for users who may manage the settings; leave out what doesn't change. */
    static async setSettings(change: SyncSettingsChange): Promise<SyncSettingsResult> {
        const { data } = await getClient().mutate({ mutation: SET_DUSKREADER_SYNC_SETTINGS, variables: change });
        if (!data) {
            throw new Error('PhoneSyncRequests::setSettings: no data');
        }
        writeStatus(data.setDuskreaderSyncSettings.status);
        return data.setDuskreaderSyncSettings.result;
    }

    static async refresh(): Promise<void> {
        await getClient().refetchQueries({ include: [GET_DUSKREADER_SYNC_STATUS, GET_DUSKREADER_SYNC_DEVICES] });
    }
}
