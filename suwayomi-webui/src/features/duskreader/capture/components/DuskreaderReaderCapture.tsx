/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// The behaviour follows Duskreader for Android, https://github.com/duskreader/duskreader
// (eu.kanade.presentation.reader.ReaderPageActionsDialog: "Crop and save" and "Save to chapter images" when a page is
// held).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

// Everything of saving panels that lives in the reader's screen, put there by one line in Suwayomi's Reader.tsx: the
// crop screen, the menu of a page (right click, or holding it on a touch screen) and opening a saved image's page.

import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import CropIcon from '@mui/icons-material/Crop';
import PhotoLibraryIcon from '@mui/icons-material/PhotoLibrary';
import { useEffect, useState } from 'react';
import { useLingui } from '@lingui/react/macro';
import { defaultPromiseErrorHandler } from '@/lib/DefaultPromiseErrorHandler.ts';
import { coerceIn } from '@/features/duskreader/capture/Capture.logic.ts';
import { CaptureService } from '@/features/duskreader/capture/CaptureService.tsx';
import { CaptureStore, useOpenCrop } from '@/features/duskreader/capture/CaptureStore.ts';
import { getImageRect, getPageUrlOf } from '@/features/duskreader/capture/CaptureReader.ts';
import { useScrollToPageOffset } from '@/features/duskreader/capture/OpenPage.ts';
import { PageCropDialog } from '@/features/duskreader/capture/components/PageCropDialog.tsx';

const LONG_PRESS_MS = 500;
const MOVE_TOLERANCE = 10;

type PageMenu = { x: number; y: number; url: string; offset: number };

/** The page image under a point of the screen, with how far down it the point is. */
const getPageAt = (target: EventTarget | null, x: number, y: number): PageMenu | null => {
    const element = target instanceof Element ? target : null;
    const url = getPageUrlOf(element);
    if (!url || !element) {
        return null;
    }
    const rect = element instanceof HTMLImageElement ? getImageRect(element) : element.getBoundingClientRect();
    return { x, y, url, offset: coerceIn((y - rect.top) / (rect.bottom - rect.top || 1), 0, 1) };
};

/** Keeps a click from reaching the page. */
const swallow = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
};

/** Opens the menu of a page on a right click, and when a finger holds a page. */
const usePageMenu = (): [PageMenu | null, () => void] => {
    const [menu, setMenu] = useState<PageMenu | null>(null);

    useEffect(() => {
        let pressTimer: number | null = null;
        let pressStart: { x: number; y: number } | null = null;

        const cancelPress = () => {
            if (pressTimer !== null) {
                window.clearTimeout(pressTimer);
            }
            pressTimer = null;
            pressStart = null;
        };

        // the click that ends a hold would turn the page or open the reader's menu
        const swallowNextClick = () => {
            document.addEventListener('click', swallow, { capture: true, once: true });
            window.setTimeout(() => document.removeEventListener('click', swallow, { capture: true }), 800);
        };

        const onContextMenu = (event: MouseEvent) => {
            const page = getPageAt(event.target, event.clientX, event.clientY);
            if (!page) {
                return;
            }
            event.preventDefault();
            cancelPress();
            setMenu(page);
        };

        // browsers on phones don't all send a context menu event for a held finger
        const onPointerDown = (event: PointerEvent) => {
            cancelPress();
            if (event.pointerType !== 'touch') {
                return;
            }
            const page = getPageAt(event.target, event.clientX, event.clientY);
            if (!page) {
                return;
            }
            pressStart = { x: event.clientX, y: event.clientY };
            pressTimer = window.setTimeout(() => {
                pressTimer = null;
                swallowNextClick();
                setMenu(page);
            }, LONG_PRESS_MS);
        };

        const onPointerMove = (event: PointerEvent) => {
            if (pressStart && Math.hypot(event.clientX - pressStart.x, event.clientY - pressStart.y) > MOVE_TOLERANCE) {
                cancelPress();
            }
        };

        document.addEventListener('contextmenu', onContextMenu);
        document.addEventListener('pointerdown', onPointerDown, { passive: true });
        document.addEventListener('pointermove', onPointerMove, { passive: true });
        document.addEventListener('pointerup', cancelPress, { passive: true });
        document.addEventListener('pointercancel', cancelPress, { passive: true });
        return () => {
            cancelPress();
            document.removeEventListener('contextmenu', onContextMenu);
            document.removeEventListener('pointerdown', onPointerDown);
            document.removeEventListener('pointermove', onPointerMove);
            document.removeEventListener('pointerup', cancelPress);
            document.removeEventListener('pointercancel', cancelPress);
        };
    }, []);

    return [menu, () => setMenu(null)];
};

export const DuskreaderReaderCapture = () => {
    const { t } = useLingui();
    const crop = useOpenCrop();
    const [menu, closeMenu] = usePageMenu();
    useScrollToPageOffset();

    // a crop doesn't stay open for another chapter or series
    useEffect(() => () => CaptureStore.closeCrop(), []);

    return (
        <>
            <Menu
                open={!!menu}
                onClose={closeMenu}
                anchorReference="anchorPosition"
                anchorPosition={menu ? { top: menu.y, left: menu.x } : undefined}
                slotProps={{ list: { 'aria-label': t`Page` } }}
            >
                <MenuItem
                    onClick={() => {
                        closeMenu();
                        if (menu) {
                            CaptureService.openCropOfPage(menu.url, menu.offset);
                        }
                    }}
                >
                    <ListItemIcon>
                        <CropIcon fontSize="small" />
                    </ListItemIcon>
                    <ListItemText primary={t`Crop and save`} />
                </MenuItem>
                <MenuItem
                    onClick={() => {
                        closeMenu();
                        if (menu) {
                            CaptureService.saveWholePage(menu.url).catch(
                                defaultPromiseErrorHandler('DuskreaderReaderCapture::saveWholePage'),
                            );
                        }
                    }}
                >
                    <ListItemIcon>
                        <PhotoLibraryIcon fontSize="small" />
                    </ListItemIcon>
                    <ListItemText primary={t`Save to chapter images`} />
                </MenuItem>
            </Menu>
            {crop && <PageCropDialog crop={crop} onClose={CaptureStore.closeCrop} />}
        </>
    );
};
