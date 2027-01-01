/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// The page follows the reading highlights of Duskreader for Android's statistics screen,
// https://github.com/duskreader/duskreader (eu.kanade.presentation.more.stats.components.Highlights).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { LoadingPlaceholder } from '@/base/components/feedback/LoadingPlaceholder.tsx';
import { EmptyViewAbsoluteCentered } from '@/base/components/feedback/EmptyViewAbsoluteCentered.tsx';
import { defaultPromiseErrorHandler } from '@/lib/DefaultPromiseErrorHandler.ts';
import { getErrorMessage } from '@/lib/HelperFunctions.ts';
import { useAppTitle } from '@/features/navigation-bar/hooks/useAppTitle.ts';
import type { StatisticsKind, StatisticsPeriod } from '@/features/duskreader/statistics/Statistics.logic.ts';
import {
    DEFAULT_KIND,
    DEFAULT_PERIOD,
    getEmptyReason,
    getPeriodStarts,
    getRows,
    parseKind,
    parsePeriod,
    STATISTICS_KINDS,
    STATISTICS_PERIODS,
} from '@/features/duskreader/statistics/Statistics.logic.ts';
import { useReadingStatistics } from '@/features/duskreader/statistics/Statistics.requests.ts';
import { StatisticsList } from '@/features/duskreader/statistics/components/StatisticsList.tsx';

const PERIOD_PARAM = 'period';
const KIND_PARAM = 'list';

const tabId = (kind: StatisticsKind) => `duskreader-statistics-tab-${kind}`;
const PANEL_ID = 'duskreader-statistics-panel';

/** The tags, characters and artists the user read the most, this month, this year or in total. */
export const Statistics = () => {
    const { t } = useLingui();
    useAppTitle(t`Statistics`);

    // worked out once when the page opens, so the query doesn't change while it is open
    const [{ monthStart, yearStart }] = useState(() => getPeriodStarts(new Date()));
    const { data, loading, error, refetch } = useReadingStatistics(monthStart, yearStart);

    // kept in the address, so going back to the page shows the same list
    const [searchParams, setSearchParams] = useSearchParams();
    const period = parsePeriod(searchParams.get(PERIOD_PARAM));
    const kind = parseKind(searchParams.get(KIND_PARAM));
    const update = (name: string, value: string, defaultValue: string) => {
        setSearchParams(
            (params) => {
                const next = new URLSearchParams(params);
                if (value === defaultValue) {
                    next.delete(name);
                } else {
                    next.set(name, value);
                }
                return next;
            },
            { replace: true },
        );
    };

    const statistics = data?.duskreaderReadingStatistics;
    const highlights = statistics?.[period];
    const rows = useMemo(() => (highlights ? getRows(highlights, kind) : []), [highlights, kind]);

    if (!statistics && loading) {
        return <LoadingPlaceholder />;
    }

    if (!statistics || !highlights) {
        return (
            <EmptyViewAbsoluteCentered
                message={t`Unable to load data`}
                messageExtra={error ? getErrorMessage(error) : undefined}
                retry={() => refetch().catch(defaultPromiseErrorHandler('Statistics::refetch'))}
            />
        );
    }

    const periodLabels: Record<StatisticsPeriod, string> = {
        month: t`This month`,
        year: t`This year`,
        allTime: t`All time`,
    };
    const kindLabels: Record<StatisticsKind, string> = {
        tags: t`Tags`,
        characters: t`Characters`,
        artists: t`Artists`,
    };
    const listLabels: Record<StatisticsKind, string> = {
        tags: t`Top tags`,
        characters: t`Top characters`,
        artists: t`Top artists`,
    };
    const hints: Record<StatisticsKind, string> = {
        tags: t`Tags are the genres the sources give. Select one to search your library for it.`,
        characters: t`A character counts for every read chapter with a scene of theirs. Select one to open the series.`,
        artists: t`Artists are those the sources name, or the authors. Select one to search your library for them.`,
    };
    const nothingRead: Record<StatisticsPeriod, string> = {
        month: t`You haven't read a chapter this month.`,
        year: t`You haven't read a chapter this year.`,
        allTime: t`Chapters you read show up here.`,
    };
    const noData: Record<StatisticsKind, string> = {
        tags: t`The sources of the chapters you read give no genres.`,
        characters: t`None of the chapters you read has a PornhwaDB scene. Open a series to match it with PornhwaDB.`,
        artists: t`The sources of the chapters you read name no artists or authors.`,
    };
    const emptyReason = getEmptyReason(highlights, kind);

    return (
        <Stack sx={{ p: 1, gap: 1.5, maxWidth: 800, width: '100%', mx: 'auto' }}>
            <ToggleButtonGroup
                exclusive
                fullWidth
                size="small"
                color="primary"
                aria-label={t`Period`}
                value={period}
                onChange={(_, value: StatisticsPeriod | null) => {
                    // a click on the chosen period keeps it
                    if (value) {
                        update(PERIOD_PARAM, value, DEFAULT_PERIOD);
                    }
                }}
            >
                {STATISTICS_PERIODS.map((option) => (
                    <ToggleButton key={option} value={option} sx={{ textTransform: 'none' }}>
                        {periodLabels[option]}
                    </ToggleButton>
                ))}
            </ToggleButtonGroup>
            <Stack sx={{ gap: 0.25, px: 1 }}>
                <Typography role="status" variant="body2">
                    {plural(highlights.chapterCount, { one: '# chapter read', other: '# chapters read' })}
                </Typography>
                {period !== 'allTime' && (
                    <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                        {t`A chapter counts in the month it was last opened. Chapters only marked as read count for all time.`}
                    </Typography>
                )}
            </Stack>
            <Paper variant="outlined">
                <Tabs
                    value={kind}
                    onChange={(_, value: StatisticsKind) => update(KIND_PARAM, value, DEFAULT_KIND)}
                    variant="fullWidth"
                    aria-label={t`Lists`}
                    sx={{ borderBottom: 1, borderColor: 'divider' }}
                >
                    {STATISTICS_KINDS.map((option) => (
                        <Tab
                            key={option}
                            value={option}
                            label={kindLabels[option]}
                            id={tabId(option)}
                            aria-controls={PANEL_ID}
                            sx={{ minWidth: 0, px: 1 }}
                        />
                    ))}
                </Tabs>
                <Stack id={PANEL_ID} role="tabpanel" aria-labelledby={tabId(kind)} sx={{ p: 1, gap: 1 }}>
                    {emptyReason ? (
                        <Typography sx={{ color: 'text.secondary', textAlign: 'center', py: 5, px: 1 }}>
                            {emptyReason === 'nothingRead' ? nothingRead[period] : noData[kind]}
                        </Typography>
                    ) : (
                        <>
                            <StatisticsList rows={rows} kind={kind} label={listLabels[kind]} />
                            <Typography variant="caption" sx={{ color: 'text.secondary', px: 1 }}>
                                {hints[kind]}
                            </Typography>
                        </>
                    )}
                </Stack>
            </Paper>
        </Stack>
    );
};
