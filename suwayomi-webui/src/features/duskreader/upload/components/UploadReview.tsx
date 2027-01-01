/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Feature 12: checking the matches and choosing what to send for each series. Adapted from Duskreader for Android,
// https://github.com/duskreader/duskreader (mihon.feature.librarysync.LibrarySyncScreen Review, TitleItem,
// UnmatchedItem and ChoiceButtons).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import CloseIcon from '@mui/icons-material/Close';
import DoneAllIcon from '@mui/icons-material/DoneAll';
import MenuBookIcon from '@mui/icons-material/MenuBook';
import SearchIcon from '@mui/icons-material/Search';
import { useId, useRef } from 'react';
import type { ReactNode } from 'react';
import { useLingui } from '@lingui/react/macro';
import { requestManager } from '@/lib/requests/RequestManager.ts';
import type {
    PornhwaDbUploadEntry,
    PornhwaDbUploadSeries,
    PornhwaDbUploadState,
} from '@/features/duskreader/upload/Upload.types.ts';
import type { UploadChoice } from '@/features/duskreader/upload/Upload.logic.ts';
import { getCommonChoice, getTitleProgressSummary, UPLOAD_CHOICES } from '@/features/duskreader/upload/Upload.logic.ts';

/** Covers are at least this wide, like the Android app's grid; a 390 px window shows two columns. */
const MIN_CARD_WIDTH = 150;

export const useChoiceLabel = () => {
    const { t } = useLingui();

    return (choice: UploadChoice): string => {
        switch (choice) {
            case 'COMPLETED':
                return t`Completed`;
            case 'READ_SO_FAR':
                return t`Read so far`;
            case 'NONE':
            default:
                return t`None`;
        }
    };
};

const CHOICE_ICONS: Record<UploadChoice, typeof DoneAllIcon> = {
    COMPLETED: DoneAllIcon,
    READ_SO_FAR: MenuBookIcon,
    NONE: CloseIcon,
};

const ChoiceButtons = ({
    choices,
    selected,
    onChoose,
    showNames,
    label,
    disabled,
}: {
    choices: readonly UploadChoice[];
    selected: UploadChoice | null;
    onChoose: (choice: UploadChoice) => void;
    showNames: boolean;
    label: string;
    disabled: boolean;
}) => {
    const getLabel = useChoiceLabel();

    return (
        <ToggleButtonGroup
            exclusive
            fullWidth
            size="small"
            value={selected}
            aria-label={label}
            disabled={disabled}
            onChange={(_, value: UploadChoice | null) => {
                if (value) {
                    onChoose(value);
                }
            }}
        >
            {choices.map((choice) => {
                const Icon = CHOICE_ICONS[choice];
                const name = getLabel(choice);
                // a native tooltip: ToggleButtonGroup needs its buttons as direct children
                return (
                    <ToggleButton
                        key={choice}
                        value={choice}
                        aria-label={showNames ? undefined : name}
                        title={showNames ? undefined : name}
                        sx={{ gap: 0.75, px: 0.5, textTransform: 'none', minWidth: 0 }}
                    >
                        <Icon fontSize="small" aria-hidden />
                        {showNames && (
                            <Box
                                component="span"
                                sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                            >
                                {name}
                            </Box>
                        )}
                    </ToggleButton>
                );
            })}
        </ToggleButtonGroup>
    );
};

