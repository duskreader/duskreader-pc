/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import Box from '@mui/material/Box';
import type { BoxProps } from '@mui/material/Box';
import duskreaderIcon from '@/features/duskreader/branding/duskreader-icon.png';

/** Duskreader's icon (docs/icon.png of the Android app). Decorative unless a label is given. */
export const DuskreaderLogo = ({ label, sx, ...props }: BoxProps<'img'> & { label?: string }) => (
    <Box
        component="img"
        src={duskreaderIcon}
        alt={label ?? ''}
        aria-hidden={label ? undefined : true}
        draggable={false}
        {...props}
        sx={[
            { width: '1em', height: '1em', borderRadius: '22%', display: 'block' },
            ...(Array.isArray(sx) ? sx : [sx]),
        ]}
    />
);
