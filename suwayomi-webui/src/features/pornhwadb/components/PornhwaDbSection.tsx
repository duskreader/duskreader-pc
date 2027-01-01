/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import Link from '@mui/material/Link';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import RefreshIcon from '@mui/icons-material/Refresh';
import SearchIcon from '@mui/icons-material/Search';
import LinkOffIcon from '@mui/icons-material/LinkOff';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import PopupState, { bindMenu, bindTrigger } from 'material-ui-popup-state';
import type { ReactNode } from 'react';
import { useEffect, useId, useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { AppRoutes } from '@/base/AppRoute.constants.ts';
import { CustomTooltip } from '@/base/components/CustomTooltip.tsx';
import { TypographyMaxLines } from '@/base/components/texts/TypographyMaxLines.tsx';
import { dateTimeFormatter } from '@/base/utils/DateHelper.ts';
import { Notifications } from '@/base/notification/Notifications.ts';
import { defaultPromiseErrorHandler } from '@/lib/DefaultPromiseErrorHandler.ts';
import { getErrorMessage } from '@/lib/HelperFunctions.ts';
import type { MangaIdInfo, MangaMetaInfo, MangaTitleInfo } from '@/features/manga/Manga.types.ts';
import { requestManager } from '@/lib/requests/RequestManager.ts';
import { GET_CHAPTERS_MANGA } from '@/lib/graphql/chapter/ChapterQuery.ts';
import type { GetChaptersMangaQuery, GetChaptersMangaQueryVariables } from '@/lib/graphql/generated/graphql.ts';
import { useChapterListOptions } from '@/features/chapter/utils/ChapterList.util.tsx';
import type { GqlMetaHolder } from '@/features/metadata/Metadata.types.ts';
import {
    countCharacterScenes,
    getCharacterChapterRanges,
    shortenErrorMessage,
} from '@/features/pornhwadb/PornhwaDb.logic.ts';
import { PornhwaDbRequests, usePornhwaDbSeries } from '@/features/pornhwadb/PornhwaDb.requests.ts';
import type {
    PornhwaDbCharacter,
    PornhwaDbSeriesDetails,
    PornhwaDbSeriesStatus,
} from '@/features/pornhwadb/PornhwaDb.types.ts';
import {
    PornhwaDbCharacterFilter,
    usePornhwaDbCharacterFilter,
} from '@/features/pornhwadb/PornhwaDbCharacterFilter.ts';
import { PornhwaDbCharacterButton } from '@/features/pornhwadb/components/PornhwaDbCharacterButton.tsx';
import { PornhwaDbScenes } from '@/features/pornhwadb/components/PornhwaDbScenes.tsx';
import type { PornhwaDbSceneChapterSource } from '@/features/pornhwadb/components/PornhwaDbScenes.tsx';
import { PornhwaDbFindSeriesDialog } from '@/features/pornhwadb/components/PornhwaDbFindSeriesDialog.tsx';

const COLLAPSED_CHARACTER_COUNT = 12;

const StatusMessage = ({ text, children }: { text: string; children?: ReactNode }) => (
    <Stack role="status" sx={{ gap: 1, alignItems: 'flex-start' }}>
        <Typography variant="body2" sx={{ color: 'text.secondary', overflowWrap: 'anywhere' }}>
            {text}
        </Typography>
        {children && <Stack sx={{ flexDirection: 'row', flexWrap: 'wrap', gap: 1 }}>{children}</Stack>}
    </Stack>
);

const SettingsButton = ({ label }: { label: string }) => (
    <Button component={RouterLink} to={AppRoutes.settings.children.pornhwaDb.path} variant="outlined" size="small">
        {label}
    </Button>
);

const SelectedCharacterInfo = ({
    character,
    sceneCount,
    onShowAll,
}: {
    character: PornhwaDbCharacter;
    sceneCount: number;
    onShowAll: () => void;
}) => {
    const { t } = useLingui();
    const [isDescriptionExpanded, setIsDescriptionExpanded] = useState(false);
    const { name } = character;

    return (
        <Stack
            sx={{
                gap: 0.5,
                p: 1.5,
                borderRadius: 1,
                border: 1,
                borderColor: 'divider',
                bgcolor: 'action.hover',
            }}
        >
            <Typography variant="subtitle2" component="p" sx={{ overflowWrap: 'anywhere' }}>
                {character.role ? `${name} · ${character.role}` : name}
            </Typography>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                {plural(sceneCount, {
                    one: `Only chapters with ${name} are shown. ${name} is in # scene.`,
                    other: `Only chapters with ${name} are shown. ${name} is in # scenes.`,
                })}
            </Typography>
            {character.description &&
                (isDescriptionExpanded ? (
                    <Typography variant="body2" sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>
                        {character.description}
                    </Typography>
                ) : (
                    <TypographyMaxLines lines={3} variant="body2" sx={{ whiteSpace: 'pre-line' }}>
                        {character.description}
                    </TypographyMaxLines>
                ))}
            <Stack sx={{ flexDirection: 'row', flexWrap: 'wrap', gap: 1 }}>
                {character.description && (
                    <Button
                        size="small"
                        onClick={() => setIsDescriptionExpanded(!isDescriptionExpanded)}
                        aria-expanded={isDescriptionExpanded}
                    >
                        {isDescriptionExpanded ? t`Show less` : t`Show more`}
                    </Button>
                )}
                <Button size="small" onClick={onShowAll}>
                    {t`Show all chapters`}
                </Button>
            </Stack>
        </Stack>
    );
};

const Characters = ({
    mangaId,
    details,
    chapterSource,
}: {
    mangaId: number;
    details: PornhwaDbSeriesDetails;
    chapterSource: PornhwaDbSceneChapterSource;
}) => {
    const { t } = useLingui();
    const filter = usePornhwaDbCharacterFilter(mangaId);
    const [isExpanded, setIsExpanded] = useState(false);

    const { characters, scenes } = details;
    const selectedIndex = characters.findIndex((character) => character.id === filter?.characterId);
    const selectedCharacter = selectedIndex === -1 ? undefined : characters[selectedIndex];
    const showAll = isExpanded || selectedIndex >= COLLAPSED_CHARACTER_COUNT;
    const shownCharacters = showAll ? characters : characters.slice(0, COLLAPSED_CHARACTER_COUNT);
    const sceneCounts = useMemo(
        () => new Map(characters.map((character) => [character.id, countCharacterScenes(scenes, character.id)])),
        [characters, scenes],
    );

    const toggle = (character: PornhwaDbCharacter) => {
        if (filter?.characterId === character.id) {
            PornhwaDbCharacterFilter.clear(mangaId);
            return;
        }

        PornhwaDbCharacterFilter.set(mangaId, {
            characterId: character.id,
            name: character.name,
            ranges: getCharacterChapterRanges(scenes, character.id),
        });
    };

    const characterCount = characters.length;

    return (
        <Stack sx={{ gap: 1 }}>
            <Typography variant="subtitle1" component="h4" sx={{ fontWeight: 'bold' }}>
                {t`Characters (${characterCount})`}
            </Typography>
            {!characterCount && (
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    {t`No characters listed for this series.`}
                </Typography>
            )}
            {!!characterCount && (
                <Typography variant="caption" sx={{ color: 'text.secondary', mt: -0.5 }}>
                    {t`Pick a character to show only their chapters. Pick them again to show all.`}
                </Typography>
            )}
            {!!characterCount && (
                <Box
                    component="ul"
                    sx={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fill, minmax(88px, 1fr))',
                        gap: 1,
                        p: 0,
                        m: 0,
                        listStyle: 'none',
                    }}
                >
                    {shownCharacters.map((character) => (
                        <Box component="li" key={character.id} sx={{ minWidth: 0, display: 'flex' }}>
                            <PornhwaDbCharacterButton
                                character={character}
                                sceneCount={sceneCounts.get(character.id) ?? 0}
                                selected={character.id === selectedCharacter?.id}
                                onToggle={() => toggle(character)}
                            />
                        </Box>
                    ))}
                </Box>
            )}
            {characterCount > COLLAPSED_CHARACTER_COUNT && selectedIndex < COLLAPSED_CHARACTER_COUNT && (
                <Button
                    size="small"
                    onClick={() => setIsExpanded(!isExpanded)}
                    aria-expanded={isExpanded}
                    sx={{ alignSelf: 'flex-start' }}
                >
                    {isExpanded ? t`Show fewer characters` : t`Show all ${characterCount} characters`}
                </Button>
            )}
            {selectedCharacter && (
                <SelectedCharacterInfo
                    key={selectedCharacter.id}
                    character={selectedCharacter}
                    sceneCount={sceneCounts.get(selectedCharacter.id) ?? 0}
                    onShowAll={() => PornhwaDbCharacterFilter.clear(mangaId)}
                />
            )}
            <PornhwaDbScenes
                scenes={scenes}
                characters={characters}
                selectedCharacter={selectedCharacter}
                chapterSource={chapterSource}
            />
        </Stack>
    );
};

