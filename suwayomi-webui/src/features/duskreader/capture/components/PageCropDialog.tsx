/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.feature.pagecrop.PageCropDialog, CropArea, StripImage).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

// The crop screen: the page and the pages around it below each other, with the part to keep picked and everything
// around it darkened. A pointer on the part's edges or corners changes it, inside it moves it, and outside it moves the
// pages; two fingers or the mouse wheel zoom. The keyboard works too: the arrow keys move the part, Shift and the arrow
// keys change its size, + and - zoom, Enter saves and Escape closes.

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { styled, useTheme } from '@mui/material/styles';
import type { KeyboardEvent, PointerEvent } from 'react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useHotkeysContext } from 'react-hotkeys-hook';
import { useLingui } from '@lingui/react/macro';
import { HotkeyScope } from '@/features/hotkeys/Hotkeys.types.ts';
import { defaultPromiseErrorHandler } from '@/lib/DefaultPromiseErrorHandler.ts';
import type { CropGrab, CropView, Point, Rect, Size, StripPart } from '@/features/duskreader/capture/Capture.logic.ts';
import {
    animateStep,
    dragArea,
    getFitTarget,
    getRegion,
    getStripTop,
    getVisiblePageArea,
    getWheelZoom,
    GRAB_REACH,
    grabAt,
    INITIAL_SIZE,
    isEmptyRect,
    isWholeGrab,
    layOutStrip,
    MIN_AREA_SIZE,
    nudgeArea,
    rectCenter,
    resizeArea,
    resizeCropView,
    startCropView,
    toStrip,
    toView,
    transformPage,
} from '@/features/duskreader/capture/Capture.logic.ts';
import type { LoadedImage } from '@/features/duskreader/capture/CaptureService.tsx';
import { CaptureService, loadPageImage } from '@/features/duskreader/capture/CaptureService.tsx';
import type { PageCrop } from '@/features/duskreader/capture/CaptureStore.ts';
import { getScrollElement } from '@/features/duskreader/capture/CaptureReader.ts';

/** The pages that could be opened, around the one the crop was opened on. */
type Strip = { crop: PageCrop; images: LoadedImage[]; parts: StripPart[] };

const KEY_STEP = 10;
const FIT_DELAY = 600;
const ANIMATION_MS = 250;
const KEY_ZOOM = 1.25;
/** A mouse needs less room around an edge than a finger. */
const MOUSE_REACH = 12;

const easeOut = (fraction: number) => 1 - (1 - fraction) ** 3;

const CropCanvas = styled('canvas')(({ theme }) => ({
    display: 'block',
    width: '100%',
    height: '100%',
    outline: 'none',
    '&:focus-visible': {
        outline: `3px solid ${theme.palette.primary.main}`,
        outlineOffset: '-3px',
    },
}));

/**
 * Opens the pages of [crop]: the one it was opened on first, then the others outwards, stopping on each side at the
 * first one that can't be opened, like Android's PageStrip.open.
 */
const openStrip = async (crop: PageCrop): Promise<Strip> => {
    const results = await Promise.allSettled(crop.urls.map(loadPageImage));
    const main = results[crop.mainIndex];
    if (main.status === 'rejected') {
        results.forEach((result) => {
            if (result.status === 'fulfilled') {
                result.value.cleanup();
            }
        });
        throw main.reason;
    }
    let first = crop.mainIndex;
    while (first > 0 && results[first - 1].status === 'fulfilled') {
        first -= 1;
    }
    let last = crop.mainIndex;
    while (last < results.length - 1 && results[last + 1].status === 'fulfilled') {
        last += 1;
    }
    results.forEach((result, index) => {
        if (result.status === 'fulfilled' && (index < first || index > last)) {
            result.value.cleanup();
        }
    });
    const images = results
        .slice(first, last + 1)
        .map((result) => (result as PromiseFulfilledResult<LoadedImage>).value);
    return {
        crop: {
            ...crop,
            urls: crop.urls.slice(first, last + 1),
            pageIndexes: crop.pageIndexes.slice(first, last + 1),
            mainIndex: crop.mainIndex - first,
        },
        images,
        parts: layOutStrip(main.value.width, images),
    };
};