const Cover = ({
    entry,
    dimmed,
    children,
}: {
    entry: PornhwaDbUploadEntry;
    dimmed?: boolean;
    children?: ReactNode;
}) => (
    <Box
        sx={{
            position: 'relative',
            aspectRatio: '2 / 3',
            borderRadius: 1,
            overflow: 'hidden',
            bgcolor: 'action.hover',
        }}
    >
        {entry.thumbnailUrl && (
            <Box
                component="img"
                loading="lazy"
                alt=""
                src={requestManager.getValidImgUrlFor(entry.thumbnailUrl)}
                sx={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', opacity: dimmed ? 0.3 : 1 }}
            />
        )}
        {children}
    </Box>
);

const TitleCard = ({
    title,
    canChange,
    canFindSeries,
    onChoose,
    onFindSeries,
}: {
    title: PornhwaDbUploadSeries;
    canChange: boolean;
    canFindSeries: boolean;
    onChoose: (choice: UploadChoice) => void;
    onFindSeries: () => void;
}) => {
    const { t } = useLingui();
    const getLabel = useChoiceLabel();
    const nameId = useId();
    const [entry] = title.entries;
    const entryTitle = entry.title;
    const otherCount = title.entries.length - 1;
    const seriesTitle = title.seriesTitle || t`Unknown title`;
    const summary = getTitleProgressSummary(title);
    let summaryText: string;
    switch (summary.kind) {
        case 'upToDate': {
            const chapter = summary.chapter ?? '?';
            summaryText = t`Up to date at chapter ${chapter}`;
            break;
        }
        case 'change': {
            const { from, to } = summary;
            summaryText = t`Chapter ${from} → ${to}`;
            break;
        }
        case 'new':
        default: {
            const { read, last } = summary;
            summaryText = t`New • ${read} of ${last}`;
            break;
        }
    }

    return (
        <Stack role="group" aria-labelledby={nameId} sx={{ gap: 0.5, minWidth: 0 }}>
            <Cover entry={entry} dimmed={title.choice === 'NONE'}>
                <Chip
                    size="small"
                    label={getLabel(title.choice)}
                    sx={{ position: 'absolute', left: 6, bottom: 6, bgcolor: 'background.paper' }}
                />
            </Cover>
            <Typography id={nameId} variant="body2" noWrap title={entryTitle} sx={{ pt: 0.5 }}>
                {entryTitle}
            </Typography>
            {otherCount > 0 && (
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                    {t`and ${otherCount} more from other sources`}
                </Typography>
            )}
            <Typography variant="caption" noWrap sx={{ color: 'text.secondary' }}>
                {summaryText}
            </Typography>
            <Tooltip title={t`Matched with "${seriesTitle}" on PornhwaDB. Choose to change it.`}>
                <span>
                    <Button
                        size="small"
                        color="inherit"
                        startIcon={<SearchIcon />}
                        onClick={onFindSeries}
                        disabled={!canFindSeries}
                        aria-label={t`Change the series of ${entryTitle}, now ${seriesTitle}`}
                        sx={{
                            justifyContent: 'flex-start',
                            textAlign: 'left',
                            textTransform: 'none',
                            width: '100%',
                            minHeight: 40,
                            '& .MuiButton-startIcon': { alignSelf: 'flex-start', mt: '2px' },
                        }}
                    >
                        <Box
                            component="span"
                            sx={{
                                display: '-webkit-box',
                                WebkitLineClamp: 2,
                                WebkitBoxOrient: 'vertical',
                                overflow: 'hidden',
                                overflowWrap: 'anywhere',
                            }}
                        >
                            {seriesTitle}
                        </Box>
                    </Button>
                </span>
            </Tooltip>
            <ChoiceButtons
                choices={title.choices}
                selected={title.choice}
                onChoose={onChoose}
                showNames={false}
                label={t`What to send for ${entryTitle}`}
                disabled={!canChange}
            />
        </Stack>
    );
};

const UnmatchedCard = ({
    entry,
    canFindSeries,
    onFindSeries,
}: {
    entry: PornhwaDbUploadEntry;
    canFindSeries: boolean;
    onFindSeries: () => void;
}) => {
    const { t } = useLingui();
    const nameId = useId();
    const entryTitle = entry.title;

    return (
        <Stack role="group" aria-labelledby={nameId} sx={{ gap: 0.5, minWidth: 0 }}>
            <Cover entry={entry} />
            <Typography id={nameId} variant="body2" noWrap title={entryTitle} sx={{ py: 0.5 }}>
                {entryTitle}
            </Typography>
            <Button
                variant="outlined"
                size="small"
                startIcon={<SearchIcon />}
                onClick={onFindSeries}
                disabled={!canFindSeries}
                aria-label={t`Find the series of ${entryTitle}`}
            >
                {t`Find series`}
            </Button>
        </Stack>
    );
};

const cardGrid = {
    display: 'grid',
    gridTemplateColumns: `repeat(auto-fill, minmax(min(${MIN_CARD_WIDTH}px, 40%), 1fr))`,
    columnGap: 1.75,
    rowGap: 2.25,
} as const;

export const UploadReview = ({
    state,
    canUpload,
    isStartingUpload,
    onChoose,
    onFindSeries,
    onUpload,
}: {
    state: PornhwaDbUploadState;
    canUpload: boolean;
    isStartingUpload: boolean;
    /** @param seriesId null chooses for every series */
    onChoose: (seriesId: string | null, choice: UploadChoice) => void;
    onFindSeries: (entries: PornhwaDbUploadEntry[]) => void;
    onUpload: () => void;
}) => {
    const { t } = useLingui();
    const unmatchedHeadingRef = useRef<HTMLHeadingElement>(null);
    const { titles, unmatched, isMatching, uploadCount } = state;
    const unmatchedCount = unmatched.length;
    const canFindSeries = canUpload && !isMatching && !isStartingUpload;

    return (
        <Stack sx={{ gap: 2 }}>
            {!!titles.length && (
                <Paper variant="outlined" sx={{ p: 1.5, display: 'flex', flexDirection: 'column', gap: 1 }}>
                    <Stack sx={{ flexDirection: 'row', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                        <Typography variant="subtitle2" component="h2" sx={{ flexGrow: 1 }}>
                            {t`All entries`}
                        </Typography>
                        {!!unmatchedCount && (
                            <Button
                                size="small"
                                onClick={() => {
                                    unmatchedHeadingRef.current?.scrollIntoView({ block: 'start' });
                                    unmatchedHeadingRef.current?.focus();
                                }}
                            >
                                {t`Not matched (${unmatchedCount})`}
                            </Button>
                        )}
                    </Stack>
                    <ChoiceButtons
                        choices={UPLOAD_CHOICES}
                        selected={getCommonChoice(titles)}
                        onChoose={(choice) => onChoose(null, choice)}
                        showNames
                        label={t`What to send for all entries`}
                        disabled={!canUpload}
                    />
                </Paper>
            )}

            {!titles.length && !unmatchedCount && (
                <Typography role="status" variant="body1" sx={{ py: 2 }}>
                    {t`Your PornhwaDB library is up to date.`}
                </Typography>
            )}

            {!!titles.length && (
                <Box
                    component="ul"
                    aria-label={t`Entries to upload`}
                    sx={{ ...cardGrid, listStyle: 'none', m: 0, p: 0 }}
                >
                    {titles.map((title) => (
                        <Box component="li" key={title.seriesId} sx={{ minWidth: 0 }}>
                            <TitleCard
                                title={title}
                                canChange={canUpload && !isStartingUpload}
                                canFindSeries={canFindSeries}
                                onChoose={(choice) => onChoose(title.seriesId, choice)}
                                onFindSeries={() => onFindSeries(title.entries)}
                            />
                        </Box>
                    ))}
                </Box>
            )}

            {!!unmatchedCount && (
                <Stack sx={{ gap: 1.5 }}>
                    <Typography
                        ref={unmatchedHeadingRef}
                        tabIndex={-1}
                        variant="body2"
                        component="h2"
                        sx={{ color: 'text.secondary', scrollMarginTop: 72, outline: 'none' }}
                    >
                        {t`Not matched and left out: ${unmatchedCount}. Find their series to add them.`}
                    </Typography>
                    <Box
                        component="ul"
                        aria-label={t`Entries without a match`}
                        sx={{ ...cardGrid, listStyle: 'none', m: 0, p: 0 }}
                    >
                        {unmatched.map((entry) => (
                            <Box component="li" key={entry.mangaId} sx={{ minWidth: 0 }}>
                                <UnmatchedCard
                                    entry={entry}
                                    canFindSeries={canFindSeries}
                                    onFindSeries={() => onFindSeries([entry])}
                                />
                            </Box>
                        ))}
                    </Box>
                </Stack>
            )}

            {!!titles.length && (
                <Box
                    sx={{
                        position: 'sticky',
                        bottom: 0,
                        py: 1.5,
                        bgcolor: 'background.default',
                        borderTop: 1,
                        borderColor: 'divider',
                    }}
                >
                    <Button
                        variant="contained"
                        fullWidth
                        disabled={!canUpload || !uploadCount || isMatching || isStartingUpload}
                        onClick={onUpload}
                    >
                        {t`Upload (${uploadCount})`}
                    </Button>
                </Box>
            )}
        </Stack>
    );
};
