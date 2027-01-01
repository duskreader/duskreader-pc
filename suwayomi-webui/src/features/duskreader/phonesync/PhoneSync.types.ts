/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Types of the GraphQL for Settings → Phone sync (feature 15). Long values arrive as strings (Suwayomi's Long scalar).

export type SyncPairRefusal = 'SYNC_OFF' | 'NOT_FROM_THIS_PC';

export type PairingCodeResult = 'DONE' | SyncPairRefusal;

export type SyncDeviceResult = 'DONE' | 'NOT_FOUND' | 'INVALID_NAME';

export type SyncSettingsResult = 'DONE' | 'INVALID_PORT';

/** paired, unpaired, synced, image-refused or backup-failed; other values may come from a newer server. */
export type SyncEventType = string;

export type DuskreaderSyncEvent = {
    at: string;
    type: SyncEventType;
    device: string | null;
    text: string;
};

export type DuskreaderSyncMissingSource = {
    sourceId: string;
    entries: number;
    titles: string[];
};

/** Phone sync as the signed-in user sees it. */
export type DuskreaderSyncStatus = {
    enabled: boolean;
    listening: boolean;
    httpsPort: number;
    listenerError: string | null;
    allowUnencrypted: boolean;
    /** Whether the signed-in user may change these settings (the permission to manage the settings). */
    canChangeSettings: boolean;
    certificateFingerprint: string | null;
    addresses: string[];
    unencryptedAddresses: string[];
    listenAddress: string;
    loginOff: boolean;
    pairRefusal: SyncPairRefusal | null;
    pending: number;
    sourcesToInstall: DuskreaderSyncMissingSource[];
    events: DuskreaderSyncEvent[];
};

/** A phone paired with the signed-in user. */
export type DuskreaderSyncDevice = {
    id: number;
    name: string;
    pairedAt: string;
    lastSeenAt: string;
    lastAddress: string | null;
    allowsUnencrypted: boolean;
};

/** A one-time pairing code, shown once. */
export type DuskreaderPairingCode = {
    code: string;
    expiresAt: string;
    /** The text meant for a QR code: compact JSON with the code, the addresses and the fingerprint. */
    qrText: string;
    addresses: string[];
    certificateFingerprint: string | null;
};

export type GetDuskreaderSyncStatusQuery = { duskreaderSyncStatus: DuskreaderSyncStatus };

export type GetDuskreaderSyncDevicesQuery = { duskreaderSyncDevices: DuskreaderSyncDevice[] };

export type CreateDuskreaderPairingCodeMutation = {
    createDuskreaderPairingCode: { result: PairingCodeResult; pairingCode: DuskreaderPairingCode | null };
};

export type DuskreaderSyncDevicesPayload = { result: SyncDeviceResult; devices: DuskreaderSyncDevice[] };

export type RenameDuskreaderDeviceMutation = { renameDuskreaderDevice: DuskreaderSyncDevicesPayload };

export type UnpairDuskreaderDeviceMutation = { unpairDuskreaderDevice: DuskreaderSyncDevicesPayload };

export type SyncSettingsChange = { enabled?: boolean; httpsPort?: number; allowUnencrypted?: boolean };

export type SetDuskreaderSyncSettingsMutation = {
    setDuskreaderSyncSettings: { result: SyncSettingsResult; status: DuskreaderSyncStatus };
};
