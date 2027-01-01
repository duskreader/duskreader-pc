/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Shared by features 8 (similar series) and 9 (ratings and reviews).

import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { Link as RouterLink } from 'react-router-dom';
import { useLingui } from '@lingui/react/macro';
import { AppRoutes } from '@/base/AppRoute.constants.ts';
import type { PornhwaDbRequestStatus } from '@/features/duskreader/pornhwadb-status/RequestStatus.logic.ts';
import {
    getPermissionLabel,
    isFixedInSettings,
    isWorthRetrying,
} from '@/features/duskreader/pornhwadb-status/RequestStatus.logic.ts';

/** The text for a status other than OK. */
export const usePornhwaDbRequestStatusText = () => {
    const { t } = useLingui();

    return (status: PornhwaDbRequestStatus, missingPermission?: string | null): string => {
        switch (status) {
            case 'NO_API_KEY':
                return t`Add your PornhwaDB API key in the settings first.`;
            case 'KEY_REJECTED':
                return t`PornhwaDB rejected your API key. Check it in the settings.`;
            case 'NO_MATCH':
                return t`This series isn't matched with a series on PornhwaDB.`;
            case 'OFFLINE':
                return t`PornhwaDB can't be reached. Try again later.`;
            case 'RATE_LIMITED':
                return t`PornhwaDB can't take more requests right now. Try again in a few minutes.`;
            case 'PERMISSION_MISSING': {
                const permission = getPermissionLabel(missingPermission);
                return t`Your API key doesn't have the "${permission}" permission this needs. Characters, scenes, similar series and reviews keep working without it. To use this too, create a key with it on PornhwaDB and save it in the settings.`;
            }
            case 'NOT_ALLOWED':
                return t`PornhwaDB didn't allow that. Your API key needs the "Library: write" permission, and new accounts have to wait a day before they can rate.`;
            case 'OK':
            default:
                return '';
        }
    };
};

/** Says why a PornhwaDB request couldn't be made, with a way to the settings or to try again where that helps. */
export const PornhwaDbRequestStatusMessage = ({
    status,
    missingPermission,
    onRetry,
    retryDisabled = false,
    role = 'status',
}: {
    status: PornhwaDbRequestStatus;
    missingPermission?: string | null;
    onRetry?: () => void;
    retryDisabled?: boolean;
    /** "alert" for a change that failed, "status" for something that couldn't be loaded */
    role?: 'status' | 'alert';
}) => {
    const { t } = useLingui();
    const getText = usePornhwaDbRequestStatusText();

    return (
        <Stack role={role} sx={{ gap: 1, alignItems: 'flex-start' }}>
            <Typography
                variant="body2"
                sx={{ color: role === 'alert' ? 'error.main' : 'text.secondary', overflowWrap: 'anywhere' }}
            >
                {getText(status, missingPermission)}
            </Typography>
            {isFixedInSettings(status) && (
                <Button
                    component={RouterLink}
                    to={AppRoutes.settings.children.pornhwaDb.path}
                    variant="outlined"
                    size="small"
                >
                    {t`Open PornhwaDB settings`}
                </Button>
            )}
            {isWorthRetrying(status) && onRetry && (
                <Button variant="outlined" size="small" onClick={onRetry} disabled={retryDisabled}>
                    {t`Retry`}
                </Button>
            )}
        </Stack>
    );
};
