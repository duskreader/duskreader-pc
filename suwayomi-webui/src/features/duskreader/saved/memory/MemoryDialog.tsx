/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.feature.saved.components.MemorySheet): the images and the note of a chapter, or of the chapters of a scene,
// with chips to pick which chapter gets new ones, and a note that saves itself after a short pause in typing.
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import AddPhotoAlternateIcon from '@mui/icons-material/AddPhotoAlternate';
import { useEffect, useRef, useState } from 'react';
import type { ClipboardEvent, DragEvent } from 'react';
import { useLingui } from '@lingui/react/macro';
import { Notifications } from '@/base/notification/Notifications.ts';
import { getErrorMessage } from '@/lib/HelperFunctions.ts';
import { formatChapter } from '@/features/pornhwadb/PornhwaDb.logic.ts';
import { getImagesOf, isSameChapter } from '@/features/duskreader/saved/Bookmarks.logic.ts';
import { SavedRequests, useSavedData } from '@/features/duskreader/saved/Saved.requests.ts';
import type { DuskreaderSavedData } from '@/features/duskreader/saved/Saved.types.ts';
import {
    ACCEPTED_IMAGE_TYPES,
    getImageFileProblem,
    MAX_IMAGE_BYTES,
} from '@/features/duskreader/saved/memory/Memory.logic.ts';
import { CroppedImage } from '@/features/duskreader/saved/memory/CroppedImage.tsx';
import { ImageViewer, useImageTitle } from '@/features/duskreader/saved/memory/ImageViewer.tsx';
import { useImagePageLink } from '@/features/duskreader/capture/OpenPage.ts';

const TYPING_PAUSE_MS = 400;

type NoteState = 'saved' | 'saving' | 'failed';

