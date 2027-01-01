/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import MenuBookIcon from '@mui/icons-material/MenuBook';
import { useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { useLingui } from '@lingui/react/macro';
import { AppRoutes } from '@/base/AppRoute.constants.ts';
import { Chapters } from '@/features/chapter/services/Chapters.ts';
import type {
    ChapterNumberInfo,
    ChapterReadInfo,
    ChapterScanlatorInfo,
    ChapterSourceOrderInfo,
} from '@/features/chapter/Chapter.types.ts';
import {
    findSceneChapter,
    formatChapter,
    formatSceneChapters,
    getKnownSceneCharacters,
    isSingleChapterScene,
    sceneHasCharacter,
    sortScenesByChapter,
} from '@/features/pornhwadb/PornhwaDb.logic.ts';
import type { PornhwaDbCharacter, PornhwaDbScene } from '@/features/pornhwadb/PornhwaDb.types.ts';
import { PornhwaDbPortrait } from '@/features/pornhwadb/components/PornhwaDbPortrait.tsx';
import { DuskreaderSceneActions } from '@/features/duskreader/saved/components/DuskreaderSceneActions.tsx';

const COLLAPSED_SCENE_COUNT = 5;

/** What the scene list needs of the source's chapters to open a scene in the reader. */
export type PornhwaDbSceneChapterSource = {
    mangaId: number;
    /** The entry's chapters, or undefined while they load */
    chapters:
        | readonly (ChapterNumberInfo & ChapterSourceOrderInfo & ChapterReadInfo & ChapterScanlatorInfo)[]
        | undefined;
    /** Chapters of scanlators the user hides in the chapter list are used only when no other has the number */
    excludedScanlators: readonly string[];
};

/** The scene's chapters as a link to the reader, or a note that the source doesn't have them. */
const SceneChapterHeading = ({
    scene,
    label,
    chapterSource,
}: {
    scene: PornhwaDbScene;
    label: string;
    chapterSource: PornhwaDbSceneChapterSource;
}) => {
    const { t } = useLingui();
    const { mangaId, chapters, excludedScanlators } = chapterSource;
    const target = useMemo(
        () =>
            chapters
                ? findSceneChapter(
                      chapters,
                      scene,
                      ({ scanlator }) => !scanlator || !excludedScanlators.includes(scanlator),
                  )
                : undefined,
        [chapters, scene, excludedScanlators],
    );
    const startChapter = formatChapter(scene.chapterStart);
    const range = formatSceneChapters(scene);

    if (target === undefined) {
        return (
            <Typography variant="subtitle2" component="p">
                {label}
            </Typography>
        );
    }

    if (target === null) {
        return (
            <Stack sx={{ gap: 0.25 }}>
                <Typography variant="subtitle2" component="p">
                    {label}
                </Typography>
                <Typography variant="caption" sx={{ color: 'warning.main' }}>
                    {isSingleChapterScene(scene)
                        ? t`This source doesn't have chapter ${startChapter}, so the scene can't be opened.`
                        : t`This source doesn't have chapters ${range}, so the scene can't be opened.`}
                </Typography>
            </Stack>
        );
    }

    const openedChapter = formatChapter(target.chapter.chapterNumber);

    return (
        <Stack sx={{ gap: 0.25, alignItems: 'flex-start' }}>
            <Link
                component={RouterLink}
                to={AppRoutes.reader.path(mangaId, target.chapter.sourceOrder)}
                state={Chapters.getReaderOpenChapterLocationState(target.chapter, true)}
                variant="subtitle2"
                aria-label={t`Read chapter ${openedChapter} (${label})`}
                sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}
            >
                <MenuBookIcon sx={{ fontSize: '1.1em' }} aria-hidden />
                {label}
            </Link>
            {!target.isStartChapter && (
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                    {t`This source doesn't have chapter ${startChapter}, so chapter ${openedChapter} opens.`}
                </Typography>
            )}
        </Stack>
    );
};

const SceneItem = ({
    scene,
    characters,
    selectedCharacterId,
    chapterSource,
}: {
    scene: PornhwaDbScene;
    characters: PornhwaDbCharacter[];
    selectedCharacterId: string | undefined;
    chapterSource: PornhwaDbSceneChapterSource;
}) => {
    const { t } = useLingui();
    const chapters = formatSceneChapters(scene);
    const sceneCharacters = getKnownSceneCharacters(scene, characters);
    const label = isSingleChapterScene(scene) ? t`Chapter ${chapters}` : t`Chapters ${chapters}`;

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
            <Stack sx={{ flexDirection: 'row', alignItems: 'flex-start', gap: 1, justifyContent: 'space-between' }}>
                <SceneChapterHeading scene={scene} label={label} chapterSource={chapterSource} />
                <DuskreaderSceneActions
                    mangaId={chapterSource.mangaId}
                    scene={scene}
                    chapters={chapterSource.chapters}
                />
            </Stack>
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
    chapterSource,
}: {
    scenes: PornhwaDbScene[];
    characters: PornhwaDbCharacter[];
    selectedCharacter: Pick<PornhwaDbCharacter, 'id' | 'name'> | undefined;
    chapterSource: PornhwaDbSceneChapterSource;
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
                            chapterSource={chapterSource}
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
