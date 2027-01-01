/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import Avatar from '@mui/material/Avatar';
import type { SxProps, Theme } from '@mui/material/styles';
import { getInitials } from '@/features/pornhwadb/PornhwaDb.logic.ts';
import type { PornhwaDbCharacter } from '@/features/pornhwadb/PornhwaDb.types.ts';
import { MUIUtil } from '@/lib/mui/MUI.util.ts';

/**
 * A character's portrait. Shows the initials when there is no picture or it fails to load (Avatar does this by
 * itself when the image errors).
 */
export const PornhwaDbPortrait = ({
    character,
    width,
    height = width,
    decorative = false,
    sx,
}: {
    character: Pick<PornhwaDbCharacter, 'name' | 'image'>;
    width: number;
    height?: number;
    /** Whether the name is already shown next to it, so screen readers don't read it twice */
    decorative?: boolean;
    sx?: SxProps<Theme>;
}) => (
    <Avatar
        variant="rounded"
        src={character.image ?? undefined}
        alt={decorative ? '' : character.name}
        aria-hidden={decorative || undefined}
        slotProps={{ img: { loading: 'lazy', referrerPolicy: 'no-referrer' } }}
        sx={MUIUtil.mergeSx(
            {
                width,
                height,
                fontSize: Math.max(12, Math.round(Math.min(width, height) / 2.6)),
                bgcolor: 'action.selected',
                color: 'text.primary',
            },
            sx,
        )}
    >
        {getInitials(character.name)}
    </Avatar>
);
