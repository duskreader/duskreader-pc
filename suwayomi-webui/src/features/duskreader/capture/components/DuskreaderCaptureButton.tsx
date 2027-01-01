/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// The behaviour follows Duskreader for Android, https://github.com/duskreader/duskreader
// (ReaderTopBar's camera action and mihon.feature.pagecrop.CaptureButton): a tap saves what's on screen, holding it
// crops. On a PC the arrow next to it, or a right click, lists all three ways to save.
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';
import CropIcon from '@mui/icons-material/Crop';
import PhotoCameraIcon from '@mui/icons-material/PhotoCamera';
import PhotoLibraryIcon from '@mui/icons-material/PhotoLibrary';
import type { PointerEvent, SyntheticEvent } from 'react';
import { useRef, useState } from 'react';
import { useLingui } from '@lingui/react/macro';
import { CustomTooltip } from '@/base/components/CustomTooltip.tsx';
import { defaultPromiseErrorHandler } from '@/lib/DefaultPromiseErrorHandler.ts';
import { CaptureService } from '@/features/duskreader/capture/CaptureService.tsx';

const LONG_PRESS_MS = 500;

const captureScreen = () => {
    CaptureService.captureScreen().catch(defaultPromiseErrorHandler('DuskreaderCaptureButton::capture'));
};

const saveWholePage = () => {
    CaptureService.saveWholePage().catch(defaultPromiseErrorHandler('DuskreaderCaptureButton::saveWholePage'));
};

/**
 * The camera button of the reader's top bar.
 *
 * @param variant "split": the camera saves what's on screen and the arrow opens the list (desktop bar); "menu": the
 * camera opens the list, for the narrow bar on phones
 */
export const DuskreaderCaptureButton = ({ variant = 'split' }: { variant?: 'split' | 'menu' }) => {
    const { t } = useLingui();
    const anchorRef = useRef<HTMLDivElement | null>(null);
    const [isMenuOpen, setIsMenuOpen] = useState(false);
    const pressTimerRef = useRef<number | null>(null);
    const wasLongPressRef = useRef(false);

    const openMenu = (event: SyntheticEvent) => {
        event.preventDefault();
        event.stopPropagation();
        setIsMenuOpen(true);
    };

    const pick = (action: () => void) => () => {
        setIsMenuOpen(false);
        action();
    };

    const cancelPress = () => {
        if (pressTimerRef.current !== null) {
            window.clearTimeout(pressTimerRef.current);
            pressTimerRef.current = null;
        }
    };

    // holding the camera crops, as on Android; a mouse has the arrow and the right click for that
    const onPointerDown = (event: PointerEvent) => {
        wasLongPressRef.current = false;
        if (event.pointerType === 'mouse') {
            return;
        }
        cancelPress();
        pressTimerRef.current = window.setTimeout(() => {
            pressTimerRef.current = null;
            wasLongPressRef.current = true;
            CaptureService.openCropOfScreen();
        }, LONG_PRESS_MS);
    };

    const onCameraClick = (event: SyntheticEvent) => {
        cancelPress();
        if (wasLongPressRef.current) {
            wasLongPressRef.current = false;
            return;
        }
        if (variant === 'menu') {
            openMenu(event);
            return;
        }
        captureScreen();
    };

    const cameraLabel = variant === 'menu' ? t`Save an image of this page` : t`Save what's on screen`;

    return (
        <Box
            ref={anchorRef}
            onContextMenu={openMenu}
            sx={{ display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}
        >
            <CustomTooltip title={cameraLabel}>
                <IconButton
                    aria-label={cameraLabel}
                    aria-haspopup={variant === 'menu' ? 'menu' : undefined}
                    aria-expanded={variant === 'menu' ? isMenuOpen : undefined}
                    onClick={onCameraClick}
                    onPointerDown={onPointerDown}
                    onPointerUp={cancelPress}
                    onPointerLeave={cancelPress}
                    onPointerCancel={cancelPress}
                    color="inherit"
                >
                    <PhotoCameraIcon />
                </IconButton>
            </CustomTooltip>
            {variant === 'split' && (
                <CustomTooltip title={t`More ways to save`}>
                    <IconButton
                        aria-label={t`More ways to save an image`}
                        aria-haspopup="menu"
                        aria-expanded={isMenuOpen}
                        onClick={openMenu}
                        size="small"
                        color="inherit"
                        sx={{ ml: -1, px: 0 }}
                    >
                        <ArrowDropDownIcon fontSize="small" />
                    </IconButton>
                </CustomTooltip>
            )}
            <Menu
                open={isMenuOpen}
                anchorEl={anchorRef.current}
                onClose={() => setIsMenuOpen(false)}
                slotProps={{ list: { 'aria-label': t`Save an image of this page` } }}
            >
                <MenuItem onClick={pick(captureScreen)}>
                    <ListItemIcon>
                        <PhotoCameraIcon fontSize="small" />
                    </ListItemIcon>
                    <ListItemText primary={t`Save what's on screen`} />
                </MenuItem>
                <MenuItem onClick={pick(() => CaptureService.openCropOfScreen())}>
                    <ListItemIcon>
                        <CropIcon fontSize="small" />
                    </ListItemIcon>
                    <ListItemText primary={t`Crop and save`} />
                </MenuItem>
                <MenuItem onClick={pick(saveWholePage)}>
                    <ListItemIcon>
                        <PhotoLibraryIcon fontSize="small" />
                    </ListItemIcon>
                    <ListItemText primary={t`Save whole page`} />
                </MenuItem>
            </Menu>
        </Box>
    );
};
