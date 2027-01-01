/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Feature 8: similar series, a self-contained panel for a future Similar tab of the series page (next to Chapters and
// Scenes, as in the Android app). It needs only the manga id, and works at full width and in a 390 px window.
//
// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (eu.kanade.presentation.manga.components.SimilarSeries and SeriesRow).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import Avatar from '@mui/material/Avatar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemAvatar from '@mui/material/ListItemAvatar';
import ListItemButton from '@mui/material/ListItemButton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import MenuBookIcon from '@mui/icons-material/MenuBook';
import { Link as RouterLink } from 'react-router-dom';
import { plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { AppRoutes } from '@/base/AppRoute.constants.ts';
import { defaultPromiseErrorHandler } from '@/lib/DefaultPromiseErrorHandler.ts';
import { getErrorMessage } from '@/lib/HelperFunctions.ts';
import { shortenErrorMessage } from '@/features/pornhwadb/PornhwaDb.logic.ts';
import { PornhwaDbRequestStatusMessage } from '@/features/duskreader/pornhwadb-status/PornhwaDbRequestStatusMessage.tsx';
import { usePornhwaDbSimilarSeries } from '@/features/duskreader/similar/Similar.requests.ts';
import { usePornhwaDbMatch } from '@/features/duskreader/series-page/usePornhwaDbMatch.ts';
import { getSimilarReason, getSimilarTarget, joinNotes } from '@/features/duskreader/similar/Similar.logic.ts';
import type { PornhwaDbSimilarSeries as SimilarSeries } from '@/features/duskreader/similar/Similar.types.ts';

const useReasonText = () => {
    const { t } = useLingui();

    return (similar: SimilarSeries): string => {
        const { creator, sharedTags } = getSimilarReason(similar);
        let creatorText: string | null = null;
        if (creator === 'author') {
            creatorText = t`Same author`;
        } else if (creator === 'artist') {
            creatorText = t`Same artist`;
        }

        const tagsText = sharedTags
            ? plural(sharedTags, {
                  one: '# shared tag',
                  other: '# shared tags',
              })
            : null;

        return joinNotes([creatorText, tagsText]);
    };
};

const SimilarSeriesRow = ({ similar, reason }: { similar: SimilarSeries; reason: string }) => {
    const { t } = useLingui();
    const target = getSimilarTarget(similar);
    const isInLibrary = target.kind === 'library';
    const to =
        target.kind === 'library'
            ? AppRoutes.manga.path(target.mangaId)
            : AppRoutes.sources.children.searchAll.path(target.query);
    const creators = similar.creators.join(', ');

    return (
        <ListItem disablePadding>
            <ListItemButton
                component={RouterLink}
                to={to}
                title={isInLibrary ? t`Open it in your library` : t`Search your sources for it`}
                sx={{ gap: 1.5, alignItems: 'flex-start', py: 1 }}
            >
                <ListItemAvatar sx={{ minWidth: 0 }}>
                    <Avatar
                        variant="rounded"
                        src={similar.coverUrl ?? undefined}
                        alt=""
                        aria-hidden
                        slotProps={{ img: { loading: 'lazy', referrerPolicy: 'no-referrer' } }}
                        sx={{ width: 48, height: 68, bgcolor: 'action.selected', color: 'text.secondary' }}
                    >
                        <MenuBookIcon />
                    </Avatar>
                </ListItemAvatar>
                <Stack sx={{ minWidth: 0, gap: 0.25 }}>
                    <Typography variant="subtitle2" component="span" sx={{ overflowWrap: 'anywhere' }}>
                        {similar.title}
                    </Typography>
                    {creators && (
                        <Typography
                            variant="body2"
                            component="span"
                            sx={{ color: 'text.secondary', overflowWrap: 'anywhere' }}
                        >
                            {creators}
                        </Typography>
                    )}
                    {(reason || isInLibrary) && (
                        <Stack sx={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
                            {reason && (
                                <Typography variant="body2" component="span" sx={{ color: 'primary.main' }}>
                                    {reason}
                                </Typography>
                            )}
                            {isInLibrary && (
                                <Chip size="small" color="primary" variant="outlined" label={t`In library`} />
                            )}
                        </Stack>
                    )}
                </Stack>
            </ListItemButton>
        </ListItem>
    );
};

const SimilarSeriesList = ({ mangaId }: { mangaId: number }) => {
    const { t } = useLingui();
    const getReason = useReasonText();
    const { data, loading, error, refetch } = usePornhwaDbSimilarSeries(mangaId);
    const payload = data?.pornhwaDbSimilarSeries;

    const retry = () => {
        refetch().catch(defaultPromiseErrorHandler('DuskreaderSimilarPanel::refetch'));
    };

    if (!payload && loading) {
        return (
            <Stack sx={{ alignItems: 'center', py: 3 }}>
                <CircularProgress aria-label={t`Loading similar series`} />
            </Stack>
        );
    }

    if (!payload) {
        const errorMessage = shortenErrorMessage(getErrorMessage(error));
        return (
            <Stack role="status" sx={{ gap: 1, alignItems: 'flex-start' }}>
                <Typography variant="body2" sx={{ color: 'text.secondary', overflowWrap: 'anywhere' }}>
                    {t`Could not load similar series: ${errorMessage}`}
                </Typography>
                <Button size="small" variant="outlined" onClick={retry}>
                    {t`Retry`}
                </Button>
            </Stack>
        );
    }

    if (payload.status !== 'OK') {
        return <PornhwaDbRequestStatusMessage status={payload.status} onRetry={retry} retryDisabled={loading} />;
    }

    if (!payload.series.length) {
        return (
            <Typography role="status" variant="body2" sx={{ color: 'text.secondary' }}>
                {t`No similar series found.`}
            </Typography>
        );
    }

    return (
        <List aria-label={t`Similar series`} sx={{ mx: -1, py: 0 }}>
            {payload.series.map((similar) => (
                <SimilarSeriesRow key={similar.id} similar={similar} reason={getReason(similar)} />
            ))}
        </List>
    );
};

/**
 * Series that have something in common with this one, each leading to its entry or to a search of all sources. Asks
 * the server when it is shown, and again when the entry is matched with another PornhwaDB series.
 */
export const DuskreaderSimilarPanel = ({ mangaId }: { mangaId: number }) => {
    const match = usePornhwaDbMatch(mangaId);

    return (
        <Box sx={{ width: '100%', minWidth: 0 }}>
            {/* keyed by the series, so a new match asks for its own similar series */}
            <SimilarSeriesList key={match?.seriesId ?? 'no-match'} mangaId={mangaId} />
        </Box>
    );
};
