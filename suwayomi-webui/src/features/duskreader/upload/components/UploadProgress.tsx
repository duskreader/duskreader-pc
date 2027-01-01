/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Feature 12: progress and messages of the upload page. Adapted from Duskreader for Android,
// https://github.com/duskreader/duskreader (mihon.feature.librarysync.LibrarySyncScreen Progress and Message).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import Button from '@mui/material/Button';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';
import { useLingui } from '@lingui/react/macro';
import { getProgressPercent } from '@/features/duskreader/upload/Upload.logic.ts';

export const UploadProgress = ({
    label,
    text,
    detail,
    current,
    total,
    onCancel,
    isCancelling,
}: {
    /** what runs, for screen readers, such as "Finding matches" */
    label: string;
    text: string;
    detail?: string | null;
    current: number;
    total: number;
    onCancel: () => void;
    isCancelling: boolean;
}) => {
    const { t } = useLingui();

    return (
        <Stack
            sx={{
                gap: 2,
                alignItems: 'center',
                textAlign: 'center',
                py: 4,
                px: 2,
                maxWidth: 520,
                mx: 'auto',
                width: '100%',
            }}
        >
            <LinearProgress
                variant={total > 0 ? 'determinate' : 'indeterminate'}
                value={getProgressPercent(current, total)}
                aria-label={label}
                sx={{ width: '100%' }}
            />
            <Stack role="status" sx={{ gap: 0.5 }}>
                <Typography variant="body1">{text}</Typography>
                {detail && <Typography variant="body2">{detail}</Typography>}
            </Stack>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                {t`You can leave this page. It goes on on the server, also when the browser is closed.`}
            </Typography>
            <Button variant="outlined" onClick={onCancel} disabled={isCancelling}>
                {t`Cancel`}
            </Button>
        </Stack>
    );
};

export const UploadMessage = ({
    children,
    actions,
    role = 'status',
}: {
    children: ReactNode;
    actions: ReactNode;
    role?: 'status' | 'alert';
}) => (
    <Stack
        sx={{
            gap: 3,
            alignItems: 'center',
            textAlign: 'center',
            py: 4,
            px: 2,
            maxWidth: 520,
            mx: 'auto',
            width: '100%',
        }}
    >
        <Stack role={role} sx={{ gap: 1, alignItems: 'center' }}>
            {children}
        </Stack>
        <Stack sx={{ flexDirection: 'row', gap: 1, flexWrap: 'wrap', justifyContent: 'center' }}>{actions}</Stack>
    </Stack>
);
