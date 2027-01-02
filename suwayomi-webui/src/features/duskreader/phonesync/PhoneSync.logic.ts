/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Pure logic of Settings → Phone sync (feature 15), without imports so tests/webui/phonesync-logic.test.ts can run it
// with node --test.

/** The server refuses longer device names (DuskreaderSyncMutation.renameDuskreaderDevice). */
export const MAX_DEVICE_NAME_LENGTH = 100;

export const DEFAULT_HTTPS_PORT = 4591;

/** How often the page asks for news while a pairing code waits for the phone. */
export const PAIRING_POLL_MS = 3_000;

/** Milliseconds left until a Long (string) or number time; never below 0. */
export const getTimeLeft = (expiresAt: string | number, now: number): number => Math.max(0, Number(expiresAt) - now);

/** "9:05" for 545 000 ms; rounds up, so a code with 0.4 s left still reads 0:01 and only expires at 0:00. */
export const formatTimeLeft = (ms: number): string => {
    const seconds = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

/**
 * The fingerprint "AB:CD:…" (32 pairs) in lines of 8 pairs, so it can be compared on a small screen. Anything that
 * doesn't look like one is returned as a single line.
 */
export const splitFingerprint = (fingerprint: string, pairsPerLine: number = 8): string[] => {
    const pairs = fingerprint.trim().split(':');
    if (pairs.length < 2 || pairs.some((pair) => !/^[0-9A-Fa-f]{2}$/.test(pair))) {
        return [fingerprint.trim()];
    }
    const lines: string[] = [];
    for (let i = 0; i < pairs.length; i += pairsPerLine) {
        lines.push(pairs.slice(i, i + pairsPerLine).join(':'));
    }
    return lines;
};

export type PortProblem = 'empty' | 'notANumber' | 'outOfRange';

/**
 * Why the text can't be the HTTPS port, or null. The server checks again, and also refuses its own port, which the
 * browser can't know for sure (a reverse proxy may stand in between).
 */
export const getPortProblem = (text: string): PortProblem | null => {
    const trimmed = text.trim();
    if (trimmed === '') {
        return 'empty';
    }
    if (!/^\d+$/.test(trimmed)) {
        return 'notANumber';
    }
    const port = Number(trimmed);
    if (port < 1 || port > 65535) {
        return 'outOfRange';
    }
    return null;
};

export type DeviceNameProblem = 'empty' | 'tooLong';

export const getDeviceNameProblem = (name: string): DeviceNameProblem | null => {
    const trimmed = name.trim();
    if (trimmed === '') {
        return 'empty';
    }
    if (trimmed.length > MAX_DEVICE_NAME_LENGTH) {
        return 'tooLong';
    }
    return null;
};

/** The server listens only on this computer, so a phone can't reach it. */
export const isOnlyThisComputer = (listenAddress: string): boolean => {
    const address = listenAddress.trim().toLowerCase();
    return address === 'localhost' || address === '::1' || address === '[::1]' || address.startsWith('127.');
};

export type ListenerState = 'off' | 'starting' | 'listening' | 'failed';

export const getListenerState = ({
    enabled,
    listening,
    listenerError,
}: {
    enabled: boolean;
    listening: boolean;
    listenerError: string | null;
}): ListenerState => {
    if (!enabled) {
        return 'off';
    }
    if (listening) {
        return 'listening';
    }
    return listenerError ? 'failed' : 'starting';
};

export type EventTone = 'good' | 'neutral' | 'problem';

export const getEventTone = (type: string): EventTone => {
    switch (type) {
        case 'paired':
        case 'synced':
            return 'good';
        case 'image-refused':
        case 'backup-failed':
            return 'problem';
        default:
            return 'neutral';
    }
};

/**
 * A phone that was paired after the code was made, by the newest pairing first. The devices come from the server
 * (pairedAt as a Long string); `knownIds` are the devices listed when the code was made.
 */
export const findNewlyPaired = <Device extends { id: number; pairedAt: string }>(
    devices: readonly Device[],
    knownIds: readonly number[],
): Device | null => {
    const known = new Set(knownIds);
    const added = devices.filter((device) => !known.has(device.id));
    if (!added.length) {
        return null;
    }
    return added.reduce((newest, device) => (Number(device.pairedAt) > Number(newest.pairedAt) ? device : newest));
};

/**
 * Gives items without an id (the sync events) keys for React: the key made from the item, with a count added when it
 * comes again, so two events of the same millisecond don't clash.
 */
export const withKeys = <Item>(
    items: readonly Item[],
    keyOf: (item: Item) => string,
): { key: string; item: Item }[] => {
    const seen = new Map<string, number>();
    return items.map((item) => {
        const base = keyOf(item);
        const count = seen.get(base) ?? 0;
        seen.set(base, count + 1);
        return { key: count ? `${base}#${count}` : base, item };
    });
};
