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
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { Theme } from '@mui/material/styles';
import { useState } from 'react';
import { useLingui } from '@lingui/react/macro';
import { CustomTooltip } from '@/base/components/CustomTooltip.tsx';
import { CHARACTER_LINE_SIZES } from '@/features/duskreader/characterlines/CharacterLines.logic.ts';
import type { CharacterColor } from '@/features/duskreader/characterlines/CharacterLines.logic.ts';
import type { CharacterLineSegment, CharacterLines } from '@/features/duskreader/characterlines/useCharacterLines.ts';
import { formatSceneChapters, isSingleChapterScene } from '@/features/pornhwadb/PornhwaDb.logic.ts';

const { edge, laneSpacing } = CHARACTER_LINE_SIZES;

const colorSx = (color: CharacterColor | undefined) => (theme: Theme) => ({
    backgroundColor: color?.light ?? theme.vars.palette.text.disabled,
    ...theme.applyStyles('dark', { backgroundColor: color?.dark ?? theme.vars.palette.text.disabled }),
});

const useSceneLabel = () => {
    const { t } = useLingui();
    return (segment: CharacterLineSegment) => {
        const chapters = formatSceneChapters(segment.scene);
        return isSingleChapterScene(segment.scene) ? t`Chapter ${chapters}` : t`Chapters ${chapters}`;
    };
};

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
            {segments.map((segment) => (
                <Stack key={segment.scene.id} sx={{ gap: 0.25 }}>
                    <Typography variant="caption" sx={{ fontWeight: 'bold' }}>
                        {getSceneLabel(segment)}
                    </Typography>
                    {segment.characters.map((character) => (
                        <Stack key={character.id} sx={{ flexDirection: 'row', alignItems: 'center', gap: 0.75 }}>
                            <Box
                                aria-hidden
                                sx={[
                                    { width: 10, height: 10, borderRadius: '50%', flexShrink: 0 },
                                    colorSx(colors.get(character.id)),
                                ]}
                            />
                            <Typography variant="caption">{character.name}</Typography>
                        </Stack>
                    ))}
                </Stack>
            ))}
        </Stack>
    );
};

/**
 * The coloured lines of one row of the chapter list, one per character with a scene in that chapter. Hovering over
 * or focusing them shows the names.
 *
 * @param topInset the space above the row's card, which lines that go on from the row above run through
 */
export const CharacterLinesColumn = ({
    lines,
    segments,
    topInset = 0,
}: {
    lines: CharacterLines;
    segments: CharacterLineSegment[];
    topInset?: number;
}) => {
    const { t } = useLingui();
    const getSceneLabel = useSceneLabel();
    const [isOpen, setIsOpen] = useState(false);
    const { width, laneWidth, colors } = lines;

    if (!segments.length) {
        return <Box sx={{ width, flexShrink: 0 }} />;
    }

    const description = segments
        .map((segment) => `${getSceneLabel(segment)}: ${segment.characters.map(({ name }) => name).join(', ')}`)
        .join('; ');

    return (
        <CustomTooltip
            title={<SegmentsTooltip segments={segments} colors={colors} />}
            placement="right"
            open={isOpen}
            onOpen={() => setIsOpen(true)}
            onClose={() => setIsOpen(false)}
            describeChild
        >
            <Box
                tabIndex={0}
                role="img"
                aria-label={t`Characters with scenes here: ${description}`}
                onClick={() => setIsOpen(!isOpen)}
                sx={{
                    position: 'relative',
                    width,
                    flexShrink: 0,
                    alignSelf: 'stretch',
                    cursor: 'pointer',
                    borderRadius: 1,
                    outlineOffset: -2,
                    '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main' },
                }}
            >
                {segments.flatMap((segment) =>
                    segment.characters.map((character, index) => (
                        <Box
                            key={`${segment.scene.id}-${character.id}`}
                            aria-hidden
                            sx={[
                                {
                                    position: 'absolute',
                                    left: edge + laneWidth * (segment.firstLane + index),
                                    width: laneWidth - laneSpacing,
                                    top: segment.isTop ? topInset + laneSpacing : 0,
                                    bottom: segment.isBottom ? laneSpacing : 0,
                                    borderTopLeftRadius: segment.isTop ? edge : 0,
                                    borderTopRightRadius: segment.isTop ? edge : 0,
                                    borderBottomLeftRadius: segment.isBottom ? edge : 0,
                                    borderBottomRightRadius: segment.isBottom ? edge : 0,
                                },
                                colorSx(colors.get(character.id)),
                            ]}
                        />
                    )),
                )}
            </Box>
        </CustomTooltip>
    );
};
