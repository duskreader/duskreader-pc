/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Tests for the logic of Settings → Phone sync, with made-up devices, times and a made-up fingerprint.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
    findNewlyPaired,
    formatTimeLeft,
    getDeviceNameProblem,
    getEventTone,
    getListenerState,
    getPortProblem,
    getTimeLeft,
    isOnlyThisComputer,
    MAX_DEVICE_NAME_LENGTH,
    splitFingerprint,
    withKeys,
} from '../../suwayomi-webui/src/features/duskreader/phonesync/PhoneSync.logic.ts';

const FINGERPRINT = Array.from({ length: 32 }, (_, i) => (i * 7 + 16).toString(16).toUpperCase().padStart(2, '0')).join(
    ':',
);

describe('time left', () => {
    test('counts down from a Long string and never goes below 0', () => {
        assert.equal(getTimeLeft('1798920600000', 1798920000000), 600_000);
        assert.equal(getTimeLeft(1798920000000, 1798920000500), 0);
    });

    test('is shown as minutes and seconds, rounded up', () => {
        assert.equal(formatTimeLeft(600_000), '10:00');
        assert.equal(formatTimeLeft(545_000), '9:05');
        assert.equal(formatTimeLeft(400), '0:01');
        assert.equal(formatTimeLeft(0), '0:00');
        assert.equal(formatTimeLeft(-5), '0:00');
    });
});

describe('fingerprint', () => {
    test('is split into 4 lines of 8 pairs', () => {
        const lines = splitFingerprint(FINGERPRINT);
        assert.equal(lines.length, 4);
        assert.ok(lines.every((line) => line.split(':').length === 8));
        assert.equal(lines.join(':'), FINGERPRINT);
    });

    test('anything else stays one line', () => {
        assert.deepEqual(splitFingerprint('not a fingerprint'), ['not a fingerprint']);
        assert.deepEqual(splitFingerprint('AB:XY'), ['AB:XY']);
    });
});

describe('port', () => {
    test('accepts 1 to 65535', () => {
        assert.equal(getPortProblem('4591'), null);
        assert.equal(getPortProblem(' 1 '), null);
        assert.equal(getPortProblem('65535'), null);
    });

    test('refuses empty, non-numbers and numbers out of range', () => {
        assert.equal(getPortProblem(''), 'empty');
        assert.equal(getPortProblem('  '), 'empty');
        assert.equal(getPortProblem('45a1'), 'notANumber');
        assert.equal(getPortProblem('-1'), 'notANumber');
        assert.equal(getPortProblem('4591.5'), 'notANumber');
        assert.equal(getPortProblem('0'), 'outOfRange');
        assert.equal(getPortProblem('65536'), 'outOfRange');
    });
});

describe('device name', () => {
    test('must not be empty after trimming, nor too long', () => {
        assert.equal(getDeviceNameProblem('Made-up phone'), null);
        assert.equal(getDeviceNameProblem('   '), 'empty');
        assert.equal(getDeviceNameProblem('x'.repeat(MAX_DEVICE_NAME_LENGTH)), null);
        assert.equal(getDeviceNameProblem(` ${'x'.repeat(MAX_DEVICE_NAME_LENGTH)} `), null);
        assert.equal(getDeviceNameProblem('x'.repeat(MAX_DEVICE_NAME_LENGTH + 1)), 'tooLong');
    });
});

describe('listen address', () => {
    test('loopback addresses are only this computer', () => {
        ['127.0.0.1', '127.0.1.1', 'localhost', '::1', '[::1]'].forEach((address) =>
            assert.ok(isOnlyThisComputer(address), address),
        );
        ['0.0.0.0', '192.168.1.5', '100.101.102.103', '::'].forEach((address) =>
            assert.ok(!isOnlyThisComputer(address), address),
        );
    });
});

describe('listener state', () => {
    test('off, starting, listening or failed', () => {
        assert.equal(getListenerState({ enabled: false, listening: false, listenerError: null }), 'off');
        assert.equal(getListenerState({ enabled: false, listening: false, listenerError: 'old' }), 'off');
        assert.equal(getListenerState({ enabled: true, listening: true, listenerError: null }), 'listening');
        assert.equal(getListenerState({ enabled: true, listening: false, listenerError: null }), 'starting');
        assert.equal(
            getListenerState({ enabled: true, listening: false, listenerError: 'Port 4591 is in use' }),
            'failed',
        );
    });
});

describe('events', () => {
    test('tones', () => {
        assert.equal(getEventTone('paired'), 'good');
        assert.equal(getEventTone('synced'), 'good');
        assert.equal(getEventTone('unpaired'), 'neutral');
        assert.equal(getEventTone('image-refused'), 'problem');
        assert.equal(getEventTone('backup-failed'), 'problem');
        assert.equal(getEventTone('something-new'), 'neutral');
    });

    test('keys are unique, also for the same event twice', () => {
        const events = [
            { at: '1', type: 'synced' },
            { at: '1', type: 'synced' },
            { at: '2', type: 'paired' },
            { at: '1', type: 'synced' },
        ];
        const keys = withKeys(events, (event) => `${event.at}-${event.type}`).map(({ key }) => key);
        assert.deepEqual(keys, ['1-synced', '1-synced#1', '2-paired', '1-synced#2']);
        assert.equal(new Set(keys).size, keys.length);
    });
});

describe('newly paired phone', () => {
    const devices = [
        { id: 3, name: 'Made-up tablet', pairedAt: '1798920300000' },
        { id: 2, name: 'Made-up phone', pairedAt: '1798920200000' },
        { id: 1, name: 'Old made-up phone', pairedAt: '1798900000000' },
    ];

    test("is a device that wasn't listed when the code was made, the newest first", () => {
        assert.equal(findNewlyPaired(devices, [1])?.id, 3);
        assert.equal(findNewlyPaired(devices, [1, 3])?.id, 2);
    });

    test('is none when nothing new is listed, also after an unpairing', () => {
        assert.equal(findNewlyPaired(devices, [1, 2, 3]), null);
        assert.equal(findNewlyPaired(devices.slice(1), [1, 2, 3]), null);
        assert.equal(findNewlyPaired([], []), null);
    });
});
