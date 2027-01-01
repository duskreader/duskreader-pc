/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// The rows follow the highlights of Duskreader for Android's statistics screen, https://github.com/duskreader/duskreader
// (eu.kanade.presentation.more.stats.components.Highlights: NameList and CharacterList).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import Box from '@mui/material/Box';
import LinearProgress from '@mui/material/LinearProgress';
import ListItemButton from '@mui/material/ListItemButton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { Link as RouterLink } from 'react-router-dom';
import { plural } from '@lingui/core/macro';
import { AppRoutes } from '@/base/AppRoute.constants.ts';
import { PornhwaDbPortrait } from '@/features/pornhwadb/components/PornhwaDbPortrait.tsx';
import type { StatisticsKind, StatisticsRow } from '@/features/duskreader/statistics/Statistics.logic.ts';
import { getLibrarySearch } from '@/features/duskreader/statistics/Statistics.logic.ts';

const PORTRAIT_SIZE = 40;

const Row = ({ row, kind }: { row: StatisticsRow; kind: StatisticsKind }) => {
    const chapters = plural(row.chapterCount, { one: '# chapter', other: '# chapters' });
    // a character opens their series, a tag or artist searches the library, like Android
    const to =
        kind === 'characters' && row.mangaId != null
            ? AppRoutes.manga.path(row.mangaId)
            : AppRoutes.library.path(undefined, getLibrarySearch(row.name));

    return (
        <Box component="li">
            <ListItemButton
                component={RouterLink}
                to={to}
                sx={{ borderRadius: 1, gap: 1.5, py: 0.75, px: 1, minHeight: 48, alignItems: 'center' }}
            >
                {kind === 'characters' && (
                    <PornhwaDbPortrait
                        character={{ name: row.name, image: row.image ?? null }}
                        width={PORTRAIT_SIZE}
                        decorative
                    />
                )}
                <Stack sx={{ flexGrow: 1, minWidth: 0, gap: 0.75 }}>
                    <Stack sx={{ flexDirection: 'row', alignItems: 'baseline', gap: 2 }}>
                        <Stack sx={{ flexGrow: 1, minWidth: 0 }}>
                            <Typography variant="body2" noWrap>
                                {row.name}
                            </Typography>
                            {row.detail && (
                                <Typography variant="caption" noWrap sx={{ color: 'text.secondary' }}>
                                    {row.detail}
                                </Typography>
                            )}
                        </Stack>
                        <Typography
                            variant="caption"
                            sx={{ color: 'text.secondary', flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}
                        >
                            {chapters}
                        </Typography>
                    </Stack>
                    {/* the count is already written next to the name */}
                    <LinearProgress
                        variant="determinate"
                        value={row.percent}
                        aria-hidden
                        sx={{ borderRadius: 1, height: 6 }}
                    />
                </Stack>
            </ListItemButton>
        </Box>
    );
};

/** The rows of one list, most chapters first. */
export const StatisticsList = ({
    rows,
    kind,
    label,
}: {
    rows: StatisticsRow[];
    kind: StatisticsKind;
    /** names the list for screen readers, like "Top tags" */
    label: string;
}) => (
    <Box component="ol" aria-label={label} sx={{ p: 0, m: 0, listStyle: 'none' }}>
        {rows.map((row) => (
            <Row key={row.key} row={row} kind={kind} />
        ))}
    </Box>
);
