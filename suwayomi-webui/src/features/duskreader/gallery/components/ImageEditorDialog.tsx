/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.feature.saved.components.ImageEditor): crop and flip an image, starting from what the user did to it before,
// with undo and redo, "Trim borders" and "Original". On a PC the crop box is moved with the mouse or the arrow keys
// instead of fingers, and the image isn't zoomed.
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import BorderClearIcon from '@mui/icons-material/BorderClear';
import CloseIcon from '@mui/icons-material/Close';
import FlipIcon from '@mui/icons-material/Flip';
import RedoIcon from '@mui/icons-material/Redo';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import UndoIcon from '@mui/icons-material/Undo';
import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent, ReactNode } from 'react';
import { useLingui } from '@lingui/react/macro';
import { CustomTooltip } from '@/base/components/CustomTooltip.tsx';
import { Notifications } from '@/base/notification/Notifications.ts';
import { getErrorMessage } from '@/lib/HelperFunctions.ts';
import { SavedRequests } from '@/features/duskreader/saved/Saved.requests.ts';
import type { DuskreaderChapterImage } from '@/features/duskreader/saved/Saved.types.ts';
import type { Area, CropGrab, EditHistory } from '@/features/duskreader/gallery/ImageEdit.logic.ts';
import {
    addEdit,
    canRedo,
    canUndo,
    createHistory,
    currentEdit,
    dragCrop,
    flipEdit,
    fromServerImage,
    getGrabCursor,
    getMinCropSize,
    getTrimRegion,
    grabAt,
    isSameEdit,
    moveCropByKey,
    NO_EDIT,
    redo,
    toArea,
    toImageEdit,
    toPercent,
    toServerEdit,
    trimEdit,
    undo,
} from '@/features/duskreader/gallery/ImageEdit.logic.ts';
import type { LoadedImage } from '@/features/duskreader/gallery/ImageFile.ts';
import { loadSavedImage, readPixels } from '@/features/duskreader/gallery/ImageFile.ts';

/** How near an edge, in CSS pixels, the pointer takes hold of it. */
const GRAB_REACH = 12;

const ARROW_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];

const HANDLES = [
    { top: 0, left: 0 },
    { top: 0, left: '100%' },
    { top: '100%', left: 0 },
    { top: '100%', left: '100%' },
];

/** For screen readers only. */
const VISUALLY_HIDDEN = {
    position: 'absolute',
    width: 1,
    height: 1,
    overflow: 'hidden',
    clip: 'rect(0 0 0 0)',
    whiteSpace: 'nowrap',
} as const;

type Drag = { grab: CropGrab; startX: number; startY: number; startArea: Area };

const EditorButton = ({
    title,
    icon,
    disabled,
    onClick,
}: {
    title: string;
    icon: ReactNode;
    disabled: boolean;
    onClick: () => void;
}) => (
    <Button size="small" startIcon={icon} disabled={disabled} onClick={onClick}>
        {title}
    </Button>
);

