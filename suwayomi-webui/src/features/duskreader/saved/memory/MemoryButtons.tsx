/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.feature.saved.components.SavedButtons): an image button with the number of images and a note button when
// there is a note; holding them shows a quick look. Here the quick look shows on hover and keyboard focus, and after a
// long press on a touch screen.
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import EditNoteIcon from '@mui/icons-material/EditNote';
import { useState } from 'react';
import type { ReactElement, ReactNode, SyntheticEvent } from 'react';
import { useLingui } from '@lingui/react/macro';
import { getImagesOf, getNotesOf } from '@/features/duskreader/saved/Bookmarks.logic.ts';
import { useSavedData } from '@/features/duskreader/saved/Saved.requests.ts';
import type { DuskreaderChapterImage, DuskreaderSavedData } from '@/features/duskreader/saved/Saved.types.ts';
import { QUICK_LOOK_IMAGES } from '@/features/duskreader/saved/memory/Memory.logic.ts';
import { CroppedImage } from '@/features/duskreader/saved/memory/CroppedImage.tsx';
import { MemoryDialog } from '@/features/duskreader/saved/memory/MemoryDialog.tsx';

/** Keeps clicks and presses from reaching a chapter card around the buttons, which would open the reader. */
const stop = (event: SyntheticEvent) => {
    event.stopPropagation();
};

const QuickLook = ({ title, children }: { title: ReactNode; children: ReactElement }) => (
    <Tooltip
        title={title}
        enterDelay={250}
        enterTouchDelay={400}
        leaveTouchDelay={4000}
        slotProps={{
            tooltip: {
                sx: {
                    maxWidth: 'none',
                    p: 1.25,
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

const ImagesQuickLook = ({ images }: { images: DuskreaderChapterImage[] }) => {
    const shown = images.slice(0, QUICK_LOOK_IMAGES);
    // fewer images are shown larger, as on Android
    const width = shown.length === 1 ? 240 : 110;
    return (
        <Stack sx={{ gap: 0.75 }}>
            <Box
                sx={{
                    display: 'grid',
                    gridTemplateColumns: `repeat(${Math.min(shown.length, 3)}, ${width}px)`,
                    gap: 0.75,
                }}
            >
                {shown.map((image) => (
                    <Box key={image.id} sx={{ borderRadius: 1, overflow: 'hidden' }}>
                        <CroppedImage image={image} alt="" maxHeight={`${(width * 4) / 3}px`} />
                    </Box>
                ))}
            </Box>
            {images.length > shown.length && (
                <Typography
                    variant="body2"
                    sx={{ fontWeight: 'bold' }}
                >{`+${images.length - shown.length}`}</Typography>
            )}
        </Stack>
    );
};

/**
 * The image and note buttons of a chapter or scene; both open its images and notes.
 *
 * @param label what they are on, for screen readers, e.g. "chapter 3"
 * @param title the dialog's title, e.g. "Chapter 3"
 * @param chapterNumbers the chapters it covers, the first one first
 * @param saved the entry's notes and images when the caller has them already, like the Bookmarks page
 */
export const MemoryButtons = ({
    mangaId,
    label,
    title,
    description,
    chapterNumbers,
    saved: givenSaved,
}: {
    mangaId: number;
    label: string;
    title: string;
    description?: string | null;
    chapterNumbers: number[];
    saved?: Pick<DuskreaderSavedData, 'notes' | 'images'>;
}) => {
    const { t } = useLingui();
    const { data } = useSavedData(mangaId, { skip: !!givenSaved });
    const saved = givenSaved ?? data?.duskreaderSaved;
    const [isOpen, setIsOpen] = useState(false);
    const images = getImagesOf(saved?.images ?? [], chapterNumbers);
    const notes = getNotesOf(saved?.notes ?? [], chapterNumbers);
    const count = images.length;
    const open = (event: SyntheticEvent) => {
        // a chapter card is a link, so the click mustn't follow it either
        event.stopPropagation();
        event.preventDefault();
        setIsOpen(true);
    };

    const imagesLabel = count ? t`Images of ${label} (${count})` : t`Add images or a note to ${label}`;
    const imagesButton = (
        <IconButton
            aria-label={imagesLabel}
            onClick={open}
            size="small"
            sx={{ color: count ? 'text.primary' : 'text.secondary', gap: 0.25 }}
        >
            <ImageOutlinedIcon fontSize="small" />
            {!!count && (
                <Typography component="span" variant="caption" sx={{ fontWeight: 'bold', lineHeight: 1 }} aria-hidden>
                    {count}
                </Typography>
            )}
        </IconButton>
    );

    return (
        <Box
            onClick={stop}
            onMouseDown={stop}
            onPointerDown={stop}
            onTouchStart={stop}
            onKeyDown={stop}
            onContextMenu={stop}
            sx={{ display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}
        >
            <QuickLook title={count ? <ImagesQuickLook images={images} /> : imagesLabel}>{imagesButton}</QuickLook>
            {!!notes.length && (
                <QuickLook
                    title={
                        <Typography
                            variant="body2"
                            sx={{
                                whiteSpace: 'pre-line',
                                maxWidth: 320,
                                display: '-webkit-box',
                                WebkitLineClamp: 14,
                                WebkitBoxOrient: 'vertical',
                                overflow: 'hidden',
                            }}
                        >
                            {notes.join('\n\n')}
                        </Typography>
                    }
                >
                    <IconButton
                        aria-label={t`Note of ${label}`}
                        onClick={open}
                        size="small"
                        sx={{ color: 'text.primary' }}
                    >
                        <EditNoteIcon fontSize="small" />
                    </IconButton>
                </QuickLook>
            )}
            <MemoryDialog
                open={isOpen}
                onClose={() => setIsOpen(false)}
                mangaId={mangaId}
                title={title}
                description={description}
                chapterNumbers={chapterNumbers}
                saved={givenSaved}
            />
        </Box>
    );
};
