/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Shared by features 8 and 9: tests for how PornhwaDB request statuses are told apart.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
    getPermissionLabel,
    isFixedInSettings,
    isWorthRetrying,
} from '../../suwayomi-webui/src/features/duskreader/pornhwadb-status/RequestStatus.logic.ts';

describe('request statuses (shared by features 8 and 9)', () => {
    test('permissions are named as the Developer page names them', () => {
        assert.equal(getPermissionLabel('library:write'), 'Library: write');
        assert.equal(getPermissionLabel('library:read'), 'Library: read');
        assert.equal(getPermissionLabel('catalogue:read'), 'Catalogue: read');
        assert.equal(getPermissionLabel('gallery:read'), 'gallery:read');
        assert.equal(getPermissionLabel(null), 'Library: write');
    });

    test('which problems the settings fix and which are worth trying again', () => {
        const statuses = ['NO_API_KEY', 'KEY_REJECTED', 'PERMISSION_MISSING', 'NOT_ALLOWED', 'OFFLINE'] as const;
        assert.deepEqual(statuses.map(isFixedInSettings), [true, true, true, false, false]);
        assert.deepEqual(
            (['OFFLINE', 'RATE_LIMITED', 'NOT_ALLOWED', 'NO_MATCH'] as const).map(isWorthRetrying),
            [true, true, false, false],
        );
    });
});
