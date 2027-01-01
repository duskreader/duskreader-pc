/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useMemo, useState } from 'react';
import { useLingui } from '@lingui/react/macro';
import {
    formatSceneChapters,
    getKnownSceneCharacters,
    isSingleChapterScene,
    sceneHasCharacter,
    sortScenesByChapter,
} from '@/features/pornhwadb/PornhwaDb.logic.ts';
import type { PornhwaDbCharacter, PornhwaDbScene } from '@/features/pornhwadb/PornhwaDb.types.ts';
import { PornhwaDbPortrait } from '@/features/pornhwadb/components/PornhwaDbPortrait.tsx';

const COLLAPSED_SCENE_COUNT = 5;

const SceneItem = ({
    scene,
    characters,
    selectedCharacterId,
}: {
    scene: PornhwaDbScene;
    characters: PornhwaDbCharacter[];
    selectedCharacterId: string | undefined;
}) => {
    const { t } = useLingui();
    const chapters = formatSceneChapters(scene);
    const sceneCharacters = getKnownSceneCharacters(scene, characters);

    return (
        <Stack
            component="li"
            sx={{
                gap: 0.75,
                py: 1,
                borderBottom: 1,
                borderColor: 'divider',
                '&:last-of-type': { borderBottom: 0 },
            }}
        >
            <Typography variant="subtitle2" component="p">
                {isSingleChapterScene(scene) ? t`Chapter ${chapters}` : t`Chapters ${chapters}`}
            </Typography>
            {scene.description && (
                <Typography variant="body2" sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>
                    {scene.description}
                </Typography>
            )}
            {!!sceneCharacters.length && (
                <Stack component="ul" sx={{ flexDirection: 'row', flexWrap: 'wrap', gap: 0.5, p: 0, m: 0 }}>
                    {sceneCharacters.map((character) => (
                        <Stack component="li" key={character.id} sx={{ listStyle: 'none', minWidth: 0 }}>
                            <Chip
                                size="small"
                                label={character.name}
                                color={character.id === selectedCharacterId ? 'primary' : 'default'}
                                avatar={<PornhwaDbPortrait character={character} width={18} decorative />}
                                sx={{ maxWidth: '100%' }}
                            />
                        </Stack>
                    ))}
                </Stack>
            )}
            {!!scene.tags.length && (
                <Stack component="ul" sx={{ flexDirection: 'row', flexWrap: 'wrap', gap: 0.5, p: 0, m: 0 }}>
                    {scene.tags.map((tag) => (
                        <Stack component="li" key={tag} sx={{ listStyle: 'none', minWidth: 0 }}>
                            <Chip size="small" variant="outlined" label={tag} sx={{ maxWidth: '100%' }} />
                        </Stack>
                    ))}
                </Stack>
            )}
        </Stack>
    );
};

/**
 * The scenes sorted by chapter. While a character is picked, only the scenes with them are listed, the same way the
 * chapter list only shows their chapters.
 */
export const PornhwaDbScenes = ({
    scenes,
    characters,
    selectedCharacter,
}: {
    scenes: PornhwaDbScene[];
    characters: PornhwaDbCharacter[];
    selectedCharacter: Pick<PornhwaDbCharacter, 'id' | 'name'> | undefined;
}) => {
    const { t } = useLingui();
    const [isExpanded, setIsExpanded] = useState(false);

    const sortedScenes = useMemo(() => sortScenesByChapter(scenes), [scenes]);
    const visibleScenes = useMemo(
        () =>
            selectedCharacter
                ? sortedScenes.filter((scene) => sceneHasCharacter(scene, selectedCharacter.id))
                : sortedScenes,
        [sortedScenes, selectedCharacter],
    );
    const shownScenes = isExpanded ? visibleScenes : visibleScenes.slice(0, COLLAPSED_SCENE_COUNT);
    const sceneCount = visibleScenes.length;
    const totalSceneCount = scenes.length;

    const characterName = selectedCharacter?.name;
    let title = t`Scenes (${totalSceneCount})`;
    if (characterName) {
        title = t`Scenes with ${characterName} (${sceneCount} of ${totalSceneCount})`;
    }

    return (
        <Stack sx={{ gap: 0.5 }}>
            <Typography variant="subtitle1" component="h4" sx={{ fontWeight: 'bold' }}>
                {title}
            </Typography>
            {!totalSceneCount && (
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    {t`No scenes listed for this series.`}
                </Typography>
            )}
            {!!totalSceneCount && !sceneCount && (
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    {t`No scenes listed for ${characterName}.`}
                </Typography>
            )}
            {!!shownScenes.length && (
                <Stack component="ul" sx={{ p: 0, m: 0, listStyle: 'none' }}>
                    {shownScenes.map((scene) => (
                        <SceneItem
                            key={scene.id}
                            scene={scene}
                            characters={characters}
                            selectedCharacterId={selectedCharacter?.id}
                        />
                    ))}
                </Stack>
            )}
            {sceneCount > COLLAPSED_SCENE_COUNT && (
                <Button
                    size="small"
                    onClick={() => setIsExpanded(!isExpanded)}
                    aria-expanded={isExpanded}
                    sx={{ alignSelf: 'flex-start' }}
                >
                    {isExpanded ? t`Show fewer scenes` : t`Show all ${sceneCount} scenes`}
                </Button>
            )}
        </Stack>
    );
};
