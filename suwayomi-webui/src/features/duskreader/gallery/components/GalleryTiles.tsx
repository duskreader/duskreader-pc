/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.feature.images.ImageTile and the album tiles of ImagesScreen): an image fills its tile, with the title and
// chapter darkened at its bottom where there is room.
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Typography from '@mui/material/Typography';
import BrokenImageIcon from '@mui/icons-material/BrokenImage';
import { useState } from 'react';
import { requestManager } from '@/lib/requests/RequestManager.ts';
import type { DuskreaderChapterImage } from '@/features/duskreader/saved/Saved.types.ts';
import { getCoverLayout } from '@/features/duskreader/gallery/Gallery.logic.ts';

type TileImageData = Pick<
    DuskreaderChapterImage,
    'url' | 'cropLeft' | 'cropTop' | 'cropRight' | 'cropBottom' | 'isFlipped' | 'createdAt'
>;

/** The cropped part of an image, filling a tile of [ratio] (width by height) and cut where it sticks out. */
const TileImage = ({ image, ratio }: { image: TileImageData; ratio: number }) => {
    const [size, setSize] = useState<{ width: number; height: number } | null>(null);
    const [isBroken, setIsBroken] = useState(false);
    const layout = size ? getCoverLayout(image, size.width, size.height, ratio) : null;

    if (isBroken) {
        return (
            <Box
                sx={{
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'text.secondary',
                }}
            >
                <BrokenImageIcon aria-hidden />
            </Box>
        );
    }

    return (
        <Box
            sx={{
                position: 'absolute',
                inset: 0,
                overflow: 'hidden',
                transform: image.isFlipped ? 'scaleX(-1)' : undefined,
            }}
        >
            <Box
                component="img"
                loading="lazy"
                alt=""
                draggable={false}
                src={requestManager.getValidImgUrlFor(`${image.url}?v=${image.createdAt}`)}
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

/** At the bottom of an image, darkened so that it can be read on any of them, in light and dark mode alike. */
const TileText = ({ title, details }: { title: string | null; details: string | null }) => {
    if (title === null && details === null) {
        return null;
    }
    return (
        <Box
            aria-hidden
            sx={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 0,
                px: 1,
                pt: 3,
                pb: 0.75,
                textAlign: 'left',
                color: '#fff',
                background: 'linear-gradient(to bottom, transparent, rgba(0, 0, 0, 0.75))',
            }}
        >
            {title !== null && (
                <Typography variant="body2" noWrap sx={{ fontWeight: 600 }}>
                    {title}
                </Typography>
            )}
            {details !== null && (
                <Typography variant="caption" component="p" noWrap sx={{ opacity: 0.85 }}>
                    {details}
                </Typography>
            )}
        </Box>
    );
};

const Tile = ({
    label,
    ratio,
    image,
    title,
    details,
    onOpen,
}: {
    label: string;
    ratio: number;
    image: TileImageData;
    title: string | null;
    details: string | null;
    onOpen: () => void;
}) => (
    <ButtonBase
        aria-label={label}
        onClick={onOpen}
        focusRipple
        sx={{
            position: 'relative',
            display: 'block',
            width: '100%',
            aspectRatio: `${ratio}`,
            overflow: 'hidden',
            bgcolor: 'action.hover',
            '&.Mui-focusVisible': {
                outline: 3,
                outlineColor: 'primary.main',
                outlineOffset: -3,
            },
            '& img': { transition: 'transform 0.15s' },
            '&:hover img': { transform: 'scale(1.03)' },
        }}
    >
        <TileImage image={image} ratio={ratio} />
        <TileText title={title} details={details} />
    </ButtonBase>
);

/** An image of a grid; a click opens the viewer. */
export const ImageTile = ({
    image,
    label,
    ratio,
    title,
    chapter,
    onOpen,
}: {
    image: DuskreaderChapterImage;
    /** for screen readers, which don't read the text on the tile */
    label: string;
    ratio: number;
    /** null when the setting leaves it out, there's no room, or the series is clear */
    title: string | null;
    chapter: string | null;
    onOpen: (id: number) => void;
}) => (
    <Tile label={label} ratio={ratio} image={image} title={title} details={chapter} onOpen={() => onOpen(image.id)} />
);

/** A series' album: its newest image, its title and how many images it has. */
export const AlbumTile = ({
    cover,
    label,
    ratio,
    title,
    count,
    onOpen,
}: {
    cover: DuskreaderChapterImage;
    label: string;
    ratio: number;
    /** null when there is no room */
    title: string | null;
    count: string | null;
    onOpen: () => void;
}) => <Tile label={label} ratio={ratio} image={cover} title={title} details={count} onOpen={onOpen} />;