const startView = (strip: Strip, view: Size): CropView => {
    const { crop, parts } = strip;
    const main = parts[crop.mainIndex];
    const image = { width: main.width * main.scale, height: parts[parts.length - 1].bottom };
    return startCropView(view, image, {
        startCenter: getStripTop(parts, crop.mainIndex, crop.offset),
        startSize: crop.startsWithScreen ? 1 : INITIAL_SIZE,
        screenRatio: window.innerHeight / Math.max(1, window.innerWidth),
        startArea: crop.area ? toStrip(main, crop.area) : null,
    });
};

const isSameRect = (a: Rect, b: Rect) =>
    a.left === b.left && a.top === b.top && a.right === b.right && a.bottom === b.bottom;

const GRAB_CURSORS: Record<string, string> = {
    left: 'ew-resize',
    right: 'ew-resize',
    top: 'ns-resize',
    bottom: 'ns-resize',
    'left,top': 'nwse-resize',
    'right,bottom': 'nwse-resize',
    'right,top': 'nesw-resize',
    'left,bottom': 'nesw-resize',
};

const getCursor = (grab: CropGrab | null): string => {
    if (!grab) {
        return 'grab';
    }
    if (isWholeGrab(grab)) {
        return 'move';
    }
    const edges = (['left', 'right', 'top', 'bottom'] as const).filter((edge) => grab[edge]);
    return GRAB_CURSORS[edges.join(',')] ?? 'move';
};

/** Hidden, but read by screen readers (as MUI's visuallyHidden). */
const visuallyHidden = {
    border: 0,
    clip: 'rect(0 0 0 0)',
    height: '1px',
    margin: '-1px',
    overflow: 'hidden',
    padding: 0,
    position: 'absolute',
    whiteSpace: 'nowrap',
    width: '1px',
} as const;

const toPoint = (event: PointerEvent<HTMLCanvasElement>): Point => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
};

/** Keeps the reader's own keys (turning pages, the menu) from acting while the crop screen is open. */
const usePauseReaderHotkeys = () => {
    const { activeScopes, enableScope, disableScope } = useHotkeysContext();
    const wasActive = useRef(activeScopes.includes(HotkeyScope.READER));
    useEffect(() => {
        const shouldRestore = wasActive.current;
        disableScope(HotkeyScope.READER);
        return () => {
            // only while the reader is still there; when it closed, it turned its keys off itself
            if (shouldRestore && getScrollElement()?.isConnected) {
                enableScope(HotkeyScope.READER);
            }
        };
    }, []);
};

