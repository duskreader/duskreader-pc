/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// The grid of the Images page, shared with a series' images.

import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import ZoomInIcon from '@mui/icons-material/ZoomIn';
import ZoomOutIcon from '@mui/icons-material/ZoomOut';
import type { ReactNode } from 'react';
import { useLingui } from '@lingui/react/macro';
import { CustomTooltip } from '@/base/components/CustomTooltip.tsx';
import type { GridSizes } from '@/features/duskreader/gallery/Gallery.logic.ts';
import { canGrow, canShrink, clampGridSize } from '@/features/duskreader/gallery/Gallery.logic.ts';

/** Between tiles, in CSS pixels. */
export const GAP = 4;

/** A grid of tiles, [columns] beside each other. */
export const Grid = ({ label, columns, children }: { label: string; columns: number; children: ReactNode }) => (
    <Box
        component="ul"
        aria-label={label}
        sx={{
            display: 'grid',
            gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
            gap: `${GAP}px`,
            p: 0,
            m: 0,
            listStyle: 'none',
        }}
    >
        {children}
    </Box>
);

/** The Smaller and Larger buttons, which step through the grid's sizes. */
export const SizeButtons = ({
    sizes,
    size,
    onChange,
    isAlbums,
}: {
    sizes: GridSizes;
    size: number;
    onChange: (size: number) => void;
    isAlbums: boolean;
}) => {
    const { t } = useLingui();
    const smaller = isAlbums ? t`Smaller albums` : t`Smaller images`;
    const larger = isAlbums ? t`Larger albums` : t`Larger images`;
    const current = clampGridSize(sizes, size);
    return (
        <Stack sx={{ flexDirection: 'row' }}>
            <CustomTooltip title={smaller}>
                <span>
                    <IconButton
                        aria-label={smaller}
                        onClick={() => onChange(current - 1)}
                        disabled={!canShrink(sizes, size)}
                    >
                        <ZoomOutIcon />
                    </IconButton>
                </span>
            </CustomTooltip>
            <CustomTooltip title={larger}>
                <span>
                    <IconButton
                        aria-label={larger}
                        onClick={() => onChange(current + 1)}
                        disabled={!canGrow(sizes, size)}
                    >
                        <ZoomInIcon />
                    </IconButton>
                </span>
            </CustomTooltip>
        </Stack>
    );
};
