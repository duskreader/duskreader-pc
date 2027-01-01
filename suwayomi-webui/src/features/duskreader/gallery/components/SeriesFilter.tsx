/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.feature.images.SeriesPicker: SeriesFilterRow, SeriesPickerDialog and SeriesPicker). Pinning series and the
// category filter aren't copied yet.
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import InputAdornment from '@mui/material/InputAdornment';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import SearchIcon from '@mui/icons-material/Search';
import { useMemo, useState } from 'react';
import { plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { useLocalStorage } from '@/base/hooks/useStorage.tsx';
import { requestManager } from '@/lib/requests/RequestManager.ts';
import type { SeriesSort } from '@/features/duskreader/gallery/Gallery.logic.ts';
import {
    getFilterChips,
    isSeriesSort,
    seriesMatches,
    sortSeries,
    toggleId,
} from '@/features/duskreader/gallery/Gallery.logic.ts';
import type { DuskreaderGallerySeries } from '@/features/duskreader/gallery/Gallery.types.ts';

const Cover = ({ url }: { url?: string | null }) => (
    <Box
        aria-hidden
        sx={{ flexShrink: 0, width: 40, height: 56, borderRadius: 1, overflow: 'hidden', bgcolor: 'action.hover' }}
    >
        {url && (
            <Box
                component="img"
                loading="lazy"
                alt=""
                src={requestManager.getValidImgUrlFor(url)}
                sx={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
            />
        )}
    </Box>
);

/** Picks any number of series, of which only the images are shown then. */
const SeriesPickerDialog = ({
    series,
    selectedIds,
    onSelect,
    onClose,
}: {
    series: DuskreaderGallerySeries[];
    selectedIds: number[];
    onSelect: (ids: number[]) => void;
    onClose: () => void;
}) => {
    const { t } = useLingui();
    const theme = useTheme();
    const isSmall = useMediaQuery(theme.breakpoints.down('sm'));
    const [query, setQuery] = useState('');
    const [storedSort, setSort] = useLocalStorage<SeriesSort>('Duskreader::images-series-sort', 'latestImage');
    const sort = isSeriesSort(storedSort) ? storedSort : 'latestImage';
    const shown = useMemo(
        () =>
            sortSeries(
                series.filter((entry) => seriesMatches(entry, query)),
                sort,
            ),
        [series, query, sort],
    );

    return (
        <Dialog
            open
            onClose={onClose}
            fullScreen={isSmall}
            fullWidth
            maxWidth="sm"
            aria-labelledby="duskreader-series-picker-title"
        >
            <DialogTitle id="duskreader-series-picker-title">{t`Series`}</DialogTitle>
            <Stack sx={{ px: 3, pb: 1, gap: 1.5, flexDirection: { xs: 'column', sm: 'row' } }}>
                <TextField
                    type="search"
                    label={t`Search series`}
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    size="small"
                    autoFocus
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
                <TextField
                    select
                    label={t`Sort by`}
                    value={sort}
                    onChange={(event) => setSort(event.target.value as SeriesSort)}
                    size="small"
                    sx={{ minWidth: 160 }}
                >
                    <MenuItem value="latestImage">{t`Latest image`}</MenuItem>
                    <MenuItem value="mostImages">{t`Most images`}</MenuItem>
                    <MenuItem value="title">{t`Title`}</MenuItem>
                </TextField>
            </Stack>
            <DialogContent dividers sx={{ p: 0 }}>
                {!shown.length && (
                    <Typography role="status" sx={{ p: 2, color: 'text.secondary' }}>
                        {t`No series match.`}
                    </Typography>
                )}
                <List aria-label={t`Series`}>
                    {shown.map((entry) => {
                        const isSelected = selectedIds.includes(entry.mangaId);
                        const count = entry.images.length;
                        return (
                            <ListItem key={entry.mangaId} disablePadding>
                                <ListItemButton
                                    role="checkbox"
                                    aria-checked={isSelected}
                                    selected={isSelected}
                                    onClick={() => onSelect(toggleId(selectedIds, entry.mangaId))}
                                    sx={{ gap: 1.5 }}
                                >
                                    <Cover url={entry.thumbnailUrl} />
                                    <Stack sx={{ flexGrow: 1, minWidth: 0 }}>
                                        <Typography sx={{ overflowWrap: 'anywhere' }}>{entry.title}</Typography>
                                        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                                            {plural(count, { one: '# image', other: '# images' })}
                                        </Typography>
                                    </Stack>
                                    {isSelected && <CheckIcon aria-hidden />}
                                </ListItemButton>
                            </ListItem>
                        );
                    })}
                </List>
            </DialogContent>
            <DialogActions sx={{ justifyContent: 'space-between' }}>
                <Button onClick={() => onSelect([])} disabled={!selectedIds.length}>
                    {t`Clear`}
                </Button>
                <Button variant="contained" onClick={onClose}>
                    {t`Done`}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

/** Opens the picker. Beside it are the picked series, or else the first ones to pick from. */
export const SeriesFilter = ({
    series,
    selectedIds,
    onSelect,
}: {
    series: DuskreaderGallerySeries[];
    selectedIds: number[];
    onSelect: (ids: number[]) => void;
}) => {
    const { t } = useLingui();
    const [isPickerOpen, setIsPickerOpen] = useState(false);
    const chips = getFilterChips(series, selectedIds);
    const hasPicked = series.some((entry) => selectedIds.includes(entry.mangaId));

    return (
        <>
            <Stack
                component="ul"
                aria-label={t`Series filter`}
                sx={{ flexDirection: 'row', flexWrap: 'wrap', gap: 0.75, p: 0, m: 0, listStyle: 'none' }}
            >
                <Box component="li">
                    <Chip
                        label={t`Series`}
                        clickable
                        color={hasPicked ? 'primary' : 'default'}
                        variant={hasPicked ? 'filled' : 'outlined'}
                        icon={<KeyboardArrowDownIcon />}
                        aria-haspopup="dialog"
                        onClick={() => setIsPickerOpen(true)}
                    />
                </Box>
                {chips.map((entry) => {
                    const isPicked = selectedIds.includes(entry.mangaId);
                    return (
                        <Box component="li" key={entry.mangaId} sx={{ minWidth: 0, maxWidth: 220 }}>
                            <Chip
                                label={entry.title}
                                clickable
                                color={isPicked ? 'primary' : 'default'}
                                variant={isPicked ? 'filled' : 'outlined'}
                                aria-pressed={isPicked}
                                onClick={() => onSelect(toggleId(selectedIds, entry.mangaId))}
                                // the click itself removes it; the cross only shows that
                                onDelete={isPicked ? () => onSelect(toggleId(selectedIds, entry.mangaId)) : undefined}
                                deleteIcon={<CloseIcon aria-hidden />}
                                sx={{ maxWidth: '100%' }}
                            />
                        </Box>
                    );
                })}
            </Stack>
            {isPickerOpen && (
                <SeriesPickerDialog
                    series={series}
                    selectedIds={selectedIds}
                    onSelect={onSelect}
                    onClose={() => setIsPickerOpen(false)}
                />
            )}
        </>
    );
};