/** The note of one chapter; it saves itself after a pause in typing, and when it closes. */
const NoteField = ({ mangaId, chapterNumber, note }: { mangaId: number; chapterNumber: number; note: string }) => {
    const { t } = useLingui();
    const [text, setText] = useState(note);
    const [state, setState] = useState<NoteState>('saved');
    const savedText = useRef(note);
    const latestText = useRef(note);
    latestText.current = text;

    const save = async (value: string) => {
        if (value.trim() === savedText.current.trim()) {
            setState('saved');
            return;
        }
        savedText.current = value;
        setState('saving');
        try {
            await SavedRequests.setNote(mangaId, chapterNumber, value);
            setState('saved');
        } catch (e) {
            savedText.current = '';
            setState('failed');
            Notifications.error(t`Could not save the note`, getErrorMessage(e));
        }
    };

    useEffect(() => {
        const timer = setTimeout(() => save(text), TYPING_PAUSE_MS);
        return () => clearTimeout(timer);
        // save only reads refs and the chapter, which the key keeps
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [text]);

    // saves what was typed last when the dialog closes or another chapter is picked
    useEffect(
        () => () => {
            if (latestText.current.trim() !== savedText.current.trim()) {
                SavedRequests.setNote(mangaId, chapterNumber, latestText.current).catch((e) =>
                    Notifications.error(t`Could not save the note`, getErrorMessage(e)),
                );
            }
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [],
    );

    const number = formatChapter(chapterNumber);
    let helperText = ' ';
    if (state === 'saving') {
        helperText = t`Saving…`;
    } else if (state === 'failed') {
        helperText = t`Not saved`;
    } else if (text.trim()) {
        helperText = t`Saved`;
    }

    return (
        <TextField
            label={t`Note for chapter ${number}`}
            value={text}
            onChange={(event) => setText(event.target.value)}
            multiline
            minRows={3}
            maxRows={14}
            fullWidth
            helperText={helperText}
            error={state === 'failed'}
        />
    );
};

const filesOf = (items: DataTransferItemList | FileList | null | undefined): File[] => {
    if (!items) {
        return [];
    }
    if (items instanceof FileList) {
        return [...items];
    }
    return [...items]
        .filter((item) => item.kind === 'file')
        .map((item) => item.getAsFile())
        .filter((file): file is File => file !== null);
};

/**
 * The images and notes of a chapter or scene.
 *
 * @param title e.g. "Chapter 3" or "Scene in chapters 3–5"
 * @param chapterNumbers the chapters it covers; the first gets new images and its note shows first
 * @param saved the entry's notes and images when the caller has them already
 */
export const MemoryDialog = ({
    open,
    onClose,
    mangaId,
    title,
    description,
    chapterNumbers,
    saved: givenSaved,
}: {
    open: boolean;
    onClose: () => void;
    mangaId: number;
    title: string;
    description?: string | null;
    chapterNumbers: number[];
    saved?: Pick<DuskreaderSavedData, 'notes' | 'images'>;
}) => {
    const { t } = useLingui();
    const theme = useTheme();
    const isSmall = useMediaQuery(theme.breakpoints.down('sm'));
    const getImageTitle = useImageTitle();
    const { data } = useSavedData(mangaId, { skip: !!givenSaved || !open });
    const saved = givenSaved ?? data?.duskreaderSaved;
    const [chapterNumber, setChapterNumber] = useState(chapterNumbers[0]);
    const [openedId, setOpenedId] = useState<number | null>(null);
    // images saved in the reader open their page
    const getPageLink = useImagePageLink(mangaId, { skip: openedId === null, onlyWithPage: true });
    const [uploadsLeft, setUploadsLeft] = useState(0);
    const inputRef = useRef<HTMLInputElement>(null);

    const images = getImagesOf(saved?.images ?? [], chapterNumbers);
    const note = saved?.notes.find((n) => isSameChapter(n.chapterNumber, chapterNumber))?.text ?? '';
    const selectedChapter = formatChapter(chapterNumber);
    const maxMegabytes = MAX_IMAGE_BYTES / 1024 / 1024;

    const addFiles = async (files: File[]) => {
        if (!files.length) {
            return;
        }
        const accepted = files.filter((file) => {
            const problem = getImageFileProblem(file);
            if (problem === 'type') {
                Notifications.error(t`${file.name} isn't a JPEG, PNG, WebP, GIF or AVIF image`);
            } else if (problem === 'size') {
                Notifications.error(t`${file.name} is larger than ${maxMegabytes} MB`);
            }
            return !problem;
        });
        setUploadsLeft((left) => left + accepted.length);
        // one at a time, in the order they were picked
        for (const file of accepted) {
            try {
                // eslint-disable-next-line no-await-in-loop
                await SavedRequests.addImage(mangaId, chapterNumber, file);
            } catch (e) {
                Notifications.error(t`Could not add ${file.name}`, getErrorMessage(e));
            } finally {
                setUploadsLeft((left) => left - 1);
            }
        }
    };

    const onPaste = (event: ClipboardEvent) => {
        const files = filesOf(event.clipboardData?.items);
        if (files.length) {
            event.preventDefault();
            addFiles(files);
        }
    };

    const onDrop = (event: DragEvent) => {
        const files = filesOf(event.dataTransfer?.files);
        if (files.length) {
            event.preventDefault();
            addFiles(files);
        }
    };

    return (
        <>
            <Dialog
                open={open}
                onClose={onClose}
                fullWidth
                maxWidth="sm"
                fullScreen={isSmall}
                aria-labelledby="duskreader-memory-title"
                slotProps={{ paper: { onPaste, onDrop, onDragOver: (event: DragEvent) => event.preventDefault() } }}
            >
                <DialogTitle id="duskreader-memory-title" sx={{ overflowWrap: 'anywhere' }}>
                    {title}
                </DialogTitle>
                <DialogContent>
                    <Stack sx={{ gap: 2 }}>
                        {description && (
                            <Typography variant="body2" sx={{ whiteSpace: 'pre-line', color: 'text.secondary' }}>
                                {description}
                            </Typography>
                        )}
                        {chapterNumbers.length > 1 && (
                            <Stack
                                role="group"
                                aria-label={t`Chapter for new images and the note`}
                                sx={{ flexDirection: 'row', flexWrap: 'wrap', gap: 0.75 }}
                            >
                                {chapterNumbers.map((number) => {
                                    const selected = isSameChapter(number, chapterNumber);
                                    const label = formatChapter(number);
                                    return (
                                        <Chip
                                            key={number}
                                            label={t`Ch ${label}`}
                                            clickable
                                            aria-pressed={selected}
                                            color={selected ? 'primary' : 'default'}
                                            variant={selected ? 'filled' : 'outlined'}
                                            onClick={() => setChapterNumber(number)}
                                        />
                                    );
                                })}
                            </Stack>
                        )}
                        <Stack sx={{ gap: 1 }}>
                            <Typography variant="subtitle1" component="h3">
                                {t`Images`}
                            </Typography>
                            {!!images.length && (
                                <Box
                                    component="ul"
                                    aria-label={t`Images`}
                                    sx={{
                                        display: 'grid',
                                        gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                                        gap: 1,
                                        p: 0,
                                        m: 0,
                                        listStyle: 'none',
                                    }}
                                >
                                    {images.map((image) => {
                                        const imageTitle = getImageTitle(image);
                                        return (
                                            <li key={image.id}>
                                                <ButtonBase
                                                    onClick={() => setOpenedId(image.id)}
                                                    aria-label={t`Open image: ${imageTitle}`}
                                                    sx={{
                                                        display: 'flex',
                                                        width: '100%',
                                                        aspectRatio: '3 / 4',
                                                        alignItems: 'center',
                                                        justifyContent: 'center',
                                                        overflow: 'hidden',
                                                        borderRadius: 1,
                                                        bgcolor: 'action.hover',
                                                        '&.Mui-focusVisible': {
                                                            outline: 2,
                                                            outlineColor: 'primary.main',
                                                        },
                                                    }}
                                                >
                                                    <CroppedImage image={image} alt="" maxHeight="100%" />
                                                </ButtonBase>
                                            </li>
                                        );
                                    })}
                                </Box>
                            )}
                            {uploadsLeft > 0 && <LinearProgress aria-label={t`Adding images`} />}
                            <Stack
                                sx={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 1.5 }}
                            >
                                <Button
                                    variant="outlined"
                                    startIcon={<AddPhotoAlternateIcon />}
                                    onClick={() => inputRef.current?.click()}
                                >
                                    {chapterNumbers.length > 1
                                        ? t`Add images to chapter ${selectedChapter}`
                                        : t`Add images`}
                                </Button>
                                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                                    {t`You can also paste or drop images here.`}
                                </Typography>
                            </Stack>
                            <input
                                ref={inputRef}
                                type="file"
                                accept={ACCEPTED_IMAGE_TYPES.join(',')}
                                multiple
                                hidden
                                data-testid="duskreader-image-input"
                                onChange={(event) => {
                                    addFiles(filesOf(event.target.files));
                                    // the same file can be picked again
                                    // eslint-disable-next-line no-param-reassign
                                    event.target.value = '';
                                }}
                            />
                        </Stack>
                        {saved && (
                            <NoteField
                                key={chapterNumber}
                                mangaId={mangaId}
                                chapterNumber={chapterNumber}
                                note={note}
                            />
                        )}
                    </Stack>
                </DialogContent>
                <DialogActions>
                    <Button onClick={onClose}>{t`Close`}</Button>
                </DialogActions>
            </Dialog>
            <ImageViewer
                images={images}
                openedId={openedId}
                onOpen={setOpenedId}
                onClose={() => setOpenedId(null)}
                getChapterLink={getPageLink}
            />
        </>
    );
};
