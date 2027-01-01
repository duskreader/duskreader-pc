/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import type { ReactNode } from 'react';
import { CharacterLinesColumn } from '@/features/duskreader/characterlines/CharacterLinesColumn.tsx';
import type { CharacterLineSegment, CharacterLines } from '@/features/duskreader/characterlines/useCharacterLines.ts';

/** Puts a row of the chapter list next to its character lines, or shows it as it is when there are no lines. */
export const CharacterLinesRow = ({
    lines,
    segments,
    topInset,
    children,
}: {
    lines: CharacterLines | null | undefined;
    segments: CharacterLineSegment[] | undefined;
    topInset?: number;
    children: ReactNode;
}) => {
    if (!lines) {
        return children;
    }

    return (
        <Stack sx={{ flexDirection: 'row', alignItems: 'stretch' }}>
            <CharacterLinesColumn lines={lines} segments={segments ?? []} topInset={topInset} />
            <Box sx={{ flexGrow: 1, minWidth: 0 }}>{children}</Box>
        </Stack>
    );
};
