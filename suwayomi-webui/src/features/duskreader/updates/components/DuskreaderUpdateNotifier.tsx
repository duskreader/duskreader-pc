/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (the update check in eu.kanade.tachiyomi.ui.main.MainActivity, which offers a new version unless it was skipped).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import { useState } from 'react';
import Button from '@mui/material/Button';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import { useLingui } from '@lingui/react/macro';
import { Link as RouterLink, useLocation } from 'react-router-dom';
import { AppRoutes } from '@/base/AppRoute.constants.ts';
import { useLocalStorage } from '@/base/hooks/useStorage.tsx';
import { Notifications } from '@/base/notification/Notifications.ts';
import { getErrorMessage } from '@/lib/HelperFunctions.ts';
import { UpdateRequests, useDuskreaderUpdate } from '@/features/duskreader/updates/Updates.requests.ts';
import { REMIND_LATER_MS, shouldNotify } from '@/features/duskreader/updates/Updates.logic.ts';

/** Reads what the server found every 30 minutes; the server itself asks GitHub at most once a day. */
const READ_EVERY_MS = 30 * 60 * 1000;

/**
 * Tells admins, anywhere in the app, that a new version of Duskreader for PC is out, with a way to see what's new in
 * Settings → About. It replaces Suwayomi's own server update notice, which points to Suwayomi's releases. It never
 * downloads or installs anything.
 */
export const DuskreaderUpdateNotifier = () => {
    const { t } = useLingui();
    const location = useLocation();
    const { data } = useDuskreaderUpdate({ idlePollMs: READ_EVERY_MS });
    const [remindAfter, setRemindAfter] = useLocalStorage<number>('Duskreader::update::remindAfter', 0);
    const [closedFor, setClosedFor] = useState<string | null>(null);
    const status = data?.duskreaderUpdate;
    const version = status?.release?.version ?? null;

    const show =
        !!status &&
        location.pathname !== AppRoutes.about.path &&
        version !== closedFor &&
        shouldNotify({
            canUpdate: status.canUpdate,
            state: status.state,
            releaseVersion: version,
            skippedVersion: status.skippedVersion,
            remindAfter,
            now: Date.now(),
        });

    const later = () => {
        setRemindAfter(Date.now() + REMIND_LATER_MS);
        setClosedFor(version);
    };

    const skip = async () => {
        setClosedFor(version);
        try {
            await UpdateRequests.setSettings({ skippedVersion: version ?? '' });
        } catch (e) {
            Notifications.error(t`Could not skip the version`, getErrorMessage(e));
        }
    };

    return (
        <Snackbar
            open={show}
            anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
            message={
                status?.state === 'READY'
                    ? t`Duskreader for PC ${version} is downloaded and ready to install.`
                    : t`Duskreader for PC ${version} is available.`
            }
            action={
                <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5 }}>
                    <Button
                        color="inherit"
                        size="small"
                        component={RouterLink}
                        to={AppRoutes.about.path}
                        onClick={() => setClosedFor(version)}
                    >
                        {t`What's new`}
                    </Button>
                    <Button color="inherit" size="small" onClick={later}>
                        {t`Later`}
                    </Button>
                    <Button color="inherit" size="small" onClick={skip}>
                        {t`Skip this version`}
                    </Button>
                </Stack>
            }
        />
    );
};
