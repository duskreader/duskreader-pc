/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Rows of the collection lists that can be dragged by a handle, like Suwayomi's category settings (dnd-kit), and moved
// with Move up and Move down buttons, so the order can be changed with the keyboard too.

import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import DragHandleIcon from '@mui/icons-material/DragHandle';
import { useSortable } from '@dnd-kit/sortable';
import type { UniqueIdentifier } from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { useLingui } from '@lingui/react/macro';
import { CustomTooltip } from '@/base/components/CustomTooltip.tsx';

/**
 * Hidden on screen, read by screen readers, e.g. a note that something moved. The sizes are strings, because MUI reads
 * a plain 1 as 100%, which made the page wider than the window.
 */
export const VISUALLY_HIDDEN = {
    position: 'absolute',
    width: '1px',
    height: '1px',
    overflow: 'hidden',
    clip: 'rect(0 0 0 0)',
    clipPath: 'inset(50%)',
    whiteSpace: 'nowrap',
} as const;

/**
 * Move up and Move down. After a move the same button keeps the focus, or the other one when this one can't be used
 * any more at the end of the list.
 *
 * @param name what moves, for screen readers
 */
export const MoveButtons = ({
    index,
    count,
    name,
    onMove,
}: {
    index: number;
    count: number;
    name: string;
    onMove: (from: number, to: number) => void;
}) => {
    const { t } = useLingui();
    const upRef = useRef<HTMLButtonElement>(null);
    const downRef = useRef<HTMLButtonElement>(null);
    const pendingFocus = useRef<'up' | 'down' | null>(null);

    useEffect(() => {
        const which = pendingFocus.current;
        if (!which) {
            return;
        }
        pendingFocus.current = null;
        const [preferred, other] = which === 'up' ? [upRef, downRef] : [downRef, upRef];
        (preferred.current && !preferred.current.disabled ? preferred : other).current?.focus();
    }, [index]);

    const move = (which: 'up' | 'down') => {
        pendingFocus.current = which;
        onMove(index, which === 'up' ? index - 1 : index + 1);
    };

    const upLabel = t`Move ${name} up`;
    const downLabel = t`Move ${name} down`;

    return (
        <Stack sx={{ flexDirection: 'row', flexShrink: 0 }}>
            <CustomTooltip title={upLabel} disabled={index === 0}>
                <IconButton
                    ref={upRef}
                    aria-label={upLabel}
                    disabled={index === 0}
                    onClick={() => move('up')}
                    size="small"
                >
                    <ArrowUpwardIcon fontSize="small" />
                </IconButton>
            </CustomTooltip>
            <CustomTooltip title={downLabel} disabled={index === count - 1}>
                <IconButton
                    ref={downRef}
                    aria-label={downLabel}
                    disabled={index === count - 1}
                    onClick={() => move('down')}
                    size="small"
                >
                    <ArrowDownwardIcon fontSize="small" />
                </IconButton>
            </CustomTooltip>
        </Stack>
    );
};

/**
 * A row of a sortable list, dragged by its handle. The handle is for the mouse and touch only; keyboard users have
 * the Move buttons, so it is hidden from screen readers.
 */
export const SortableRow = ({ id, label, children }: { id: UniqueIdentifier; label: string; children: ReactNode }) => {
    const { t } = useLingui();
    const { setNodeRef, setActivatorNodeRef, listeners, transform, transition, isDragging } = useSortable({ id });

    return (
        <Paper
            component="li"
            ref={setNodeRef}
            variant="outlined"
            aria-label={label}
            style={{ transform: CSS.Translate.toString(transform), transition }}
            sx={{
                display: 'flex',
                alignItems: 'center',
                gap: { xs: 0.5, sm: 1 },
                p: { xs: 0.5, sm: 1 },
                position: 'relative',
                zIndex: isDragging ? 1 : 'auto',
                opacity: isDragging ? 0.6 : 1,
            }}
        >
            <CustomTooltip title={t`Drag to reorder`}>
                <Box
                    ref={setActivatorNodeRef}
                    {...listeners}
                    aria-hidden
                    data-testid="duskreader-drag-handle"
                    sx={{
                        display: 'flex',
                        alignItems: 'center',
                        alignSelf: 'stretch',
                        px: { xs: 0.5, sm: 1 },
                        cursor: isDragging ? 'grabbing' : 'grab',
                        touchAction: 'none',
                        color: 'text.secondary',
                    }}
                >
                    <DragHandleIcon />
                </Box>
            </CustomTooltip>
            {children}
        </Paper>
    );
};
