/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { useEffect } from 'react';
import { useQuery } from '@apollo/client/react';
import { requestManager } from '@/lib/requests/RequestManager.ts';
import {
    CHECK_DUSKREADER_UPDATE,
    DISCARD_DUSKREADER_UPDATE,
    DOWNLOAD_DUSKREADER_UPDATE,
    GET_DUSKREADER_UPDATE,
    GET_DUSKREADER_VERSION,
    INSTALL_DUSKREADER_UPDATE,
    SET_DUSKREADER_UPDATE_SETTINGS,
} from '@/features/duskreader/updates/Updates.gql.ts';
import type { DuskreaderUpdateStatus } from '@/features/duskreader/updates/Updates.types.ts';
import { isBusyState } from '@/features/duskreader/updates/Updates.logic.ts';

// Suwayomi's own Apollo client, so authentication and the server address work as everywhere else
const getClient = () => requestManager.graphQLClient.client;

const BUSY_POLL_MS = 1000;

/**
 * What the server knows about new versions. It only reads what the server has; asking GitHub is the server's
 * automatic check or the "Check now" button. While the server is busy (checking, downloading, verifying) it asks every
 * second; otherwise every [idlePollMs], if given.
 */
export const useDuskreaderUpdate = ({ idlePollMs }: { idlePollMs?: number } = {}) => {
    const result = useQuery(GET_DUSKREADER_UPDATE, {
        client: getClient(),
        fetchPolicy: 'cache-and-network',
        nextFetchPolicy: 'cache-first',
    });
    const serverState = result.data?.duskreaderUpdate.state;
    const { startPolling, stopPolling } = result;

    useEffect(() => {
        const busy = !!serverState && isBusyState(serverState) && serverState !== 'INSTALLING';
        if (busy) {
            startPolling(BUSY_POLL_MS);
        } else if (idlePollMs) {
            startPolling(idlePollMs);
        } else {
            stopPolling();
        }
        return () => stopPolling();
    }, [serverState, idlePollMs]);

    return result;
};

const store = (update: DuskreaderUpdateStatus) => {
    getClient().writeQuery({ query: GET_DUSKREADER_UPDATE, data: { duskreaderUpdate: update } });
};

const need = <T>(data: T | null | undefined, what: string): T => {
    if (!data) {
        throw new Error(`UpdateRequests::${what}: no data`);
    }
    return data;
};

export class UpdateRequests {
    static async check(): Promise<DuskreaderUpdateStatus> {
        const { data } = await getClient().mutate({ mutation: CHECK_DUSKREADER_UPDATE });
        const { update } = need(data, 'check').checkDuskreaderUpdate;
        store(update);
        return update;
    }

    static async setSettings(settings: { autoCheck?: boolean; skippedVersion?: string }): Promise<void> {
        const { data } = await getClient().mutate({ mutation: SET_DUSKREADER_UPDATE_SETTINGS, variables: settings });
        store(need(data, 'setSettings').setDuskreaderUpdateSettings.update);
    }

    /** Starts the download on the server; the status shows its progress. Installs nothing. */
    static async download(version: string): Promise<void> {
        const { data } = await getClient().mutate({ mutation: DOWNLOAD_DUSKREADER_UPDATE, variables: { version } });
        store(need(data, 'download').downloadDuskreaderUpdate.update);
    }

    static async discard(): Promise<void> {
        const { data } = await getClient().mutate({ mutation: DISCARD_DUSKREADER_UPDATE });
        store(need(data, 'discard').discardDuskreaderUpdate.update);
    }

    /** The second click: the server hands the download to the updater script and stops in a moment. */
    static async install(version: string): Promise<void> {
        const { data } = await getClient().mutate({ mutation: INSTALL_DUSKREADER_UPDATE, variables: { version } });
        store(need(data, 'install').installDuskreaderUpdate.update);
    }

    /** The server's version, or null while it doesn't answer (stopped for the update, or starting again). */
    static async currentVersion(): Promise<string | null> {
        try {
            const { data } = await getClient().query({ query: GET_DUSKREADER_VERSION, fetchPolicy: 'network-only' });
            return data?.duskreaderUpdate.currentVersion ?? null;
        } catch {
            return null;
        }
    }
}
