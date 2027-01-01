/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import Divider from '@mui/material/Divider';
import Link from '@mui/material/Link';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { Trans, useLingui } from '@lingui/react/macro';
import { ListSubheader } from '@/base/components/lists/ListSubheader.tsx';
import {
    DUSKREADER_ANDROID_REPOSITORY_URL,
    DUSKREADER_APP_NAME,
    DUSKREADER_REPOSITORY_URL,
    SUWAYOMI_URL,
} from '@/features/duskreader/branding/Duskreader.constants.ts';
import { DuskreaderLogo } from '@/features/duskreader/branding/DuskreaderLogo.tsx';
import { DuskreaderUpdatesSection } from '@/features/duskreader/updates/components/DuskreaderUpdatesSection.tsx';

/** Shown first in Settings → About: what Duskreader for PC is, and that it is built on Suwayomi. */
export const DuskreaderAboutSection = () => {
    const { t } = useLingui();

    return (
        <>
            <List
                sx={{ padding: 0 }}
                subheader={
                    <ListSubheader component="div" id="about-duskreader">
                        {DUSKREADER_APP_NAME}
                    </ListSubheader>
                }
            >
                <ListItem sx={{ alignItems: 'flex-start', gap: 2 }}>
                    <DuskreaderLogo sx={{ fontSize: 56, flexShrink: 0 }} />
                    <Stack sx={{ gap: 0.5, minWidth: 0 }}>
                        <Typography variant="subtitle1" component="p">
                            {t`Duskreader for PC`}
                        </Typography>
                        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                            {t`Unofficial and unfinished. Built on Suwayomi (server and web interface), which is not made or supported by the Duskreader project, and Duskreader isn't made or supported by Suwayomi. For adults only (18+).`}
                        </Typography>
                    </Stack>
                </ListItem>
                <ListItem>
                    <ListItemText
                        primary={t`Credits`}
                        secondary={
                            <Trans>
                                <Link href={SUWAYOMI_URL} target="_blank" rel="noreferrer">
                                    Suwayomi
                                </Link>{' '}
                                and its contributors made the server and web interface this is built on (Mozilla Public
                                License 2.0). The Duskreader features follow{' '}
                                <Link href={DUSKREADER_ANDROID_REPOSITORY_URL} target="_blank" rel="noreferrer">
                                    Duskreader for Android
                                </Link>{' '}
                                (Apache License 2.0).
                            </Trans>
                        }
                    />
                </ListItem>
                <ListItem>
                    <ListItemText
                        primary={t`Source code and licences`}
                        secondary={
                            <Link href={DUSKREADER_REPOSITORY_URL} target="_blank" rel="noreferrer">
                                {DUSKREADER_REPOSITORY_URL}
                            </Link>
                        }
                    />
                </ListItem>
            </List>
            <Divider />
            <DuskreaderUpdatesSection />
        </>
    );
};
