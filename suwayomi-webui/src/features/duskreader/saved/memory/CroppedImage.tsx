/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import BrokenImageIcon from '@mui/icons-material/BrokenImage';
import { useState } from 'react';
import { useLingui } from '@lingui/react/macro';
import { requestManager } from '@/lib/requests/RequestManager.ts';
import { getCropLayout } from '@/features/duskreader/saved/memory/Memory.logic.ts';
import type { DuskreaderChapterImage } from '@/features/duskreader/saved/Saved.types.ts';

/**
 * A saved image, showing only its cropped part and flipped when the user chose that; the file itself never changes.
 *
 * @param maxHeight the tallest it may get, as a CSS length; it keeps its shape and gets narrower instead
 */
export const CroppedImage = ({
    image,
    alt,
    maxHeight,
}: {
    image: Pick<
        DuskreaderChapterImage,
        'url' | 'cropLeft' | 'cropTop' | 'cropRight' | 'cropBottom' | 'isFlipped' | 'createdAt'
    >;
    alt: string;
    maxHeight?: string;
}) => {
    const { t } = useLingui();
    const [size, setSize] = useState<{ width: number; height: number } | null>(null);
    const [isBroken, setIsBroken] = useState(false);
    const layout = size ? getCropLayout(image, size.width, size.height) : null;
    const aspectRatio = layout?.aspectRatio ?? 3 / 4;

    if (isBroken) {
        return (
            <Box
                role="img"
                aria-label={t`This image can't be shown`}
                sx={{
                    aspectRatio: '3 / 4',
                    width: '100%',
                    maxHeight,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 0.5,
                    bgcolor: 'action.hover',
                    color: 'text.secondary',
                    p: 1,
                    textAlign: 'center',
                }}
            >
                <BrokenImageIcon aria-hidden />
                <Typography variant="caption">{t`This image can't be shown`}</Typography>
            </Box>
        );
    }

    return (
        <Box
            sx={{
                position: 'relative',
                overflow: 'hidden',
                aspectRatio: `${aspectRatio}`,
                width: maxHeight ? `min(100%, calc(${maxHeight} * ${aspectRatio}))` : '100%',
                mx: 'auto',
                bgcolor: size ? undefined : 'action.hover',
                transform: image.isFlipped ? 'scaleX(-1)' : undefined,
            }}
        >
            <Box
                component="img"
                src={requestManager.getValidImgUrlFor(`${image.url}?v=${image.createdAt}`)}
                alt={alt}
                draggable={false}
                onLoad={(event) =>
                    setSize({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })
                }
                onError={() => setIsBroken(true)}
                sx={{
                    position: 'absolute',
                    display: 'block',
                    maxWidth: 'none',
                    opacity: layout ? 1 : 0,
                    width: `${layout?.width ?? 100}%`,
                    height: `${layout?.height ?? 100}%`,
                    left: `${layout?.left ?? 0}%`,
                    top: `${layout?.top ?? 0}%`,
                }}
            />
        </Box>
    );
};
