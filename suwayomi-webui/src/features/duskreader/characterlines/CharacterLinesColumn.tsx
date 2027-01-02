/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// The drawing follows Duskreader for Android, https://github.com/duskreader/duskreader
// (eu.kanade.presentation.manga.components.SceneLines).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { useLingui } from '@lingui/react/macro';
import { CustomTooltip } from '@/base/components/CustomTooltip.tsx';
import { CHARACTER_LINE_SIZES } from '@/features/duskreader/characterlines/CharacterLines.logic.ts';
import { CharacterLinesDialog } from '@/features/duskreader/characterlines/CharacterLinesDialog.tsx';
import type { CharacterLineSegment, CharacterLines } from '@/features/duskreader/characterlines/useCharacterLines.ts';
import { useSceneLabel } from '@/features/duskreader/characterlines/useSceneLabel.ts';
import { getCharacterColorSx, PornhwaDbCharacterDot } from '@/features/pornhwadb/components/PornhwaDbCharacterDot.tsx';

const { edge, laneSpacing } = CHARACTER_LINE_SIZES;

/** Who has a scene in the row, with the colour of their line. */
const SegmentsTooltip = ({
    segments,
    colors,
}: {
    segments: CharacterLineSegment[];
    colors: CharacterLines['colors'];
}) => {
    const getSceneLabel = useSceneLabel();

    return (
        <Stack sx={{ gap: 1, py: 0.5 }}>
            {segments.map(({ scene, characters }) => (
                <Stack key={scene.id} sx={{ gap: 0.25 }}>
                    <Typography variant="caption" sx={{ fontWeight: 'bold' }}>
                        {getSceneLabel(scene)}
                    </Typography>
                    {characters.map((character) => (
                        <Stack key={character.id} sx={{ flexDirection: 'row', alignItems: 'center', gap: 0.75 }}>
                            <PornhwaDbCharacterDot color={colors.get(character.id)} />
                            <Typography variant="caption">{character.name}</Typography>
                        </Stack>
                    ))}
                </Stack>
            ))}
        </Stack>
    );
};

const Lines = ({
    lines: { laneWidth, colors },
    segments,
    topInset,
}: {
    lines: CharacterLines;
    segments: CharacterLineSegment[];
    topInset: number;
}) =>
    segments.flatMap((segment) =>
        segment.characters.map((character, index) => (
            <Box
                key={`${segment.scene.id}-${character.id}`}
                component="span"
                aria-hidden
                data-testid="character-line"
                sx={[
                    {
                        position: 'absolute',
                        left: edge + laneWidth * (segment.firstLane + index),
                        width: Math.max(1, laneWidth - laneSpacing),
                        top: segment.isTop ? topInset + laneSpacing : 0,
                        bottom: segment.isBottom ? laneSpacing : 0,
                        borderTopLeftRadius: segment.isTop ? edge : 0,
                        borderTopRightRadius: segment.isTop ? edge : 0,
                        borderBottomLeftRadius: segment.isBottom ? edge : 0,
                        borderBottomRightRadius: segment.isBottom ? edge : 0,
                    },
                    getCharacterColorSx(colors.get(character.id)),
                ]}
            />
        )),
    );

/**
 * The coloured lines of one row of the chapter list, one per character with a scene in that chapter. Hovering over
 * or focusing them shows the names, and a click the scenes. Between two chapters they are only drawn.
 *
 * @param topInset the space above the row's card, which lines that go on from the row above run through
 */
export const CharacterLinesColumn = ({
    lines,
    segments,
    topInset = 0,
    chapterNumber,
    onOpenChapter,
}: {
    lines: CharacterLines;
    segments: CharacterLineSegment[];
    topInset?: number;
    chapterNumber?: number;
    onOpenChapter?: () => void;
}) => {
    const { t } = useLingui();
    const getSceneLabel = useSceneLabel();
    const [isDialogOpen, setIsDialogOpen] = useState(false);
    const { width, colors } = lines;

    if (!segments.length || chapterNumber === undefined || !onOpenChapter) {
        return (
            <Box sx={{ position: 'relative', width, flexShrink: 0 }}>
                <Lines lines={lines} segments={segments} topInset={topInset} />
            </Box>
        );
    }

    const description = segments
        .map(({ scene, characters }) => `${getSceneLabel(scene)}: ${characters.map(({ name }) => name).join(', ')}`)
        .join('; ');

    return (
        <>
            <CustomTooltip
                title={<SegmentsTooltip segments={segments} colors={colors} />}
                placement="right"
                describeChild
            >
                <ButtonBase
                    disableRipple
                    aria-label={t`Characters with scenes here: ${description}`}
                    aria-haspopup="dialog"
                    onClick={() => setIsDialogOpen(true)}
                    sx={{
                        position: 'relative',
                        width,
                        flexShrink: 0,
                        alignSelf: 'stretch',
                        borderRadius: 1,
                        outlineOffset: -2,
                        '&:hover': { bgcolor: 'action.hover' },
                        '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main' },
                    }}
                >
                    <Lines lines={lines} segments={segments} topInset={topInset} />
                </ButtonBase>
            </CustomTooltip>
            {isDialogOpen && (
                <CharacterLinesDialog
                    open
                    segments={segments}
                    colors={colors}
                    chapterNumber={chapterNumber}
                    onClose={() => setIsDialogOpen(false)}
                    onOpenChapter={onOpenChapter}
                />
            )}
        </>
    );
};
