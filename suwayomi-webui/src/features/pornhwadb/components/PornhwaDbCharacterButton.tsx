/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import ButtonBase from '@mui/material/ButtonBase';
import Typography from '@mui/material/Typography';
import { TypographyMaxLines } from '@/base/components/texts/TypographyMaxLines.tsx';
import { getCharacterColor } from '@/features/duskreader/characterlines/CharacterLines.logic.ts';
import { PornhwaDbCharacterDot } from '@/features/pornhwadb/components/PornhwaDbCharacterDot.tsx';
import { PornhwaDbCharacterPeek } from '@/features/pornhwadb/components/PornhwaDbCharacterPeek.tsx';
import { PornhwaDbPortrait } from '@/features/pornhwadb/components/PornhwaDbPortrait.tsx';
import type { PornhwaDbCharacter } from '@/features/pornhwadb/PornhwaDb.types.ts';

export const PornhwaDbCharacterButton = ({
    character,
    index,
    sceneCount,
    selected,
    onToggle,
}: {
    character: PornhwaDbCharacter;
    /** Among all characters of the series, which decides the colour */
    index: number;
    sceneCount: number;
    selected: boolean;
    onToggle: () => void;
}) => (
    <PornhwaDbCharacterPeek character={character} sceneCount={sceneCount}>
        <ButtonBase
            focusRipple
            aria-pressed={selected}
            onClick={onToggle}
            sx={{
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'flex-start',
                gap: 0.5,
                p: 0.75,
                minWidth: 0,
                width: '100%',
                borderRadius: 1,
                border: 2,
                borderColor: selected ? 'primary.main' : 'transparent',
                bgcolor: selected ? 'action.selected' : undefined,
                textAlign: 'center',
                '&:hover': { bgcolor: selected ? 'action.selected' : 'action.hover' },
                '&.Mui-focusVisible': {
                    outline: 2,
                    outlineColor: 'primary.main',
                    outlineOffset: 2,
                },
            }}
        >
            <PornhwaDbPortrait character={character} width={64} height={72} decorative />
            <TypographyMaxLines
                lines={2}
                variant="body2"
                sx={{ width: '100%', fontWeight: selected ? 'bold' : undefined }}
            >
                {!!sceneCount && <PornhwaDbCharacterDot color={getCharacterColor(index)} sx={{ mr: 0.5 }} />}
                {character.name}
            </TypographyMaxLines>
            {character.role && (
                <Typography variant="caption" noWrap sx={{ width: '100%', color: 'text.secondary' }}>
                    {character.role}
                </Typography>
            )}
        </ButtonBase>
    </PornhwaDbCharacterPeek>
);
