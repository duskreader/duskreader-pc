/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Adapted from Duskreader for Android (eu.kanade.presentation.manga.components.SeriesGallery). The page is shown with
// Suwayomi's web view: a browser on the server that sends pictures of the page and gets the clicks and keys. See
// Webview.kte on the server for the messages.

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import LinearProgress from '@mui/material/LinearProgress';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import RefreshIcon from '@mui/icons-material/Refresh';
import { useEffect, useRef, useState } from 'react';
import { useLingui } from '@lingui/react/macro';
import { CustomTooltip } from '@/base/components/CustomTooltip.tsx';
import { useGalleryAdBlocking } from '@/features/pornhwadb/hooks/useGalleryAdBlocking.ts';
import { requestManager } from '@/lib/requests/RequestManager.ts';

/** What the page logs once it has scrolled to its images, see PornhwaDbGallery.kt on the server. */
const READY_MESSAGE = 'duskreader-gallery-ready';

/** Keys the page gets. Others, like Tab, keep working for the web interface. */
const PAGE_KEYS = [
    'ArrowDown',
    'ArrowUp',
    'ArrowLeft',
    'ArrowRight',
    'PageDown',
    'PageUp',
    'Home',
    'End',
    'Enter',
    'Escape',
    ' ',
];

type GalleryState = 'loading' | 'ready' | 'failed';

const getSocketUrl = (isBlockingAds: boolean): string => {
    const url = new URL(requestManager.getValidUrlFor('webview'), window.location.href);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    url.searchParams.set('pornhwadb', 'gallery');
    if (!isBlockingAds) {
        url.searchParams.set('ads', 'true');
    }

    return url.toString();
};

/** Draws one picture at a time. Those that arrive meanwhile replace each other, so only the newest is drawn. */
const createFramePainter = (canvas: HTMLCanvasElement) => {
    const context = canvas.getContext('2d');
    let isDrawing = false;
    let nextFrame: Blob | null = null;

    const drawNext = async () => {
        while (nextFrame) {
            const frame = nextFrame;
            nextFrame = null;
            try {
                // oxlint-disable-next-line no-await-in-loop
                const image = await createImageBitmap(frame);
                context?.drawImage(image, 0, 0);
                image.close();
            } catch {
                // a broken picture is replaced by the next one
            }
        }
        isDrawing = false;
    };

    return (frame: Blob) => {
        nextFrame = frame;
        if (!isDrawing) {
            isDrawing = true;
            drawNext();
        }
    };
};

/** Opens the page on the server and shows it on the canvas. Returns what stops it and what loads it again. */
const openGallery = (
    element: HTMLCanvasElement,
    url: string,
    isBlockingAds: boolean,
    onStateChange: (state: GalleryState) => void,
) => {
    const canvas = element;
    const socket = new WebSocket(getSocketUrl(isBlockingAds));
    const drawFrame = createFramePainter(canvas);
    const abortController = new AbortController();
    const { signal } = abortController;
    let isConnected = false;
    let isReady = false;
    let touch: Touch | undefined;

    const send = (message: Record<string, unknown>) => {
        if (socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify(message));
        }
    };

    const load = () => {
        isReady = false;
        onStateChange('loading');
        send({ type: 'loadUrl', url, width: canvas.width, height: canvas.height });
    };

    const resize = () => {
        const { clientWidth: width, clientHeight: height } = canvas;
        // there is no size while another tab is shown, and setting a size clears the canvas
        if (!width || !height || (canvas.width === width && canvas.height === height)) {
            return;
        }

        canvas.width = width;
        canvas.height = height;
        if (isConnected) {
            send({ type: 'resize', width, height });
        }
    };

    const sendEvent = (eventType: string, { clientX, clientY }: { clientX: number; clientY: number }, extra = {}) => {
        const { left, top } = canvas.getBoundingClientRect();
        send({ type: 'event', eventType, clickX: clientX - left, clickY: clientY - top, clientX, clientY, ...extra });
    };

    socket.addEventListener('open', () => send({ type: 'ping' }), { signal });
    socket.addEventListener(
        'close',
        () => {
            isConnected = false;
            onStateChange('failed');
        },
        { signal },
    );
    socket.addEventListener(
        'message',
        ({ data }: MessageEvent<Blob | string>) => {
            if (typeof data !== 'string') {
                // the server waits for this before it sends more
                send({ type: 'frameReceived' });
                drawFrame(data);
                return;
            }

            const event = JSON.parse(data);
            if (event.type === 'pong') {
                isConnected = true;
                load();
            } else if (event.type === 'load') {
                // the server also reports ads it didn't open as errors
                const isGallery = !isReady && URL.parse(event.url)?.host === new URL(url).host;
                if (isGallery && (event.error || event.status >= 400)) {
                    onStateChange('failed');
                }
            } else if (event.type === 'consoleMessage' && event.message === READY_MESSAGE) {
                isReady = true;
                onStateChange('ready');
            }
        },
        { signal },
    );

    const passOnMouse = (event: MouseEvent) => {
        if (event.type === 'mousedown') {
            canvas.focus({ preventScroll: true });
        }
        sendEvent(event.type, event, { button: event.button });
    };
    canvas.addEventListener('mousedown', passOnMouse, { signal });
    canvas.addEventListener('mouseup', passOnMouse, { signal });
    canvas.addEventListener('mousemove', passOnMouse, { signal });
    canvas.addEventListener(
        'wheel',
        (event) => {
            // zooming stays with the browser
            if (event.ctrlKey) {
                return;
            }
            event.preventDefault();
            sendEvent('wheel', event, { deltaY: event.deltaY, shiftKey: event.shiftKey });
        },
        { signal, passive: false },
    );

    const passOnKey = (event: KeyboardEvent) => {
        if (!PAGE_KEYS.includes(event.key) || event.ctrlKey || event.altKey || event.metaKey) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        sendEvent(event.type, { clientX: 0, clientY: 0 }, { key: event.key, shiftKey: event.shiftKey });
    };
    canvas.addEventListener('keydown', passOnKey, { signal });
    canvas.addEventListener('keyup', passOnKey, { signal });

    canvas.addEventListener(
        'touchstart',
        (event) => {
            [touch] = event.touches;
        },
        { signal, passive: true },
    );
    canvas.addEventListener(
        'touchmove',
        (event) => {
            const [newTouch] = event.touches;
            if (!touch || event.touches.length !== 1) {
                return;
            }
            event.preventDefault();
            sendEvent('wheel', newTouch, { deltaY: touch.clientY - newTouch.clientY });
            touch = newTouch;
        },
        { signal, passive: false },
    );

    resize();
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas);

    return {
        load,
        close: () => {
            resizeObserver.disconnect();
            abortController.abort();
            socket.close();
        },
    };
};