const LoadingSkeleton = () => {
    const { t } = useLingui();

    return (
        <Stack role="progressbar" aria-label={t`Loading PornhwaDB details`} sx={{ gap: 1 }}>
            <Skeleton variant="text" width="40%" />
            <Stack sx={{ flexDirection: 'row', gap: 1 }}>
                {[0, 1, 2, 3].map((key) => (
                    <Skeleton key={key} variant="rounded" width={72} height={96} />
                ))}
            </Stack>
            <Skeleton variant="text" width="30%" />
            <Skeleton variant="rounded" height={48} />
        </Stack>
    );
};

const SectionMenu = ({
    status,
    hasMatch,
    disabled,
    onRefresh,
    onFindSeries,
    onRemoveMatch,
}: {
    status: PornhwaDbSeriesStatus | undefined;
    hasMatch: boolean;
    disabled: boolean;
    onRefresh: () => void;
    onFindSeries: () => void;
    onRemoveMatch: () => void;
}) => {
    const { t } = useLingui();
    const hasUsableKey = status !== undefined && status !== 'NO_API_KEY' && status !== 'KEY_REJECTED';

    return (
        <PopupState variant="popover" popupId="pornhwadb-section-menu">
            {(popupState) => (
                <>
                    <CustomTooltip title={t`PornhwaDB options`}>
                        <IconButton
                            {...bindTrigger(popupState)}
                            aria-label={t`PornhwaDB options`}
                            disabled={disabled}
                            color="inherit"
                        >
                            <MoreVertIcon />
                        </IconButton>
                    </CustomTooltip>
                    <Menu {...bindMenu(popupState)}>
                        <MenuItem
                            disabled={!hasUsableKey}
                            onClick={() => {
                                popupState.close();
                                onRefresh();
                            }}
                        >
                            <ListItemIcon>
                                <RefreshIcon fontSize="small" />
                            </ListItemIcon>
                            <ListItemText primary={t`Refresh`} />
                        </MenuItem>
                        <MenuItem
                            disabled={!hasUsableKey}
                            onClick={() => {
                                popupState.close();
                                onFindSeries();
                            }}
                        >
                            <ListItemIcon>
                                <SearchIcon fontSize="small" />
                            </ListItemIcon>
                            <ListItemText primary={t`Find series`} />
                        </MenuItem>
                        <MenuItem
                            disabled={!hasMatch}
                            onClick={() => {
                                popupState.close();
                                onRemoveMatch();
                            }}
                        >
                            <ListItemIcon>
                                <LinkOffIcon fontSize="small" />
                            </ListItemIcon>
                            <ListItemText primary={t`Remove match`} />
                        </MenuItem>
                    </Menu>
                </>
            )}
        </PopupState>
    );
};