/** Crops and flips a saved image. The file stays as it is; only what is shown changes. */
export const ImageEditorDialog = ({
    image,
    title,
    onClose,
}: {
    image: DuskreaderChapterImage;
    /** the image's title in the viewer, so it is clear which image is edited */
    title: string;
    onClose: () => void;
}) => {
    const { t } = useLingui();
    const theme = useTheme();
    const isSmall = useMediaQuery(theme.breakpoints.down('sm'));
    const [loaded, setLoaded] = useState<LoadedImage | null>(null);
    const [isBroken, setIsBroken] = useState(false);
    const [history, setHistory] = useState<EditHistory>(() => createHistory(fromServerImage(image)));
    // the crop while it is dragged or moved with the keys, before it becomes a step of the history
    const [live, setLiveState] = useState<Area | null>(null);
    // the same, for a key release or a pointer release that comes before the next render
    const liveRef = useRef<Area | null>(null);
    const [cursor, setCursor] = useState('default');
    const [message, setMessage] = useState<string | null>(null);
    const [isSaving, setIsSaving] = useState(false);
    const stageRef = useRef<HTMLDivElement>(null);
    const cropRef = useRef<HTMLDivElement>(null);
    const drag = useRef<Drag | null>(null);

    const setLive = (value: Area | null) => {
        liveRef.current = value;
        setLiveState(value);
    };

    useEffect(() => {
        let isCurrent = true;
        let result: LoadedImage | null = null;
        loadSavedImage(image)
            .then((value) => {
                result = value;
                if (isCurrent) {
                    setLoaded(value);
                } else {
                    value.release();
                }
            })
            .catch(() => isCurrent && setIsBroken(true));
        return () => {
            isCurrent = false;
            result?.release();
        };
        // the dialog is opened again for another image
    }, []);

    const edit = currentEdit(history);
    const size = loaded ? { width: loaded.width, height: loaded.height } : null;
    const area = size ? (live ?? toArea(edit, size)) : null;
    const percent = size && area ? toPercent(area, size) : null;

    const show = (newHistory: EditHistory) => {
        setLive(null);
        setMessage(null);
        setHistory(newHistory);
    };

    /** Makes the crop that was dragged or moved with the keys a step of the history. */
    const commit = () => {
        const newArea = liveRef.current;
        if (!newArea || !size) {
            return;
        }
        setLive(null);
        setHistory((previous) => addEdit(previous, toImageEdit(newArea, size, currentEdit(previous).isFlipped)));
    };

    /** The pointer's place on the image, in the image's pixels, and how far [GRAB_REACH] is there. */
    const toImagePoint = (event: PointerEvent) => {
        const rect = stageRef.current?.getBoundingClientRect();
        if (!rect || !size || !rect.width) {
            return null;
        }
        return {
            x: ((event.clientX - rect.left) / rect.width) * size.width,
            y: ((event.clientY - rect.top) / rect.height) * size.height,
            reach: (GRAB_REACH / rect.width) * size.width,
        };
    };

    const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
        const point = toImagePoint(event);
        if (!point || !area || event.button !== 0) {
            return;
        }
        const grab = grabAt(area, point.x, point.y, point.reach);
        if (!grab) {
            return;
        }
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        cropRef.current?.focus({ preventScroll: true });
        setMessage(null);
        drag.current = { grab, startX: point.x, startY: point.y, startArea: area };
    };

    const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
        const point = toImagePoint(event);
        if (!point || !area || !size) {
            return;
        }
        const { current } = drag;
        if (!current) {
            setCursor(getGrabCursor(grabAt(area, point.x, point.y, point.reach)));
            return;
        }
        setLive(
            dragCrop(
                current.startArea,
                current.grab,
                point.x - current.startX,
                point.y - current.startY,
                size,
                getMinCropSize(size),
            ),
        );
    };

    const onPointerUp = () => {
        if (!drag.current) {
            return;
        }
        drag.current = null;
        commit();
    };

    const onCropKeyDown = (event: KeyboardEvent) => {
        if (!area || !size || event.ctrlKey || event.metaKey || event.altKey) {
            return;
        }
        const next = moveCropByKey(area, event.key, event.shiftKey, size);
        if (next) {
            event.preventDefault();
            event.stopPropagation();
            setMessage(null);
            setLive(next);
        }
    };

    const onCropKeyUp = (event: KeyboardEvent) => {
        if (ARROW_KEYS.includes(event.key)) {
            commit();
        }
    };

    const trim = () => {
        if (!loaded || !size) {
            return;
        }
        try {
            const region = getTrimRegion(edit, size);
            const trimmed = trimEdit(edit, size, region, readPixels(loaded, region));
            if (!trimmed || isSameEdit(trimmed, edit)) {
                setMessage(t`No borders to trim`);
                return;
            }
            show(addEdit(history, trimmed));
        } catch (e) {
            Notifications.error(t`Could not trim the image`, getErrorMessage(e));
        }
    };

    const save = async () => {
        setIsSaving(true);
        try {
            await SavedRequests.setImageEdit(image.id, toServerEdit(edit));
            onClose();
        } catch (e) {
            Notifications.error(t`Could not save the image`, getErrorMessage(e));
        } finally {
            setIsSaving(false);
        }
    };

    const onDialogKeyDown = (event: KeyboardEvent) => {
        const isShortcut = event.ctrlKey || event.metaKey;
        if (!isShortcut || !loaded) {
            return;
        }
        const key = event.key.toLowerCase();
        if (key === 'z' && !event.shiftKey) {
            event.preventDefault();
            show(undo(history));
        } else if ((key === 'z' && event.shiftKey) || key === 'y') {
            event.preventDefault();
            show(redo(history));
        }
    };

    const isReady = !!loaded;
    const ratio = size ? size.width / size.height : 3 / 4;
    const maxHeight = isSmall ? 'calc(100vh - 300px)' : '60vh';
    // what is kept once a drag or a key press ends, for screen readers
    const kept = size ? toPercent(toArea(edit, size), size) : null;
    const widthPercent = kept ? Math.round(kept.right - kept.left) : 0;
    const heightPercent = kept ? Math.round(kept.bottom - kept.top) : 0;

    return (
        <Dialog
            open
            onClose={onClose}
            onKeyDown={onDialogKeyDown}
            fullScreen={isSmall}
            fullWidth
            maxWidth="md"
            aria-labelledby="duskreader-image-editor-title"
            aria-describedby="duskreader-image-editor-image"
        >
            {/* its own id, so the dialog is named "Edit image" alone */}
            <DialogTitle
                id="duskreader-image-editor-heading"
                sx={{ display: 'flex', alignItems: 'center', gap: 1, pr: 1 }}
            >
                <Stack sx={{ flexGrow: 1, minWidth: 0 }}>
                    <Typography id="duskreader-image-editor-title" component="span" variant="inherit">
                        {t`Edit image`}
                    </Typography>
                    <Typography
                        id="duskreader-image-editor-image"
                        component="span"
                        variant="body2"
                        sx={{ color: 'text.secondary', overflowWrap: 'anywhere' }}
                    >
                        {title}
                    </Typography>
                </Stack>
                <CustomTooltip title={t`Close`}>
                    <IconButton aria-label={t`Close`} onClick={onClose}>
                        <CloseIcon />
                    </IconButton>
                </CustomTooltip>
            </DialogTitle>
            <DialogContent sx={{ px: { xs: 1, sm: 3 } }}>
                <Stack sx={{ alignItems: 'center', gap: 1 }}>
                    {!loaded && !isBroken && <CircularProgress aria-label={t`Loading the image`} sx={{ my: 8 }} />}
                    {isBroken && <Typography sx={{ my: 8 }}>{t`This image can't be shown`}</Typography>}
                    {loaded && percent && (
                        <Box
                            ref={stageRef}
                            onPointerDown={onPointerDown}
                            onPointerMove={onPointerMove}
                            onPointerUp={onPointerUp}
                            onPointerCancel={onPointerUp}
                            sx={{
                                position: 'relative',
                                overflow: 'hidden',
                                aspectRatio: `${ratio}`,
                                width: `min(100%, calc(${maxHeight} * ${ratio}))`,
                                touchAction: 'none',
                                userSelect: 'none',
                                cursor,
                                bgcolor: 'action.hover',
                            }}
                        >
                            <Box
                                component="img"
                                src={loaded.element.src}
                                alt=""
                                draggable={false}
                                sx={{
                                    display: 'block',
                                    width: '100%',
                                    height: '100%',
                                    transform: edit.isFlipped ? 'scaleX(-1)' : undefined,
                                    pointerEvents: 'none',
                                }}
                            />
                            <Box
                                ref={cropRef}
                                tabIndex={0}
                                role="group"
                                aria-label={t`Crop area`}
                                aria-describedby="duskreader-image-editor-keys"
                                onKeyDown={onCropKeyDown}
                                onKeyUp={onCropKeyUp}
                                onBlur={commit}
                                sx={{
                                    position: 'absolute',
                                    left: `${percent.left}%`,
                                    top: `${percent.top}%`,
                                    width: `${percent.right - percent.left}%`,
                                    height: `${percent.bottom - percent.top}%`,
                                    border: '2px solid #fff',
                                    // darkens what is cut off, and shows the box on white pages too
                                    boxShadow: '0 0 0 1px rgba(0, 0, 0, 0.6), 0 0 0 100vmax rgba(0, 0, 0, 0.55)',
                                    outline: 'none',
                                    '&:focus-visible': {
                                        borderColor: theme.palette.primary.light,
                                        borderStyle: 'dashed',
                                    },
                                }}
                            >
                                {HANDLES.map((handle) => (
                                    <Box
                                        key={`${handle.top}-${handle.left}`}
                                        aria-hidden
                                        sx={{
                                            position: 'absolute',
                                            ...handle,
                                            width: 14,
                                            height: 14,
                                            ml: '-7px',
                                            mt: '-7px',
                                            borderRadius: '50%',
                                            bgcolor: '#fff',
                                            border: '2px solid rgba(0, 0, 0, 0.6)',
                                            pointerEvents: 'none',
                                        }}
                                    />
                                ))}
                            </Box>
                        </Box>
                    )}
                    <Typography
                        id="duskreader-image-editor-keys"
                        variant="caption"
                        sx={{ color: 'text.secondary', textAlign: 'center' }}
                    >
                        {t`Drag the crop area or its edges. With the keyboard, the arrow keys move it and Shift with the arrow keys changes its size.`}
                    </Typography>
                    <Box role="status" sx={VISUALLY_HIDDEN}>
                        {isReady && t`Keeps ${widthPercent}% of the width and ${heightPercent}% of the height`}
                    </Box>
                    {message && (
                        <Typography role="status" variant="body2" sx={{ color: 'warning.main' }}>
                            {message}
                        </Typography>
                    )}
                    <Stack
                        component="ul"
                        aria-label={t`Editing`}
                        sx={{
                            flexDirection: 'row',
                            flexWrap: 'wrap',
                            justifyContent: 'center',
                            gap: 0.5,
                            p: 0,
                            m: 0,
                            listStyle: 'none',
                        }}
                    >
                        {[
                            {
                                title: t`Undo`,
                                icon: <UndoIcon />,
                                disabled: !isReady || !canUndo(history),
                                onClick: () => show(undo(history)),
                            },
                            {
                                title: t`Redo`,
                                icon: <RedoIcon />,
                                disabled: !isReady || !canRedo(history),
                                onClick: () => show(redo(history)),
                            },
                            {
                                title: t`Flip`,
                                icon: <FlipIcon />,
                                disabled: !isReady,
                                onClick: () => show(addEdit(history, flipEdit(edit))),
                            },
                            { title: t`Trim borders`, icon: <BorderClearIcon />, disabled: !isReady, onClick: trim },
                            {
                                title: t`Original`,
                                icon: <RestartAltIcon />,
                                disabled: !isReady || isSameEdit(edit, NO_EDIT),
                                onClick: () => show(addEdit(history, NO_EDIT)),
                            },
                        ].map((button) => (
                            <Box component="li" key={button.title}>
                                <EditorButton {...button} />
                            </Box>
                        ))}
                    </Stack>
                </Stack>
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}>{t`Cancel`}</Button>
                <Button variant="contained" onClick={save} disabled={!isReady || isSaving}>
                    {t`Save`}
                </Button>
            </DialogActions>
        </Dialog>
    );
};