/** The gallery page of a series. Keep it while another tab is shown, so the page doesn't load again. */
export const PornhwaDbGallery = ({ url, height }: { url: string; height: string }) => {
    const { t } = useLingui();
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const galleryRef = useRef<ReturnType<typeof openGallery>>(null);
    const [state, setState] = useState<GalleryState>('loading');
    const [attempt, setAttempt] = useState(0);
    const [isBlockingAds] = useGalleryAdBlocking();

    useEffect(() => {
        const gallery = openGallery(canvasRef.current!, url, isBlockingAds, setState);
        galleryRef.current = gallery;

        return () => gallery.close();
    }, [url, isBlockingAds, attempt]);

    return (
        <Stack sx={{ height }}>
            <Stack sx={{ flexDirection: 'row', alignItems: 'center', gap: 1, pl: 2, pr: 0.5 }}>
                <Link
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    variant="body2"
                    sx={{ flexGrow: 1, display: 'inline-flex', alignItems: 'center', gap: 0.5 }}
                >
                    {t`From pornhwadb.com`}
                    <OpenInNewIcon sx={{ fontSize: 'inherit' }} titleAccess={t`opens in a new tab`} />
                </Link>
                <CustomTooltip title={t`Load the gallery again`} disabled={state !== 'ready'}>
                    <IconButton
                        aria-label={t`Load the gallery again`}
                        disabled={state !== 'ready'}
                        onClick={() => galleryRef.current?.load()}
                    >
                        <RefreshIcon />
                    </IconButton>
                </CustomTooltip>
            </Stack>
            <Box sx={{ position: 'relative', flexGrow: 1, minHeight: 0 }}>
                <Box
                    component="canvas"
                    ref={canvasRef}
                    role="application"
                    aria-label={t`Gallery page`}
                    tabIndex={state === 'ready' ? 0 : -1}
                    sx={{
                        position: 'absolute',
                        inset: 0,
                        width: '100%',
                        height: '100%',
                        touchAction: 'none',
                        visibility: state === 'ready' ? 'visible' : 'hidden',
                        '&:focus-visible': { outline: 2, outlineColor: 'primary.main', outlineOffset: -2 },
                    }}
                />
                {state === 'loading' && <LinearProgress aria-label={t`Loading the gallery`} />}
                {state === 'failed' && (
                    <Stack role="alert" sx={{ alignItems: 'center', gap: 1, px: 3, py: 6, textAlign: 'center' }}>
                        <Typography>{t`The gallery can't be shown right now.`}</Typography>
                        <Button
                            variant="outlined"
                            size="small"
                            onClick={() => {
                                setState('loading');
                                setAttempt(attempt + 1);
                            }}
                        >
                            {t`Retry`}
                        </Button>
                    </Stack>
                )}
            </Box>
        </Stack>
    );
};
