/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (the Images tab of eu.kanade.presentation.manga.MangaScreen, screenshotRows).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

// The images of one series, newest first, as a panel that needs only the series: shown on the series page for now,
// and meant to become its Images tab next to Chapters and Scenes.

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import InputAdornment from '@mui/material/InputAdornment';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import SearchIcon from '@mui/icons-material/Search';
import { useCallback, useMemo, useState } from 'react';
import { useLingui } from '@lingui/react/macro';
import { useLocalStorage } from '@/base/hooks/useStorage.tsx';
import { useResizeObserver } from '@/base/hooks/useResizeObserver.tsx';
import { useSavedData } from '@/features/duskreader/saved/Saved.requests.ts';
import type { DuskreaderChapterImage } from '@/features/duskreader/saved/Saved.types.ts';
import { ImageViewer, useSeriesImageTitle } from '@/features/duskreader/saved/memory/ImageViewer.tsx';
import type { ImageText } from '@/features/duskreader/gallery/Gallery.logic.ts';
import {
    DEFAULT_GRID_SIZE,
    DEFAULT_IMAGE_TEXT,
    filterAlbumImages,
    getColumns,
    getGridSizes,
    getTileLines,
    getTileRatio,
    hasRoomForText,
    isImageText,
} from '@/features/duskreader/gallery/Gallery.logic.ts';
import { ImageTile } from '@/features/duskreader/gallery/components/GalleryTiles.tsx';
import { GAP, Grid, SizeButtons } from '@/features/duskreader/gallery/components/GalleryGrid.tsx';
import { useImagePageLink } from '@/features/duskreader/capture/OpenPage.ts';

const NO_IMAGES: DuskreaderChapterImage[] = [];

/**
 * The images of a series.
 *
 * @param maxRows how many rows of images show before "Show all"; all of them without it (a tab)
 * @param hideWhenEmpty shows nothing for a series without images, rather than saying so
 */
export const SeriesImages = ({
    mangaId,
    title,
    maxRows,
    hideWhenEmpty = false,
}: {
    mangaId: number;
    title: string;
    maxRows?: number;
    hideWhenEmpty?: boolean;
}) => {
    const { t } = useLingui();
    const getFullTitle = useSeriesImageTitle();
    const { data } = useSavedData(mangaId);
    // the grid size and the text on images are those of the Images page
    const [storedText] = useLocalStorage<ImageText>('Duskreader::images-text', DEFAULT_IMAGE_TEXT);
    const [size, setSize] = useLocalStorage<number>('Duskreader::images-size', DEFAULT_GRID_SIZE);
    const [query, setQuery] = useState('');
    const [isShowingAll, setIsShowingAll] = useState(false);
    const [openedId, setOpenedId] = useState<number | null>(null);
    const [gridWidth, setGridWidth] = useState(0);
    const [gridElement, setGridElement] = useState<HTMLDivElement | null>(null);
    useResizeObserver(
        gridElement,
        useCallback(() => {
            if (gridElement?.clientWidth) {
                setGridWidth(gridElement.clientWidth);
            }
        }, [gridElement]),
    );
    const getChapterLink = useImagePageLink(mangaId, { skip: openedId === null });

    const allImages = data?.duskreaderSaved.images ?? NO_IMAGES;
    // newest first, like the Images page
    const images = useMemo(() => [...allImages].sort((a, b) => b.id - a.id), [allImages]);
    const shownImages = useMemo(() => filterAlbumImages(images, query), [images, query]);

    if (!data || (hideWhenEmpty && !images.length)) {
        return null;
    }

    const text = isImageText(storedText) ? storedText : DEFAULT_IMAGE_TEXT;
    const sizes = getGridSizes('images', gridWidth || 600);
    const columns = getColumns(sizes, size);
    const ratio = getTileRatio(sizes, size);
    const tileWidth = ((gridWidth || 600) - GAP * (columns - 1)) / columns;
    const hasText = hasRoomForText(tileWidth);
    const limit = maxRows !== undefined && !isShowingAll && !query ? maxRows * columns : Infinity;
    const tiles = shownImages.slice(0, limit);
    const count = images.length;
    const getSeriesTitle = () => title;

    return (
        <Stack component="section" aria-labelledby={`duskreader-series-images-${mangaId}`} sx={{ gap: 1, py: 1 }}>
            <Stack sx={{ flexDirection: 'row', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                <Typography id={`duskreader-series-images-${mangaId}`} variant="h6" component="h2" sx={{ flexGrow: 1 }}>
                    {t`Images (${count})`}
                </Typography>
                {count > 1 && (
                    <TextField
                        type="search"
                        label={t`Search chapters`}
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        size="small"
                        sx={{ width: { xs: '100%', sm: 220 }, order: { xs: 1, sm: 0 } }}
                        slotProps={{
                            input: {
                                startAdornment: (
                                    <InputAdornment position="start">
                                        <SearchIcon />
                                    </InputAdornment>
                                ),
                            },
                        }}
                    />
                )}
                {count > 0 && <SizeButtons sizes={sizes} size={size} onChange={setSize} isAlbums={false} />}
            </Stack>
            {!count && (
                <Typography role="status" sx={{ color: 'text.secondary' }}>
                    {t`No images yet. Save panels in the reader, or add images with a chapter's image button.`}
                </Typography>
            )}
            {!!count && !shownImages.length && (
                <Typography role="status" sx={{ color: 'text.secondary' }}>
                    {t`No images match.`}
                </Typography>
            )}
            <Box ref={setGridElement}>
                {!!tiles.length && (
                    <Grid label={t`Images of ${title}`} columns={columns}>
                        {tiles.map((image) => {
                            // the series is clear here, so the tiles don't name it
                            const { chapter } = getTileLines(text, image, null);
                            const name = getFullTitle(title, image);
                            return (
                                <Box component="li" key={image.id}>
                                    <ImageTile
                                        image={image}
                                        label={t`Open image: ${name}`}
                                        ratio={ratio}
                                        title={null}
                                        chapter={hasText && chapter !== null ? t`Ch ${chapter}` : null}
                                        onOpen={setOpenedId}
                                    />
                                </Box>
                            );
                        })}
                    </Grid>
                )}
            </Box>
            {tiles.length < shownImages.length && (
                <Button sx={{ alignSelf: 'flex-start' }} onClick={() => setIsShowingAll(true)}>
                    {t`Show all ${count} images`}
                </Button>
            )}
            <ImageViewer
                images={shownImages}
                openedId={openedId}
                onOpen={setOpenedId}
                onClose={() => setOpenedId(null)}
                getSeriesTitle={getSeriesTitle}
                getChapterLink={getChapterLink}
            />
        </Stack>
    );
};
