/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Pure logic shared by features 8 (similar series) and 9 (ratings and reviews): how a PornhwaDB request went. No
// imports on purpose, so the tests in tests/webui can run it with Node's built-in test runner.

/** The server's PornhwaDbRequestStatus. */
export type PornhwaDbRequestStatus =
    | 'OK'
    | 'NO_API_KEY'
    | 'KEY_REJECTED'
    | 'NO_MATCH'
    | 'OFFLINE'
    | 'RATE_LIMITED'
    | 'PERMISSION_MISSING'
    | 'NOT_ALLOWED';

/**
 * The names PornhwaDB's Developer page gives the permissions (scopes), as shown in the settings guide. They are the
 * website's labels, so they aren't translated.
 */
export const PORNHWADB_PERMISSION_LABELS: Readonly<Record<string, string>> = {
    'catalogue:read': 'Catalogue: read',
    'library:read': 'Library: read',
    'library:write': 'Library: write',
};

/** "Library: write" for library:write; a permission this version doesn't know is shown as PornhwaDB named it. */
export const getPermissionLabel = (scope: string | null | undefined): string => {
    if (!scope) {
        return PORNHWADB_PERMISSION_LABELS['library:write'];
    }

    return PORNHWADB_PERMISSION_LABELS[scope] ?? scope;
};

/** Whether the problem is fixed in Settings → PornhwaDB (a key to add, or a new key to create and save). */
export const isFixedInSettings = (status: PornhwaDbRequestStatus): boolean =>
    status === 'NO_API_KEY' || status === 'KEY_REJECTED' || status === 'PERMISSION_MISSING';

/** Whether trying again later may help. */
export const isWorthRetrying = (status: PornhwaDbRequestStatus): boolean =>
    status === 'OFFLINE' || status === 'RATE_LIMITED';
