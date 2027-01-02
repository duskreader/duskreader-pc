/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import Box from '@mui/material/Box';
import type { SxProps, Theme } from '@mui/material/styles';
import type { CharacterColor } from '@/features/duskreader/characterlines/CharacterLines.logic.ts';

/** The background of something in the colour of a character, which depends on the theme. */
export const getCharacterColorSx = (color: CharacterColor | undefined) => (theme: Theme) => ({
    backgroundColor: color?.light ?? theme.vars.palette.text.disabled,
    ...theme.applyStyles('dark', { backgroundColor: color?.dark ?? theme.vars.palette.text.disabled }),
});

/** Shows which lines next to the chapters belong to a character. */
export const PornhwaDbCharacterDot = ({ color, sx }: { color: CharacterColor | undefined; sx?: SxProps<Theme> }) => (
    <Box
        component="span"
        aria-hidden
        sx={[
            { display: 'inline-block', flexShrink: 0, width: 10, height: 10, borderRadius: '50%' },
            getCharacterColorSx(color),
            ...(Array.isArray(sx) ? sx : [sx]),
        ]}
    />
);