/** The PornhwaDB characters and scenes of a series, shown on the series page below the description. */
export const PornhwaDbSection = ({ manga }: { manga: MangaIdInfo & MangaTitleInfo & MangaMetaInfo }) => {
    const { t } = useLingui();
    const headingId = useId();
    const mangaId = manga.id;

    // the same query as the chapter list, so the scenes can open their chapters in the reader
    const { data: chaptersData } = requestManager.useGetMangaChapters<
        GetChaptersMangaQuery,
        GetChaptersMangaQueryVariables
    >(GET_CHAPTERS_MANGA, mangaId);
    const { excludedScanlators } = useChapterListOptions(manga as MangaIdInfo & GqlMetaHolder);
    const chapterSource = useMemo<PornhwaDbSceneChapterSource>(
        () => ({ mangaId, chapters: chaptersData?.chapters.nodes, excludedScanlators }),
        [mangaId, chaptersData, excludedScanlators],
    );

    const { data, loading, error, refetch } = usePornhwaDbSeries(mangaId);
    const payload = data?.pornhwaDbSeries;
    const status = payload?.status;
    const details = payload?.details ?? null;

    const [isBusy, setIsBusy] = useState(false);
    const [isFindSeriesOpen, setIsFindSeriesOpen] = useState(false);

    // the filter only makes sense on this series page
    useEffect(() => () => PornhwaDbCharacterFilter.clear(mangaId), [mangaId]);

    // keep the filter in step with the details: clear it when the match changes, update it after a refresh
    useEffect(() => {
        const filter = PornhwaDbCharacterFilter.get(mangaId);
        if (!filter) {
            return;
        }

        const character = details?.characters.find(({ id }) => id === filter.characterId);
        if (!details || !character) {
            PornhwaDbCharacterFilter.clear(mangaId);
            return;
        }

        const ranges = getCharacterChapterRanges(details.scenes, character.id);
        if (JSON.stringify(ranges) !== JSON.stringify(filter.ranges) || character.name !== filter.name) {
            PornhwaDbCharacterFilter.set(mangaId, { characterId: character.id, name: character.name, ranges });
        }
    }, [mangaId, details]);

    const retry = () => {
        refetch().catch(defaultPromiseErrorHandler('PornhwaDbSection::refetch'));
    };

    const runAction = async (action: () => Promise<unknown>, errorTitle: string) => {
        setIsBusy(true);
        try {
            await action();
        } catch (e) {
            Notifications.error(errorTitle, shortenErrorMessage(getErrorMessage(e)));
        } finally {
            setIsBusy(false);
        }
    };

    const refresh = () =>
        runAction(() => PornhwaDbRequests.refreshSeries(mangaId), t`Could not refresh the PornhwaDB details`);

    const removeMatch = () =>
        runAction(
            async () => {
                await PornhwaDbRequests.removeMatch(mangaId);
                Notifications.info(t`The PornhwaDB match was removed`);
            },
            t`Could not remove the match`,
        );

    const isWorking = isBusy || (loading && !!payload);
    const fetchedAt = details ? dateTimeFormatter.format(Number(details.fetchedAt)) : '';

    let content: ReactNode = null;
    if (!payload && !error) {
        content = <LoadingSkeleton />;
    } else if (!payload) {
        const errorMessage = shortenErrorMessage(getErrorMessage(error));
        content = (
            <StatusMessage text={t`Could not load the PornhwaDB details: ${errorMessage}`}>
                <Button size="small" variant="outlined" onClick={retry}>
                    {t`Retry`}
                </Button>
            </StatusMessage>
        );
    } else {
        switch (payload.status) {
            case 'NO_API_KEY':
                content = (
                    <StatusMessage
                        text={t`Add your PornhwaDB API key to see the characters and scenes of this series.`}
                    >
                        <SettingsButton label={t`Add API key`} />
                    </StatusMessage>
                );
                break;
            case 'KEY_REJECTED':
                content = (
                    <StatusMessage text={t`PornhwaDB rejected your API key. Check it in the settings.`}>
                        <SettingsButton label={t`Open PornhwaDB settings`} />
                    </StatusMessage>
                );
                break;
            case 'NO_MATCH':
                content = (
                    <StatusMessage text={t`This series wasn't matched with a series on PornhwaDB.`}>
                        <Button size="small" variant="outlined" onClick={() => setIsFindSeriesOpen(true)}>
                            {t`Find series`}
                        </Button>
                    </StatusMessage>
                );
                break;
            case 'OFFLINE':
            case 'RATE_LIMITED':
                content = (
                    <StatusMessage
                        text={
                            payload.status === 'OFFLINE'
                                ? t`PornhwaDB can't be reached.`
                                : t`PornhwaDB can't take more requests right now. Try again in a few minutes.`
                        }
                    >
                        <Button size="small" variant="outlined" onClick={retry} disabled={isWorking}>
                            {t`Retry`}
                        </Button>
                    </StatusMessage>
                );
                break;
            case 'MATCHED':
            default:
                // the details below are all there is to show
                break;
        }
    }

    return (
        <Stack component="section" aria-labelledby={headingId} sx={{ gap: 1.5 }}>
            <Divider />
            <Stack sx={{ flexDirection: 'row', alignItems: 'center', gap: 1 }}>
                <Stack sx={{ flexGrow: 1, minWidth: 0 }}>
                    <Typography id={headingId} variant="h6" component="h3">
                        PornhwaDB
                    </Typography>
                    {details && (
                        <Link
                            href={details.url}
                            target="_blank"
                            rel="noreferrer"
                            variant="body2"
                            sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, overflowWrap: 'anywhere' }}
                        >
                            {details.title}
                            <OpenInNewIcon sx={{ fontSize: 'inherit' }} titleAccess={t`opens in a new tab`} />
                        </Link>
                    )}
                </Stack>
                {isWorking && <CircularProgress size={20} aria-label={t`Loading`} />}
                <SectionMenu
                    status={status}
                    hasMatch={!!details || status === 'MATCHED'}
                    disabled={!payload || isBusy}
                    onRefresh={refresh}
                    onFindSeries={() => setIsFindSeriesOpen(true)}
                    onRemoveMatch={removeMatch}
                />
            </Stack>
            {content}
            {payload?.isCached && details && (
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                    {t`Showing a copy from ${fetchedAt}.`}
                </Typography>
            )}
            {details && <Characters mangaId={mangaId} details={details} chapterSource={chapterSource} />}
            <PornhwaDbFindSeriesDialog
                open={isFindSeriesOpen}
                mangaId={mangaId}
                mangaTitle={manga.title}
                onClose={() => setIsFindSeriesOpen(false)}
            />
        </Stack>
    );
};
