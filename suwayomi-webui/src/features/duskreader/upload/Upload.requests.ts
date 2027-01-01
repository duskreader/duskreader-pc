/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Feature 12: requests of the upload page. Each change answers with the new state, which is put where the page reads
// it, so the page never waits for the next poll.

import { useEffect } from 'react';
import { useQuery } from '@apollo/client/react';
import { requestManager } from '@/lib/requests/RequestManager.ts';
import {
    CANCEL_PORNHWADB_UPLOAD,
    CHOOSE_PORNHWADB_UPLOAD,
    GET_PORNHWADB_UPLOAD,
    GET_PORNHWADB_UPLOAD_SETTINGS,
    MATCH_PORNHWADB_UPLOAD_ENTRIES,
    RESET_PORNHWADB_UPLOAD,
    SET_PORNHWADB_UPLOAD_SETTINGS,
    START_PORNHWADB_UPLOAD,
    START_PORNHWADB_UPLOAD_MATCHING,
} from '@/features/duskreader/upload/Upload.gql.ts';
import type {
    PornhwaDbUploadPayload,
    PornhwaDbUploadSettings,
    PornhwaDbUploadState,
    SetPornhwaDbUploadSettingsMutationVariables,
} from '@/features/duskreader/upload/Upload.types.ts';
import type { UploadChoice } from '@/features/duskreader/upload/Upload.logic.ts';
import { isRunningPhase, POLL_INTERVAL_MS } from '@/features/duskreader/upload/Upload.logic.ts';

// Suwayomi's own Apollo client, so authentication and the server address work as everywhere else
const getClient = () => requestManager.graphQLClient.client;

const required = <T>(value: T | null | undefined, name: string): T => {
    if (value === null || value === undefined) {
        throw new Error(`PornhwaDbUploadRequests::${name}: no data`);
    }
    return value;
};

export const usePornhwaDbUploadSettings = () =>
    useQuery(GET_PORNHWADB_UPLOAD_SETTINGS, {
        client: getClient(),
        fetchPolicy: 'cache-and-network',
        nextFetchPolicy: 'cache-first',
    });

/** The upload's state, asked for about once a second while the server finds matches or uploads. */
export const usePornhwaDbUpload = () => {
    const result = useQuery(GET_PORNHWADB_UPLOAD, {
        client: getClient(),
        fetchPolicy: 'network-only',
        nextFetchPolicy: 'cache-first',
    });
    const phase = result.data?.pornhwaDbUpload.phase;
    const { startPolling, stopPolling } = result;

    useEffect(() => {
        if (phase && isRunningPhase(phase)) {
            startPolling(POLL_INTERVAL_MS);
            return () => stopPolling();
        }

        stopPolling();
        return undefined;
    }, [phase, startPolling, stopPolling]);

    return result;
};

const storeState = (state: PornhwaDbUploadState) => {
    getClient().writeQuery({ query: GET_PORNHWADB_UPLOAD, data: { pornhwaDbUpload: state } });
};

const storeSettings = (settings: PornhwaDbUploadSettings) => {
    getClient().writeQuery({ query: GET_PORNHWADB_UPLOAD_SETTINGS, data: { pornhwaDbUploadSettings: settings } });
};

const handled = (payload: PornhwaDbUploadPayload): PornhwaDbUploadPayload => {
    storeState(payload.upload);
    return payload;
};

export class PornhwaDbUploadRequests {
    static async setSettings(changes: SetPornhwaDbUploadSettingsMutationVariables): Promise<PornhwaDbUploadSettings> {
        const { data } = await getClient().mutate({ mutation: SET_PORNHWADB_UPLOAD_SETTINGS, variables: changes });
        const { settings } = required(data?.setPornhwaDbUploadSettings, 'setSettings');
        storeSettings(settings);
        return settings;
    }

    static async startMatching(): Promise<PornhwaDbUploadPayload> {
        const { data } = await getClient().mutate({ mutation: START_PORNHWADB_UPLOAD_MATCHING });
        return handled(required(data?.startPornhwaDbUploadMatching, 'startMatching'));
    }

    /** @param seriesId null chooses for every series */
    static async choose(seriesId: string | null, choice: UploadChoice): Promise<PornhwaDbUploadPayload> {
        const { data } = await getClient().mutate({
            mutation: CHOOSE_PORNHWADB_UPLOAD,
            variables: { seriesId, choice },
        });
        return handled(required(data?.choosePornhwaDbUpload, 'choose'));
    }

    static async match(mangaIds: number[], seriesId: string): Promise<PornhwaDbUploadPayload> {
        const { data } = await getClient().mutate({
            mutation: MATCH_PORNHWADB_UPLOAD_ENTRIES,
            variables: { mangaIds, seriesId },
        });
        return handled(required(data?.matchPornhwaDbUploadEntries, 'match'));
    }

    static async startUpload(): Promise<PornhwaDbUploadPayload> {
        const { data } = await getClient().mutate({ mutation: START_PORNHWADB_UPLOAD });
        return handled(required(data?.startPornhwaDbUpload, 'startUpload'));
    }

    static async cancel(): Promise<PornhwaDbUploadPayload> {
        const { data } = await getClient().mutate({ mutation: CANCEL_PORNHWADB_UPLOAD });
        return handled(required(data?.cancelPornhwaDbUpload, 'cancel'));
    }

    static async reset(): Promise<PornhwaDbUploadPayload> {
        const { data } = await getClient().mutate({ mutation: RESET_PORNHWADB_UPLOAD });
        return handled(required(data?.resetPornhwaDbUpload, 'reset'));
    }
}
