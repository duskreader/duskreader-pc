/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (eu.kanade.presentation.manga.components.SceneLines).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useId } from 'react';
import { useLingui } from '@lingui/react/macro';
import type { CharacterLineSegment, CharacterLines } from '@/features/duskreader/characterlines/useCharacterLines.ts';
import { useSceneLabel } from '@/features/duskreader/characterlines/useSceneLabel.ts';
import { formatSceneChapters } from '@/features/pornhwadb/PornhwaDb.logic.ts';
import { PornhwaDbCharacterDot } from '@/features/pornhwadb/components/PornhwaDbCharacterDot.tsx';
import { PornhwaDbPortrait } from '@/features/pornhwadb/components/PornhwaDbPortrait.tsx';

/** The scenes in a chapter with their characters, and a button to read it. */
export const CharacterLinesDialog = ({
    segments,
    colors,
    chapterNumber,
    open,
    onClose,
    onOpenChapter,
}: {
    segments: CharacterLineSegment[];
    colors: CharacterLines['colors'];
    chapterNumber: number;
    open: boolean;
    onClose: () => void;
    onOpenChapter: () => void;
}) => {
    const { t } = useLingui();
    const titleId = useId();
    const getSceneLabel = useSceneLabel();
    const chapter = formatSceneChapters({ chapterStart: chapterNumber });

    return (
        <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs" aria-labelledby={titleId}>
            <DialogTitle id={titleId}>{t`Scenes in chapter ${chapter}`}</DialogTitle>
            <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                {segments.map(({ scene, characters }) => (
                    <Stack key={scene.id} sx={{ gap: 1, overflowWrap: 'anywhere' }}>
                        <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 'bold' }}>
                            {getSceneLabel(scene)}
                        </Typography>
                        {characters.map((character) => (
                            <Stack key={character.id} sx={{ flexDirection: 'row', alignItems: 'center', gap: 1 }}>
                                <PornhwaDbPortrait
                                    character={character}
                                    width={40}
                                    decorative
                                    sx={{ borderRadius: '50%' }}
                                />
                                <PornhwaDbCharacterDot color={colors.get(character.id)} />
                                <Typography variant="body2">{character.name}</Typography>
                            </Stack>
                        ))}
                        {scene.description && (
                            <Typography variant="body2" sx={{ whiteSpace: 'pre-line' }}>
                                {scene.description}
                            </Typography>
                        )}
                        {!!scene.tags.length && (
                            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                                {scene.tags.join(', ')}
                            </Typography>
                        )}
                    </Stack>
                ))}
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}>{t`Close`}</Button>
                <Button variant="contained" onClick={onOpenChapter}>
                    {t`Open chapter ${chapter}`}
                </Button>
            </DialogActions>
        </Dialog>
    );
};