export const PageCropDialog = ({ crop, onClose }: { crop: PageCrop; onClose: () => void }) => {
    const { t } = useLingui();
    const theme = useTheme();
    usePauseReaderHotkeys();

    const [strip, setStrip] = useState<Strip | null>(null);
    const [hasFailed, setHasFailed] = useState(false);
    const [state, setState] = useState<CropView | null>(null);
    const stateRef = useRef<CropView | null>(null);
    stateRef.current = state;

    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const [viewSize, setViewSize] = useState<Size | null>(null);

    const animationRef = useRef<number | null>(null);
    const fitTimerRef = useRef<number | null>(null);
    const pointersRef = useRef(new Map<number, Point>());
    const gestureRef = useRef<{ grab: CropGrab | null; startArea: Rect; isZooming: boolean } | null>(null);
    const [cursor, setCursor] = useState('grab');

    const stopAnimation = () => {
        if (animationRef.current !== null) {
            cancelAnimationFrame(animationRef.current);
            animationRef.current = null;
        }
        if (fitTimerRef.current !== null) {
            window.clearTimeout(fitTimerRef.current);
            fitTimerRef.current = null;
        }
    };

    /** Moves the picked part, inside the pages, back into the middle, as after an edge was moved on Android. */
    const fitArea = useCallback(() => {
        stopAnimation();
        const from = stateRef.current;
        const target = from ? getFitTarget(from) : null;
        if (!from || !target) {
            return;
        }
        const start = performance.now();
        const step = (now: number) => {
            const fraction = Math.min(1, (now - start) / ANIMATION_MS);
            setState(animateStep(from, target, easeOut(fraction)));
            animationRef.current = fraction < 1 ? requestAnimationFrame(step) : null;
        };
        animationRef.current = requestAnimationFrame(step);
    }, []);

    // open the pages; give them back when the crop closes
    useEffect(() => {
        let isCancelled = false;
        let opened: Strip | null = null;
        setStrip(null);
        setState(null);
        setHasFailed(false);
        openStrip(crop)
            .then((result) => {
                opened = result;
                if (isCancelled) {
                    result.images.forEach((image) => image.cleanup());
                    return;
                }
                setStrip(result);
            })
            .catch((error) => {
                defaultPromiseErrorHandler('PageCropDialog::open')(error);
                if (!isCancelled) {
                    setHasFailed(true);
                }
            });
        return () => {
            isCancelled = true;
            stopAnimation();
            opened?.images.forEach((image) => image.cleanup());
        };
    }, [crop]);

    // the size of the view, and the first view once both the pages and the size are known
    useLayoutEffect(() => {
        const container = containerRef.current;
        if (!container) {
            return () => {};
        }
        const observer = new ResizeObserver(() => {
            setViewSize({ width: container.clientWidth, height: container.clientHeight });
        });
        observer.observe(container);
        return () => observer.disconnect();
    }, [strip, hasFailed]);

    useEffect(() => {
        if (!strip || !viewSize || !viewSize.width || !viewSize.height) {
            return;
        }
        setState((previous) => (previous ? resizeCropView(previous, viewSize) : startView(strip, viewSize)));
    }, [strip, viewSize]);

    // draw
    useLayoutEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas || !strip || !state) {
            return;
        }
        const ratio = window.devicePixelRatio || 1;
        const width = Math.round(state.view.width * ratio);
        const height = Math.round(state.view.height * ratio);
        if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
        }
        const context = canvas.getContext('2d');
        if (!context) {
            return;
        }
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        context.fillStyle = '#000000';
        context.fillRect(0, 0, state.view.width, state.view.height);
        context.imageSmoothingEnabled = true;
        context.imageSmoothingQuality = 'high';

        const visible = getVisiblePageArea(state);
        strip.parts.forEach((part, index) => {
            if (part.bottom <= visible.top || part.top >= visible.bottom) {
                return;
            }
            const topLeft = toView(state, { x: 0, y: part.top });
            const bottomRight = toView(state, { x: part.width * part.scale, y: part.bottom });
            // from rounded edges, so no line shows between two pages
            const x = Math.round(topLeft.x);
            const y = Math.round(topLeft.y);
            context.drawImage(
                strip.images[index].image,
                x,
                y,
                Math.round(bottomRight.x) - x,
                Math.round(bottomRight.y) - y,
            );
        });

        const { area } = state;
        const { width: viewWidth, height: viewHeight } = state.view;
        context.fillStyle = 'rgba(0, 0, 0, 0.6)';
        context.fillRect(0, 0, viewWidth, Math.max(0, area.top));
        context.fillRect(0, area.bottom, viewWidth, Math.max(0, viewHeight - area.bottom));
        context.fillRect(0, area.top, Math.max(0, area.left), area.bottom - area.top);
        context.fillRect(area.right, area.top, Math.max(0, viewWidth - area.right), area.bottom - area.top);

        const areaWidth = area.right - area.left;
        const areaHeight = area.bottom - area.top;
        context.lineWidth = 4;
        context.strokeStyle = 'rgba(0, 0, 0, 0.6)';
        context.strokeRect(area.left, area.top, areaWidth, areaHeight);
        context.lineWidth = 2;
        context.strokeStyle = '#ffffff';
        context.strokeRect(area.left, area.top, areaWidth, areaHeight);
        [
            [area.left, area.top],
            [area.right, area.top],
            [area.left, area.bottom],
            [area.right, area.bottom],
        ].forEach(([x, y]) => {
            // seen on a white page too
            context.beginPath();
            context.arc(x, y, 12, 0, Math.PI * 2);
            context.fillStyle = 'rgba(0, 0, 0, 0.6)';
            context.fill();
            context.beginPath();
            context.arc(x, y, 10, 0, Math.PI * 2);
            context.fillStyle = theme.palette.primary.main;
            context.fill();
        });
    }, [state, strip, theme.palette.primary.main]);

    // keys move the part to save as soon as the pages are there
    useEffect(() => {
        canvasRef.current?.focus({ preventScroll: true });
    }, [strip]);

    // the mouse wheel zooms; React's wheel events can't keep the page from scrolling, so this listens itself
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) {
            return () => {};
        }
        const onWheel = (event: WheelEvent) => {
            event.preventDefault();
            const { current } = stateRef;
            if (!current) {
                return;
            }
            stopAnimation();
            const bounds = canvas.getBoundingClientRect();
            const point = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
            const deltaY = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
            setState(transformPage(current, point, { x: 0, y: 0 }, getWheelZoom(deltaY)));
        };
        canvas.addEventListener('wheel', onWheel, { passive: false });
        return () => canvas.removeEventListener('wheel', onWheel);
    }, [strip]);

    const getCentroid = (): Point => {
        const points = [...pointersRef.current.values()];
        return {
            x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
            y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
        };
    };

    const getSpread = (center: Point): number => {
        const points = [...pointersRef.current.values()];
        return (
            points.reduce((sum, point) => sum + Math.hypot(point.x - center.x, point.y - center.y), 0) / points.length
        );
    };

    const onPointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
        const { current } = stateRef;
        if (!current || (event.pointerType === 'mouse' && event.button !== 0)) {
            return;
        }
        event.currentTarget.setPointerCapture(event.pointerId);
        event.currentTarget.focus({ preventScroll: true });
        stopAnimation();
        const point = toPoint(event);
        pointersRef.current.set(event.pointerId, point);
        if (pointersRef.current.size === 1) {
            const reach = event.pointerType === 'mouse' ? MOUSE_REACH : GRAB_REACH;
            gestureRef.current = {
                grab: grabAt(current.area, point, reach),
                startArea: current.area,
                isZooming: false,
            };
        } else if (gestureRef.current) {
            gestureRef.current.isZooming = true;
        }
    };

    const onPointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
        const { current } = stateRef;
        if (!current) {
            return;
        }
        const point = toPoint(event);
        const gesture = gestureRef.current;
        if (!pointersRef.current.has(event.pointerId) || !gesture) {
            if (event.pointerType === 'mouse') {
                setCursor(getCursor(grabAt(current.area, point, MOUSE_REACH)));
            }
            return;
        }
        const oldCentroid = getCentroid();
        const oldSpread = getSpread(oldCentroid);
        pointersRef.current.set(event.pointerId, point);
        const newCentroid = getCentroid();
        const pan = { x: newCentroid.x - oldCentroid.x, y: newCentroid.y - oldCentroid.y };
        if (gesture.isZooming) {
            const newSpread = getSpread(newCentroid);
            const zoom = oldSpread > 0 && newSpread > 0 ? newSpread / oldSpread : 1;
            setState(transformPage(current, oldCentroid, pan, zoom));
        } else if (!gesture.grab) {
            setState(transformPage(current, oldCentroid, pan, 1));
        } else {
            setState(dragArea(current, gesture.grab, pan, MIN_AREA_SIZE));
        }
    };

    const onPointerEnd = (event: PointerEvent<HTMLCanvasElement>) => {
        if (!pointersRef.current.delete(event.pointerId) || pointersRef.current.size > 0) {
            return;
        }
        const gesture = gestureRef.current;
        gestureRef.current = null;
        const { current } = stateRef;
        if (!gesture?.grab || gesture.isZooming || !current || isSameRect(current.area, gesture.startArea)) {
            return;
        }
        if (!isWholeGrab(gesture.grab)) {
            fitArea();
        }
    };

    const region = state ? getRegion(state) : null;
    const canSave = !!strip && !!region && !isEmptyRect(region);

    const save = () => {
        if (!strip || !region || !canSave) {
            return;
        }
        // drawn at once, so the pages can be given back when the dialog closes right after
        CaptureService.saveCrop(strip.crop, strip.images, strip.parts, region);
        onClose();
    };

    const onKeyDown = (event: KeyboardEvent) => {
        const { current } = stateRef;
        const isOnButton = event.target instanceof HTMLButtonElement;
        if (event.key === 'Enter' && !isOnButton) {
            event.preventDefault();
            save();
            return;
        }
        if (!current) {
            return;
        }
        const step = event.altKey ? 1 : KEY_STEP;
        const moves: Record<string, Point> = {
            ArrowLeft: { x: -step, y: 0 },
            ArrowRight: { x: step, y: 0 },
            ArrowUp: { x: 0, y: -step },
            ArrowDown: { x: 0, y: step },
        };
        const move = moves[event.key];
        if (move) {
            event.preventDefault();
            event.stopPropagation();
            stopAnimation();
            if (event.shiftKey) {
                setState(resizeArea(current, move.x, move.y));
                // once the keys rest, the part is put in the middle again, with room to grow
                fitTimerRef.current = window.setTimeout(fitArea, FIT_DELAY);
            } else {
                setState(nudgeArea(current, move.x, move.y));
            }
            return;
        }
        if (['+', '=', '-', '_'].includes(event.key)) {
            event.preventDefault();
            event.stopPropagation();
            stopAnimation();
            const zoom = event.key === '-' || event.key === '_' ? 1 / KEY_ZOOM : KEY_ZOOM;
            setState(transformPage(current, rectCenter(current.area), { x: 0, y: 0 }, zoom));
        }
    };

    return (
        <Dialog
            open
            fullScreen
            onClose={onClose}
            onKeyDown={onKeyDown}
            aria-labelledby="duskreader-crop-title"
            aria-describedby="duskreader-crop-help"
            slotProps={{
                paper: {
                    sx: {
                        backgroundColor: '#000000',
                        backgroundImage: 'none',
                        // the theme keeps dialogs to 70 % of the height on larger screens, in a media query that only
                        // a more specific rule overrides
                        '&&': { maxHeight: 'none' },
                    },
                },
            }}
        >
            <Typography id="duskreader-crop-title" component="h2" sx={visuallyHidden}>
                {t`Crop and save`}
            </Typography>
            <Box
                ref={containerRef}
                sx={{ flexGrow: 1, minHeight: 0, position: 'relative', overflow: 'hidden', touchAction: 'none' }}
            >
                {strip && (
                    <CropCanvas
                        ref={canvasRef}
                        tabIndex={0}
                        aria-label={t`Part of the page to save`}
                        aria-describedby="duskreader-crop-help"
                        onPointerDown={onPointerDown}
                        onPointerMove={onPointerMove}
                        onPointerUp={onPointerEnd}
                        onPointerCancel={onPointerEnd}
                        onContextMenu={(event) => event.preventDefault()}
                        style={{ cursor }}
                    />
                )}
                {!strip && !hasFailed && (
                    <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
                        <CircularProgress aria-label={t`Opening the page`} />
                    </Box>
                )}
                {hasFailed && (
                    <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', p: 4 }}>
                        <Typography role="alert" sx={{ color: '#ffffff', textAlign: 'center' }}>
                            {t`This page can't be cropped`}
                        </Typography>
                    </Box>
                )}
            </Box>
            <Stack
                sx={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 2,
                    p: 2,
                    pb: (muiTheme) => `max(env(safe-area-inset-bottom), ${muiTheme.spacing(2)})`,
                    backgroundColor: 'background.paper',
                }}
            >
                <Button variant="outlined" onClick={onClose}>
                    {t`Cancel`}
                </Button>
                <Typography
                    id="duskreader-crop-help"
                    variant="body2"
                    sx={{ flexGrow: 1, color: 'text.secondary', display: { xs: 'none', md: 'block' } }}
                >
                    {t`Drag the edges to change the part to save. Arrow keys move it, Shift and the arrow keys change its size, + and - zoom.`}
                </Typography>
                <Box sx={{ flexGrow: 1, display: { xs: 'block', md: 'none' } }} />
                <Button variant="contained" onClick={save} disabled={!canSave}>
                    {t`Save`}
                </Button>
            </Stack>
        </Dialog>
    );
};
