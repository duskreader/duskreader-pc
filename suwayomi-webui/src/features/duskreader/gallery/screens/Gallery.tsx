/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// The page follows the images screen of Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.feature.images.ImagesScreen): all images newest first or albums by series, a search for titles and chapters,
// a series filter, text on the images and grid sizes. The Android app pinches to change the size; here the Smaller and
// Larger buttons do. Adding images from the gallery comes later (the image button of a chapter adds them).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import InputAdornment from '@mui/material/InputAdornment';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import SearchIcon from '@mui/icons-material/Search';
import { useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { AppRoutes } from '@/base/AppRoute.constants.ts';
import { LoadingPlaceholder } from '@/base/components/feedback/LoadingPlaceholder.tsx';
import { EmptyViewAbsoluteCentered } from '@/base/components/feedback/EmptyViewAbsoluteCentered.tsx';
import { useLocalStorage } from '@/base/hooks/useStorage.tsx';
import { useResizeObserver } from '@/base/hooks/useResizeObserver.tsx';
import { defaultPromiseErrorHandler } from '@/lib/DefaultPromiseErrorHandler.ts';
import { getErrorMessage } from '@/lib/HelperFunctions.ts';
import { useAppTitle } from '@/features/navigation-bar/hooks/useAppTitle.ts';
import { Chapters } from '@/features/chapter/services/Chapters.ts';
import type { DuskreaderChapterImage } from '@/features/duskreader/saved/Saved.types.ts';
import type { ImageChapterLink } from '@/features/duskreader/saved/memory/ImageViewer.tsx';
import { ImageViewer, useSeriesImageTitle } from '@/features/duskreader/saved/memory/ImageViewer.tsx';
import type { ImageText } from '@/features/duskreader/gallery/Gallery.logic.ts';
import {
    DEFAULT_GRID_SIZE,
    DEFAULT_IMAGE_TEXT,
    filterAlbumImages,
    filterAlbums,
    filterAllImages,
    findChapter,
    getAllImages,
    getColumns,
    getGridSizes,
    getTileLines,
    getTileRatio,
    hasRoomForText,
    isImageText,
} from '@/features/duskreader/gallery/Gallery.logic.ts';
import { useGallery } from '@/features/duskreader/gallery/Gallery.requests.ts';
import type { DuskreaderGallerySeries } from '@/features/duskreader/gallery/Gallery.types.ts';
import { AlbumTile, ImageTile } from '@/features/duskreader/gallery/components/GalleryTiles.tsx';
import { SeriesFilter } from '@/features/duskreader/gallery/components/SeriesFilter.tsx';
import { GAP, Grid, SizeButtons } from '@/features/duskreader/gallery/components/GalleryGrid.tsx';
import { getImagePageLocation } from '@/features/duskreader/capture/OpenPage.ts';

const NO_SERIES: DuskreaderGallerySeries[] = [];

const ALBUM_PARAM = 'album';

/** The images the user saved, of all series. */
export const Gallery = () => {
    const { t } = useLingui();
    const getFullTitle = useSeriesImageTitle();
    const { data, loading, error, refetch } = useGallery();
    const [searchParams, setSearchParams] = useSearchParams();
    const [showAlbums, setShowAlbums] = useLocalStorage<boolean>('Duskreader::images-show-albums', false);
    const [storedText, setText] = useLocalStorage<ImageText>('Duskreader::images-text', DEFAULT_IMAGE_TEXT);
    const [imageSize, setImageSize] = useLocalStorage<number>('Duskreader::images-size', DEFAULT_GRID_SIZE);
    const [albumSize, setAlbumSize] = useLocalStorage<number>('Duskreader::images-album-size', DEFAULT_GRID_SIZE);
    const [query, setQuery] = useState('');
    const [selectedIds, setSelectedIds] = useState<number[]>([]);
    const [openedId, setOpenedId] = useState<number | null>(null);
    const [gridWidth, setGridWidth] = useState(() => document.documentElement.clientWidth);
    // an element rather than a ref, so it is observed once it shows after loading
    const [gridElement, setGridElement] = useState<HTMLDivElement | null>(null);
    useResizeObserver(
        gridElement,
        useCallback(() => {
            if (gridElement?.clientWidth) {
                setGridWidth(gridElement.clientWidth);
            }
        }, [gridElement]),
    );

    const series = data?.duskreaderGallery ?? NO_SERIES;
    const text = isImageText(storedText) ? storedText : DEFAULT_IMAGE_TEXT;
    const albumId = Number(searchParams.get(ALBUM_PARAM)) || null;
    // the last image of a series can be deleted while its album is open
    const album = showAlbums && albumId !== null ? series.find((entry) => entry.mangaId === albumId) : undefined;
    let page: 'all' | 'albums' | 'album' = 'all';
    if (showAlbums) {
        page = album ? 'album' : 'albums';
    }
    useAppTitle(album?.title ?? t`Images`);

    const seriesById = useMemo(() => new Map(series.map((entry) => [entry.mangaId, entry])), [series]);
    const allImages = useMemo(() => getAllImages(series), [series]);
    const shownItems = useMemo(
        () => (page === 'all' ? filterAllImages(allImages, selectedIds, query) : []),
        [page, allImages, selectedIds, query],
    );
    const shownAlbums = useMemo(() => (page === 'albums' ? filterAlbums(series, query) : []), [page, series, query]);
    const shownImages: DuskreaderChapterImage[] = useMemo(() => {
        if (page === 'album') {
            return filterAlbumImages(album?.images ?? [], query);
        }
        return shownItems.map((item) => item.image);
    }, [page, album, query, shownItems]);

    const getSeriesTitle = useCallback(
        (image: DuskreaderChapterImage) => seriesById.get(image.mangaId)?.title ?? '',
        [seriesById],
    );

    const getChapterLink = useCallback(
        (image: DuskreaderChapterImage): ImageChapterLink | null => {
            const chapter = findChapter(seriesById.get(image.mangaId)?.chapters ?? [], image.chapterNumber);
            if (!chapter) {
                return null;
            }
            const to = AppRoutes.reader.path(image.mangaId, chapter.sourceOrder);
            if (image.page === null || image.page === undefined) {
                return { to, state: Chapters.getReaderOpenChapterLocationState(chapter, true) };
            }
            // the reader opens at the page the image came from, with its part of the page in the middle
            const { state } = getImagePageLocation(image.mangaId, chapter.sourceOrder, image.page, image.pageOffset);
            return { to, state };
        },
        [seriesById],
    );

    const openAlbum = (mangaId: number) => {
        setQuery('');
        setSearchParams({ [ALBUM_PARAM]: String(mangaId) });
    };

    const closeAlbum = () => {
        setQuery('');
        setSearchParams({}, { replace: true });
    };

    if (!data && loading) {
        return <LoadingPlaceholder />;
    }

    if (!data && error) {
        return (
            <EmptyViewAbsoluteCentered
                message={t`Unable to load data`}
                messageExtra={getErrorMessage(error)}
                retry={() => refetch().catch(defaultPromiseErrorHandler('Gallery::refetch'))}
            />
        );
    }

    const isAlbums = page === 'albums';
    const sizes = getGridSizes(isAlbums ? 'albums' : 'images', gridWidth);
    const size = isAlbums ? albumSize : imageSize;
    const setSize = isAlbums ? setAlbumSize : setImageSize;
    const columns = getColumns(sizes, size);
    const ratio = getTileRatio(sizes, size);
    const tileWidth = (gridWidth - GAP * (columns - 1)) / columns;
    const hasText = hasRoomForText(tileWidth);
    const isEmpty = !series.length;

    // inside an album the series is clear, so its tiles don't name it
    const tiles: { image: DuskreaderChapterImage; title: string | null }[] =
        page === 'all'
            ? shownItems.map(({ image, series: entry }) => ({ image, title: entry.title }))
            : shownImages.map((image) => ({ image, title: null }));

    let noMatch: string | null = null;
    if (!isEmpty && isAlbums && !shownAlbums.length) {
        noMatch = t`No albums match.`;
    } else if (!isEmpty && !isAlbums && !tiles.length) {
        noMatch = t`No images match.`;
    }

    return (
        <Stack sx={{ p: 1, gap: 1.5, width: '100%' }}>
            {page === 'album' && album && (
                <Stack sx={{ flexDirection: 'row', alignItems: 'center', gap: 1 }}>
                    <Button startIcon={<ArrowBackIcon />} onClick={closeAlbum}>
                        {t`All albums`}
                    </Button>
                    <Typography variant="h6" component="h2" sx={{ overflowWrap: 'anywhere' }}>
                        {album.title}
                    </Typography>
                </Stack>
            )}
            {!isEmpty && (
                <Stack sx={{ flexDirection: { xs: 'column', md: 'row' }, gap: 1, alignItems: { md: 'center' } }}>
                    {page !== 'album' && (
                        <ToggleButtonGroup
                            exclusive
                            size="small"
                            color="primary"
                            value={showAlbums ? 'albums' : 'all'}
                            onChange={(_, value: 'all' | 'albums' | null) => {
                                if (value) {
                                    setShowAlbums(value === 'albums');
                                    setSearchParams({}, { replace: true });
                                }
                            }}
                            aria-label={t`Show`}
                            sx={{ flexShrink: 0, '& .MuiToggleButton-root': { flexGrow: 1, px: 2 } }}
                        >
                            <ToggleButton value="all">{t`All images`}</ToggleButton>
                            <ToggleButton value="albums">{t`Albums`}</ToggleButton>
                        </ToggleButtonGroup>
                    )}
                    <TextField
                        type="search"
                        label={page === 'album' ? t`Search chapters` : t`Search titles and chapters`}
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        size="small"
                        sx={{ flexGrow: 1 }}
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
                    <Stack sx={{ flexDirection: 'row', gap: 1, alignItems: 'center', justifyContent: 'flex-end' }}>
                        {!isAlbums && (
                            <TextField
                                select
                                label={t`Text on images`}
                                value={text}
                                onChange={(event) => setText(event.target.value as ImageText)}
                                size="small"
                                sx={{ minWidth: 170, flexGrow: { xs: 1, md: 0 } }}
                            >
                                <MenuItem value="none">{t`None`}</MenuItem>
                                <MenuItem value="title">{t`Title`}</MenuItem>
                                <MenuItem value="chapter">{t`Chapter`}</MenuItem>
                                <MenuItem value="titleAndChapter">{t`Title and chapter`}</MenuItem>
                            </TextField>
                        )}
                        <SizeButtons sizes={sizes} size={size} onChange={setSize} isAlbums={isAlbums} />
                    </Stack>
                </Stack>
            )}
            {page === 'all' && series.length > 1 && (
                <SeriesFilter series={series} selectedIds={selectedIds} onSelect={setSelectedIds} />
            )}
            {isEmpty && (
                <Typography role="status" sx={{ color: 'text.secondary', textAlign: 'center', py: 6 }}>
                    {t`No images yet. Add images to a chapter with the image button on its card.`}
                </Typography>
            )}
            {noMatch && (
                <Typography role="status" sx={{ color: 'text.secondary', textAlign: 'center', py: 6 }}>
                    {noMatch}
                </Typography>
            )}
            <Box ref={setGridElement}>
                {isAlbums && !!shownAlbums.length && (
                    <Grid label={t`Albums`} columns={columns}>
                        {shownAlbums.map((entry) => {
                            const count = plural(entry.images.length, { one: '# image', other: '# images' });
                            const { title } = entry;
                            return (
                                <Box component="li" key={entry.mangaId}>
                                    <AlbumTile
                                        cover={entry.images[0]}
                                        label={t`Open album: ${title}, ${count}`}
                                        ratio={ratio}
                                        title={hasText ? entry.title : null}
                                        count={hasText ? count : null}
                                        onOpen={() => openAlbum(entry.mangaId)}
                                    />
                                </Box>
                            );
                        })}
                    </Grid>
                )}
                {!isAlbums && !!tiles.length && (
                    <Grid label={t`Images`} columns={columns}>
                        {tiles.map(({ image, title }) => {
                            const lines = getTileLines(text, image, title);
                            const name = getFullTitle(getSeriesTitle(image), image);
                            const { chapter } = lines;
                            return (
                                <Box component="li" key={image.id}>
                                    <ImageTile
                                        image={image}
                                        label={t`Open image: ${name}`}
                                        ratio={ratio}
                                        title={hasText ? lines.title : null}
                                        chapter={hasText && chapter !== null ? t`Ch ${chapter}` : null}
                                        onOpen={setOpenedId}
                                    />
                                </Box>
                            );
                        })}
                    </Grid>
                )}
            </Box>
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
