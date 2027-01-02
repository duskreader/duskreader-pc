/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import CircularProgress from '@mui/material/CircularProgress';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import MenuBookIcon from '@mui/icons-material/MenuBook';
import { Fragment, useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { useLingui } from '@lingui/react/macro';
import { AppRoutes } from '@/base/AppRoute.constants.ts';
import { defaultPromiseErrorHandler } from '@/lib/DefaultPromiseErrorHandler.ts';
import { requestManager } from '@/lib/requests/RequestManager.ts';
import { GET_CHAPTERS_MANGA } from '@/lib/graphql/chapter/ChapterQuery.ts';
import type { GetChaptersMangaQuery, GetChaptersMangaQueryVariables } from '@/lib/graphql/generated/graphql.ts';
import { Chapters } from '@/features/chapter/services/Chapters.ts';
import { useChapterListOptions } from '@/features/chapter/utils/ChapterList.util.tsx';
import type {
    ChapterNumberInfo,
    ChapterReadInfo,
    ChapterScanlatorInfo,
    ChapterSourceOrderInfo,
} from '@/features/chapter/Chapter.types.ts';
import type { MangaIdInfo, MangaTitleInfo } from '@/features/manga/Manga.types.ts';
import type { GqlMetaHolder } from '@/features/metadata/Metadata.types.ts';
import { getCharacterColor } from '@/features/duskreader/characterlines/CharacterLines.logic.ts';
import { DuskreaderSceneActions } from '@/features/duskreader/saved/components/DuskreaderSceneActions.tsx';
import {
    countCharacterScenes,
    findSceneChapter,
    formatChapter,
    formatSceneChapters,
    getKnownSceneCharacters,
    isSingleChapterScene,
    sceneHasCharacter,
    sortScenesByChapter,
} from '@/features/pornhwadb/PornhwaDb.logic.ts';
import { PornhwaDbCharacterDot } from '@/features/pornhwadb/components/PornhwaDbCharacterDot.tsx';
import { usePornhwaDbSeries } from '@/features/pornhwadb/PornhwaDb.requests.ts';
import type {
    PornhwaDbCharacter,
    PornhwaDbScene,
    PornhwaDbSeriesDetails,
} from '@/features/pornhwadb/PornhwaDb.types.ts';
import { PornhwaDbCharacterPeek } from '@/features/pornhwadb/components/PornhwaDbCharacterPeek.tsx';
import { PornhwaDbFindSeriesDialog } from '@/features/pornhwadb/components/PornhwaDbFindSeriesDialog.tsx';
import { PornhwaDbPortrait } from '@/features/pornhwadb/components/PornhwaDbPortrait.tsx';
import { PornhwaDbStatus } from '@/features/pornhwadb/components/PornhwaDbStatus.tsx';

const MAX_FACES = 3;
const FACE_SIZE = 36;
const FACE_OVERLAP = 14;
const FACES_WIDTH = MAX_FACES * FACE_SIZE - (MAX_FACES - 1) * FACE_OVERLAP;

const faceSx = {
    borderRadius: '50%',
    border: 2,
    borderColor: 'background.default',
    '&:not(:first-of-type)': { ml: `-${FACE_OVERLAP}px` },
};

/** The faces of a scene, overlapping. The last one is a number when there are more than fit. */
const SceneFaces = ({
    characters,
    sceneCounts,
}: {
    characters: PornhwaDbCharacter[];
    sceneCounts: Map<string, number>;
}) => {
    const shownCharacters = characters.length > MAX_FACES ? characters.slice(0, MAX_FACES - 1) : characters;
    const hiddenCount = characters.length - shownCharacters.length;

    return (
        <Stack aria-hidden sx={{ flexDirection: 'row', flexShrink: 0, width: FACES_WIDTH }}>
            {shownCharacters.map((character) => (
                <PornhwaDbCharacterPeek
                    key={character.id}
                    character={character}
                    sceneCount={sceneCounts.get(character.id) ?? 0}
                >
                    <Box sx={faceSx}>
                        <PornhwaDbPortrait
                            character={character}
                            width={FACE_SIZE - 4}
                            decorative
                            sx={{ borderRadius: '50%' }}
                        />
                    </Box>
                </PornhwaDbCharacterPeek>
            ))}
            {hiddenCount > 0 && (
                <Stack
                    sx={{
                        ...faceSx,
                        width: FACE_SIZE,
                        height: FACE_SIZE,
                        alignItems: 'center',
                        justifyContent: 'center',
                        bgcolor: 'background.paper',
                    }}
                >
                    <Typography variant="caption">+{hiddenCount}</Typography>
                </Stack>
            )}
        </Stack>
    );
};

/** What the scene list needs of the source's chapters to open a scene in the reader. */
type PornhwaDbSceneChapterSource = {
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
    sceneCounts,
    chapterSource,
}: {
    scene: PornhwaDbScene;
    characters: PornhwaDbCharacter[];
    sceneCounts: Map<string, number>;
    chapterSource: PornhwaDbSceneChapterSource;
}) => {
    const { t } = useLingui();
    const chapters = formatSceneChapters(scene);
    const sceneCharacters = getKnownSceneCharacters(scene, characters);
    const label = isSingleChapterScene(scene) ? t`Chapter ${chapters}` : t`Chapters ${chapters}`;
    const summary = [scene.description, scene.tags.join(', ')].filter(Boolean).join(' · ');

    return (
        <Stack
            component="li"
            sx={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 1.5,
                minHeight: 76,
                px: 2,
                py: 1,
                borderBottom: 1,
                borderColor: 'divider',
            }}
        >
            <SceneFaces characters={sceneCharacters} sceneCounts={sceneCounts} />
            <Stack sx={{ flexGrow: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                <SceneChapterHeading scene={scene} label={label} chapterSource={chapterSource} />
                {!!sceneCharacters.length && (
                    <Typography variant="body2">
                        {sceneCharacters.map((character, index) => (
                            <Fragment key={character.id}>
                                {index > 0 && ', '}
                                <PornhwaDbCharacterDot
                                    color={getCharacterColor(characters.indexOf(character))}
                                    sx={{ mr: 0.5 }}
                                />
                                {character.name}
                            </Fragment>
                        ))}
                    </Typography>
                )}
                {summary && (
                    <Typography variant="body2" sx={{ color: 'text.secondary', whiteSpace: 'pre-line' }}>
                        {summary}
                    </Typography>
                )}
            </Stack>
            <DuskreaderSceneActions mangaId={chapterSource.mangaId} scene={scene} chapters={chapterSource.chapters} />
        </Stack>
    );
};

/** Faces that show only the scenes of one character. Picking the same one again shows all scenes. */
const SceneCharacterFilter = ({
    characters,
    sceneCounts,
    selectedId,
    onSelect,
}: {
    characters: PornhwaDbCharacter[];
    sceneCounts: Map<string, number>;
    selectedId: string | undefined;
    onSelect: (characterId: string | undefined) => void;
}) => {
    const { t } = useLingui();

    return (
        <Stack
            role="group"
            aria-label={t`Show only the scenes of a character`}
            sx={{ flexDirection: 'row', flexShrink: 0, overflowX: 'auto', px: 1.5, py: 0.5 }}
        >
            {characters.map((character) => {
                const isSelected = character.id === selectedId;

                return (
                    <PornhwaDbCharacterPeek
                        key={character.id}
                        character={character}
                        sceneCount={sceneCounts.get(character.id) ?? 0}
                    >
                        <ButtonBase
                            aria-label={character.name}
                            aria-pressed={isSelected}
                            onClick={() => onSelect(isSelected ? undefined : character.id)}
                            sx={{
                                flexShrink: 0,
                                p: '3px',
                                borderRadius: '50%',
                                border: 2,
                                borderColor: isSelected ? 'text.primary' : 'transparent',
                                '&.Mui-focusVisible': { borderColor: 'primary.main' },
                            }}
                        >
                            <PornhwaDbPortrait
                                character={character}
                                width={38}
                                decorative
                                sx={{ borderRadius: '50%' }}
                            />
                        </ButtonBase>
                    </PornhwaDbCharacterPeek>
                );
            })}
        </Stack>
    );
};

const SceneList = ({
    details: { scenes, characters },
    chapterSource,
}: {
    details: PornhwaDbSeriesDetails;
    chapterSource: PornhwaDbSceneChapterSource;
}) => {
    const { t } = useLingui();
    const [selectedId, setSelectedId] = useState<string>();

    const sortedScenes = useMemo(() => sortScenesByChapter(scenes), [scenes]);
    const sceneCounts = useMemo(
        () => new Map(characters.map((character) => [character.id, countCharacterScenes(scenes, character.id)])),
        [characters, scenes],
    );
    const charactersInScenes = characters.filter((character) => sceneCounts.get(character.id));
    const selectedCharacter = charactersInScenes.find((character) => character.id === selectedId);
    const shownScenes = selectedCharacter
        ? sortedScenes.filter((scene) => sceneHasCharacter(scene, selectedCharacter.id))
        : sortedScenes;

    const characterName = selectedCharacter?.name;
    const sceneCount = shownScenes.length;
    const totalSceneCount = scenes.length;

    return (
        <>
            {!!charactersInScenes.length && (
                <SceneCharacterFilter
                    characters={charactersInScenes}
                    sceneCounts={sceneCounts}
                    selectedId={selectedCharacter?.id}
                    onSelect={setSelectedId}
                />
            )}
            <Typography role="status" variant="body2" sx={{ px: 2, py: 0.5, color: 'text.secondary' }}>
                {characterName && t`Scenes with ${characterName} (${sceneCount} of ${totalSceneCount})`}
            </Typography>
            <Stack component="ul" sx={{ p: 0, m: 0, listStyle: 'none' }}>
                {shownScenes.map((scene) => (
                    <SceneItem
                        key={scene.id}
                        scene={scene}
                        characters={characters}
                        sceneCounts={sceneCounts}
                        chapterSource={chapterSource}
                    />
                ))}
            </Stack>
        </>
    );
};

/** The scenes of a series sorted by chapter, shown in place of the chapter list. */
export const PornhwaDbScenes = ({ manga }: { manga: MangaIdInfo & MangaTitleInfo & GqlMetaHolder }) => {
    const { t } = useLingui();
    const { data, loading, error, refetch } = usePornhwaDbSeries(manga.id);
    const [isFindSeriesOpen, setIsFindSeriesOpen] = useState(false);

    const payload = data?.pornhwaDbSeries;
    const details = payload?.details;

    // the same query as the chapter list, so the scenes can open their chapters in the reader
    const { data: chaptersData } = requestManager.useGetMangaChapters<
        GetChaptersMangaQuery,
        GetChaptersMangaQueryVariables
    >(GET_CHAPTERS_MANGA, manga.id);
    const { excludedScanlators } = useChapterListOptions(manga);
    const chapterSource = { mangaId: manga.id, chapters: chaptersData?.chapters.nodes, excludedScanlators };

    return (
        <>
            {details?.scenes.length ? (
                <SceneList key={details.seriesId} details={details} chapterSource={chapterSource} />
            ) : (
                <Stack sx={{ alignItems: 'center', px: 3, py: 6 }}>
                    {!payload && !error && <CircularProgress aria-label={t`Loading`} />}
                    {details ? (
                        <Typography sx={{ color: 'text.secondary' }}>{t`No scenes listed for this series.`}</Typography>
                    ) : (
                        <PornhwaDbStatus
                            payload={payload}
                            error={error}
                            isWorking={loading}
                            onRetry={() => {
                                refetch().catch(defaultPromiseErrorHandler('PornhwaDbScenes::refetch'));
                            }}
                            onFindSeries={() => setIsFindSeriesOpen(true)}
                        />
                    )}
                </Stack>
            )}
            <PornhwaDbFindSeriesDialog
                open={isFindSeriesOpen}
                mangaId={manga.id}
                mangaTitle={manga.title}
                onClose={() => setIsFindSeriesOpen(false)}
            />
        </>
    );
};
