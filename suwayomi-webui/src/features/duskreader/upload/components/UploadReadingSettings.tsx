/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Feature 12: sending the chapters read, and keeping new entries private. Like Duskreader for Android's settings
// "Sync reading progress" and "Keep new entries private" (Settings → Tracking), https://github.com/duskreader/duskreader.

import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Typography from '@mui/material/Typography';
import { useId, useState } from 'react';
import { useLingui } from '@lingui/react/macro';
import { Notifications } from '@/base/notification/Notifications.ts';
import { getErrorMessage } from '@/lib/HelperFunctions.ts';
import { getPermissionLabel } from '@/features/duskreader/pornhwadb-status/RequestStatus.logic.ts';
import type { PornhwaDbUploadSettings } from '@/features/duskreader/upload/Upload.types.ts';
import { PornhwaDbUploadRequests } from '@/features/duskreader/upload/Upload.requests.ts';

const SettingSwitch = ({
    title,
    description,
    checked,
    disabled,
    onChange,
}: {
    title: string;
    description: string;
    checked: boolean;
    disabled: boolean;
    onChange: (checked: boolean) => void;
}) => {
    const descriptionId = useId();

    return (
        <FormControlLabel
            sx={{ alignItems: 'flex-start', mx: 0, gap: 1.5 }}
            labelPlacement="start"
            control={
                <Switch
                    checked={checked}
                    disabled={disabled}
                    onChange={(e) => onChange(e.target.checked)}
                    slotProps={{ input: { 'aria-describedby': descriptionId } }}
                />
            }
            label={
                <Stack sx={{ flexGrow: 1, minWidth: 0 }}>
                    <Typography variant="body1">{title}</Typography>
                    <Typography id={descriptionId} variant="body2" sx={{ color: 'text.secondary' }}>
                        {description}
                    </Typography>
                </Stack>
            }
            slotProps={{ typography: { component: 'div', sx: { flexGrow: 1 } } }}
        />
    );
};

export const UploadReadingSettings = ({ settings }: { settings: PornhwaDbUploadSettings }) => {
    const { t } = useLingui();
    const headingId = useId();
    const [isSaving, setIsSaving] = useState(false);
    const disabled = !settings.canUpload || isSaving;
    const readPermission = getPermissionLabel('library:read');
    const writePermission = getPermissionLabel('library:write');

    const save = async (changes: { sendReadChapters?: boolean; keepNewEntriesPrivate?: boolean }) => {
        setIsSaving(true);
        try {
            await PornhwaDbUploadRequests.setSettings(changes);
        } catch (e) {
            Notifications.error(t`Could not save the setting`, getErrorMessage(e));
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <Stack component="section" aria-labelledby={headingId} sx={{ gap: 1.5 }}>
            <Typography id={headingId} variant="h6" component="h2">
                {t`Reading progress`}
            </Typography>
            <SettingSwitch
                title={t`Send chapters you read`}
                description={t`After you read a chapter, or mark it as read, the latest chapter you read is sent to your PornhwaDB library. Series that aren't in it yet are added as Reading.`}
                checked={settings.sendReadChapters}
                disabled={disabled}
                onChange={(sendReadChapters) => save({ sendReadChapters })}
            />
            <SettingSwitch
                title={t`Keep new entries private`}
                description={t`Hide series added to your PornhwaDB library from here from your public profile.`}
                checked={settings.keepNewEntriesPrivate}
                disabled={disabled}
                onChange={(keepNewEntriesPrivate) => save({ keepNewEntriesPrivate })}
            />
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                {t`Your API key needs the "${readPermission}" and "${writePermission}" permissions for this and for uploading.`}
            </Typography>
        </Stack>
    );
};
