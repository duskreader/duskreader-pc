/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { useLingui } from '@lingui/react/macro';
import { AppRoutes } from '@/base/AppRoute.constants.ts';
import { getErrorMessage } from '@/lib/HelperFunctions.ts';
import { shortenErrorMessage } from '@/features/pornhwadb/PornhwaDb.logic.ts';
import type { PornhwaDbSeriesPayload } from '@/features/pornhwadb/PornhwaDb.types.ts';

const StatusMessage = ({ text, children }: { text: string; children?: ReactNode }) => (
    <Stack role="status" sx={{ gap: 1, alignItems: 'flex-start' }}>
        <Typography variant="body2" sx={{ color: 'text.secondary', overflowWrap: 'anywhere' }}>
            {text}
        </Typography>
        {children && <Stack sx={{ flexDirection: 'row', flexWrap: 'wrap', gap: 1 }}>{children}</Stack>}
    </Stack>
);

const SettingsButton = ({ label }: { label: string }) => (
    <Button component={RouterLink} to={AppRoutes.settings.children.pornhwaDb.path} variant="outlined" size="small">
        {label}
    </Button>
);

/** Why there are no details, or only a stored copy, and what to do about it. Nothing while all is well. */
export const PornhwaDbStatus = ({
    payload,
    error,
    isWorking,
    onRetry,
    onFindSeries,
}: {
    payload: PornhwaDbSeriesPayload | undefined;
    error: unknown;
    isWorking: boolean;
    onRetry: () => void;
    onFindSeries: () => void;
}) => {
    const { t } = useLingui();

    if (!payload) {
        if (!error) {
            return null;
        }

        const errorMessage = shortenErrorMessage(getErrorMessage(error));
        return (
            <StatusMessage text={t`Could not load the PornhwaDB details: ${errorMessage}`}>
                <Button size="small" variant="outlined" onClick={onRetry}>
                    {t`Retry`}
                </Button>
            </StatusMessage>
        );
    }

    switch (payload.status) {
        case 'NO_API_KEY':
            return (
                <StatusMessage text={t`Add your PornhwaDB API key to see the characters and scenes of this series.`}>
                    <SettingsButton label={t`Add API key`} />
                </StatusMessage>
            );
        case 'KEY_REJECTED':
            return (
                <StatusMessage text={t`PornhwaDB rejected your API key. Check it in the settings.`}>
                    <SettingsButton label={t`Open PornhwaDB settings`} />
                </StatusMessage>
            );
        case 'NO_MATCH':
            return (
                <StatusMessage text={t`This series wasn't matched with a series on PornhwaDB.`}>
                    <Button size="small" variant="outlined" onClick={onFindSeries}>
                        {t`Find series`}
                    </Button>
                </StatusMessage>
            );
        case 'OFFLINE':
        case 'RATE_LIMITED':
            return (
                <StatusMessage
                    text={
                        payload.status === 'OFFLINE'
                            ? t`PornhwaDB can't be reached.`
                            : t`PornhwaDB can't take more requests right now. Try again in a few minutes.`
                    }
                >
                    <Button size="small" variant="outlined" onClick={onRetry} disabled={isWorking}>
                        {t`Retry`}
                    </Button>
                </StatusMessage>
            );
        case 'MATCHED':
        default:
            return null;
    }
};
