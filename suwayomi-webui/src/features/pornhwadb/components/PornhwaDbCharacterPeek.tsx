/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import type { ReactElement } from 'react';
import { plural } from '@lingui/core/macro';
import { TypographyMaxLines } from '@/base/components/texts/TypographyMaxLines.tsx';
import { PornhwaDbPortrait } from '@/features/pornhwadb/components/PornhwaDbPortrait.tsx';
import type { PornhwaDbCharacter } from '@/features/pornhwadb/PornhwaDb.types.ts';

const PEEK_PORTRAIT_WIDTH = 200;
const PEEK_PORTRAIT_HEIGHT = 240;

/** The enlarged portrait shown while hovering over or focusing a character (like CharacterPeek on Android). */
const PeekContent = ({ character, sceneCount }: { character: PornhwaDbCharacter; sceneCount: number }) => (
    <Stack sx={{ gap: 1, width: PEEK_PORTRAIT_WIDTH }}>
        <PornhwaDbPortrait character={character} width={PEEK_PORTRAIT_WIDTH} height={PEEK_PORTRAIT_HEIGHT} decorative />
        <Stack>
            <Typography variant="subtitle1" component="p" sx={{ fontWeight: 'bold', overflowWrap: 'anywhere' }}>
                {character.name}
            </Typography>
            {character.role && (
                <Typography variant="body2" sx={{ color: 'text.secondary', overflowWrap: 'anywhere' }}>
                    {character.role}
                </Typography>
            )}
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                {plural(sceneCount, { one: 'In # scene', other: 'In # scenes' })}
            </Typography>
        </Stack>
        {character.description && (
            <TypographyMaxLines lines={8} variant="body2" sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>
                {character.description}
            </TypographyMaxLines>
        )}
    </Stack>
);

/** Shows an enlarged portrait with the details of a character while its child is hovered over or focused. */
export const PornhwaDbCharacterPeek = ({
    character,
    sceneCount,
    children,
}: {
    character: PornhwaDbCharacter;
    sceneCount: number;
    children: ReactElement;
}) => (
    <Tooltip
        title={<PeekContent character={character} sceneCount={sceneCount} />}
        placement="bottom-start"
        enterDelay={250}
        enterNextDelay={150}
        describeChild
        slotProps={{
            // after a character is picked with the keyboard it keeps the focus, and so the enlarged portrait stays
            // open; hide it while the character is scrolled out of view instead of letting it cover other content
            popper: { sx: { '&[data-popper-reference-hidden]': { visibility: 'hidden', pointerEvents: 'none' } } },
            tooltip: {
                sx: {
                    p: 1.5,
                    maxWidth: 'none',
                    bgcolor: 'background.paper',
                    color: 'text.primary',
                    boxShadow: 8,
                    border: 1,
                    borderColor: 'divider',
                },
            },
        }}
    >
        {children}
    </Tooltip>
);
