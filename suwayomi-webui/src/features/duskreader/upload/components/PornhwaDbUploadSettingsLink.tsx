/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Feature 12: the way from Settings → PornhwaDB to the upload page, like Duskreader for Android's "Upload library" in
// Settings → Tracking. Settings → PornhwaDB shows it with one line: <PornhwaDbUploadSettingsLink />

import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import CloudUploadIcon from '@mui/icons-material/CloudUpload';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import { Link } from 'react-router-dom';
import { useLingui } from '@lingui/react/macro';
import { AppRoutes } from '@/base/AppRoute.constants.ts';

export const PornhwaDbUploadSettingsLink = () => {
    const { t } = useLingui();

    return (
        <List disablePadding sx={{ mx: -2 }}>
            <ListItemButton component={Link} to={AppRoutes.settings.children.pornhwaDbUpload.path}>
                <ListItemIcon>
                    <CloudUploadIcon />
                </ListItemIcon>
                <ListItemText
                    primary={t`Upload library and reading progress`}
                    secondary={t`Add entries you already read to your PornhwaDB library, and send the chapters you read`}
                />
                <ChevronRightIcon aria-hidden sx={{ color: 'text.secondary' }} />
            </ListItemButton>
        </List>
    );
};
