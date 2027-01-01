/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// The page follows the Bookmarks tab of Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.feature.saved.BookmarksTab).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Divider from '@mui/material/Divider';
import InputAdornment from '@mui/material/InputAdornment';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import SearchIcon from '@mui/icons-material/Search';
import TuneIcon from '@mui/icons-material/Tune';
import MenuBookIcon from '@mui/icons-material/MenuBook';
import CollectionsBookmarkIcon from '@mui/icons-material/CollectionsBookmark';
import { useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { AppRoutes } from '@/base/AppRoute.constants.ts';
import { LoadingPlaceholder } from '@/base/components/feedback/LoadingPlaceholder.tsx';
import { EmptyViewAbsoluteCentered } from '@/base/components/feedback/EmptyViewAbsoluteCentered.tsx';
import { useLocalStorage } from '@/base/hooks/useStorage.tsx';
import { defaultPromiseErrorHandler } from '@/lib/DefaultPromiseErrorHandler.ts';
import { getErrorMessage } from '@/lib/HelperFunctions.ts';
import { requestManager } from '@/lib/requests/RequestManager.ts';
import { useAppTitle } from '@/features/navigation-bar/hooks/useAppTitle.ts';
import { Chapters } from '@/features/chapter/services/Chapters.ts';
import { formatChapter, formatSceneChapters, isSingleChapterScene } from '@/features/pornhwadb/PornhwaDb.logic.ts';
import type {
    BookmarkFilter,
    BookmarkGroup,
    BookmarkItem,
    BookmarkSort,
} from '@/features/duskreader/saved/Bookmarks.logic.ts';
import {
    CHAPTER_SCENE_ID,
    getBookmarkGroup,
    getTypeName,
    searchBookmarkGroups,
    sortBookmarkGroups,
} from '@/features/duskreader/saved/Bookmarks.logic.ts';
import { useBookmarkTypes, useSavedEntries } from '@/features/duskreader/saved/Saved.requests.ts';
import type {
    DuskreaderBookmarkType,
    DuskreaderSavedChapter,
    DuskreaderSavedData,
} from '@/features/duskreader/saved/Saved.types.ts';
import { MemoryButtons } from '@/features/duskreader/saved/memory/MemoryButtons.tsx';
import { BookmarkControl } from '@/features/duskreader/saved/components/BookmarkControl.tsx';
import { BookmarkTypesDialog } from '@/features/duskreader/saved/components/BookmarkTypesDialog.tsx';

const NO_MEMORY = { notes: [], images: [] };

const filterKey = (filter: BookmarkFilter) => (filter.kind === 'type' ? `type-${filter.typeId}` : filter.kind);

type EntryMemory = Pick<DuskreaderSavedData, 'notes' | 'images'>;

const ItemRow = ({
    item,
    types,
    memory,
}: {
    item: BookmarkItem<DuskreaderSavedChapter>;
    types: DuskreaderBookmarkType[];
    memory: EntryMemory;
}) => {
    const { t } = useLingui();
    const { target, scene, chapters } = item;
    const number = formatChapter(target.chapterNumber);
    const isChapter = target.sceneId === CHAPTER_SCENE_ID;
    let title = t`Chapter ${number}`;
    if (scene) {
        const range = formatSceneChapters(scene);
        title = isSingleChapterScene(scene) ? t`Scene in chapter ${range}` : t`Scene in chapters ${range}`;
    } else if (!isChapter) {
        title = t`Scene in chapter ${number}`;
    }
    const [chapter] = chapters;
    const typeNames = types
        .filter((type) => item.typeIds.includes(type.id))
        .map((type) => getTypeName(type, t`Favorite`));

    return (
        <Stack
            component="li"
            sx={{
                flexDirection: 'row',
                gap: 1,
                py: 1,
                alignItems: 'flex-start',
                borderTop: 1,
                borderColor: 'divider',
                '&:first-of-type': { borderTop: 0 },
            }}
        >
            <Stack sx={{ flexGrow: 1, minWidth: 0, gap: 0.5 }}>
                <Stack sx={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 1 }}>
                    <Typography
                        variant="subtitle2"
                        component="h4"
                        sx={{ color: item.isRead ? 'text.secondary' : 'text.primary' }}
                    >
                        {title}
                    </Typography>
                    {chapter && isChapter && chapter.name !== title && (
                        <Typography variant="body2" sx={{ color: 'text.secondary', overflowWrap: 'anywhere' }}>
                            {chapter.name}
                        </Typography>
                    )}
                </Stack>
                {scene?.description && (
                    <Typography variant="body2" sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>
                        {scene.description}
                    </Typography>
                )}
                {!!item.notes.length && (
                    <Typography
                        variant="body2"
                        sx={{
                            whiteSpace: 'pre-line',
                            overflowWrap: 'anywhere',
                            borderLeft: 3,
                            borderColor: 'divider',
                            pl: 1,
                            display: '-webkit-box',
                            WebkitLineClamp: 3,
                            WebkitBoxOrient: 'vertical',
                            overflow: 'hidden',
                        }}
                    >
                        {item.notes.join('\n\n')}
                    </Typography>
                )}
                {!!item.characters.length && (
                    <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                        {item.characters.map(({ name }) => name).join(', ')}
                    </Typography>
                )}
                <Stack sx={{ flexDirection: 'row', flexWrap: 'wrap', gap: 0.5, alignItems: 'center' }}>
                    {typeNames.map((name) => (
                        <Chip key={name} size="small" label={name} variant="outlined" />
                    ))}
                    {!item.typeIds.length && item.isBookmarked && (
                        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                            {t`Bookmarked in the chapter list, without a type`}
                        </Typography>
                    )}
                    {chapter ? (
                        <Button
                            size="small"
                            startIcon={<MenuBookIcon />}
                            component={RouterLink}
                            to={AppRoutes.reader.path(target.mangaId, chapter.sourceOrder)}
                            state={Chapters.getReaderOpenChapterLocationState(chapter, true)}
                            aria-label={t`Read chapter ${number} (${title})`}
                        >
                            {t`Read`}
                        </Button>
                    ) : (
                        <Typography variant="caption" sx={{ color: 'warning.main' }}>
                            {t`This source doesn't have chapter ${number}.`}
                        </Typography>
                    )}
                </Stack>
            </Stack>
            <Stack sx={{ flexDirection: 'row', alignItems: 'center', flexShrink: 0 }}>
                <MemoryButtons
                    mangaId={target.mangaId}
                    label={title}
                    title={title}
                    description={scene?.description}
                    chapterNumbers={item.chapterNumbers}
                    saved={memory}
                />
                <BookmarkControl
                    target={target}
                    typeIds={item.typeIds}
                    label={title}
                    chapterIds={chapters.map(({ id }) => id)}
                    isFlagged={isChapter && item.isBookmarked && !item.typeIds.length}
                />
            </Stack>
        </Stack>
    );
};

const GroupCard = ({
    group,
    thumbnailUrl,
    types,
    memory,
}: {
    group: BookmarkGroup<DuskreaderSavedChapter>;
    thumbnailUrl?: string | null;
    types: DuskreaderBookmarkType[];
    memory: EntryMemory;
}) => {
    const count = group.items.length;

    return (
        <Paper
            component="section"
            aria-label={group.title}
            variant="outlined"
            sx={{ p: 1.5, display: 'flex', gap: 1.5 }}
        >
            <Box
                component={RouterLink}
                to={AppRoutes.manga.path(group.mangaId)}
                tabIndex={-1}
                aria-hidden
                sx={{
                    flexShrink: 0,
                    width: { xs: 48, sm: 64 },
                    height: { xs: 68, sm: 90 },
                    borderRadius: 1,
                    overflow: 'hidden',
                    bgcolor: 'action.hover',
                }}
            >
                {thumbnailUrl && (
                    <Box
                        component="img"
                        loading="lazy"
                        alt=""
                        src={requestManager.getValidImgUrlFor(thumbnailUrl)}
                        sx={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                    />
                )}
            </Box>
            <Stack sx={{ flexGrow: 1, minWidth: 0 }}>
                <Stack sx={{ flexDirection: 'row', alignItems: 'baseline', gap: 1, flexWrap: 'wrap' }}>
                    <Link
                        component={RouterLink}
                        to={AppRoutes.manga.path(group.mangaId)}
                        variant="subtitle1"
                        sx={{ fontWeight: 'bold', overflowWrap: 'anywhere' }}
                    >
                        <Typography component="h3" variant="inherit">
                            {group.title}
                        </Typography>
                    </Link>
                    <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                        {plural(count, { one: '# item', other: '# items' })}
                    </Typography>
                </Stack>
                <Box component="ul" sx={{ p: 0, m: 0, listStyle: 'none' }}>
                    {group.items.map((item) => (
                        <ItemRow
                            key={`${item.target.chapterNumber}-${item.target.sceneId}`}
                            item={item}
                            types={types}
                            memory={memory}
                        />
                    ))}
                </Box>
            </Stack>
        </Paper>
    );
};

/** The bookmarked chapters and scenes of all series, with search, filters and sorting. */
export const Bookmarks = () => {
    const { t } = useLingui();
    useAppTitle(t`Bookmarks`);

    const { data, loading, error, refetch } = useSavedEntries();
    const { data: typesData } = useBookmarkTypes();
    const types = typesData?.duskreaderBookmarkTypes.types ?? [];
    const [query, setQuery] = useState('');
    const [filter, setFilter] = useState<BookmarkFilter>({ kind: 'all' });
    const [sort, setSort] = useLocalStorage<BookmarkSort>('Duskreader::bookmarks-sort', 'lastRead');
    const [isTypesDialogOpen, setIsTypesDialogOpen] = useState(false);

    const entries = data?.duskreaderSavedEntries;
    const groups = useMemo(() => (entries ?? []).map((entry) => getBookmarkGroup(entry)), [entries]);
    // chapters with only a note or image show when searched for, so they alone don't count
    const hasBookmarks = groups.some((group) => group.items.some((item) => item.isBookmarked));
    const results = useMemo(
        () => sortBookmarkGroups(searchBookmarkGroups(groups, query, filter), sort),
        [groups, query, filter, sort],
    );
    const thumbnails = useMemo(
        () => new Map((entries ?? []).map((entry) => [entry.mangaId, entry.thumbnailUrl])),
        [entries],
    );
    const memories = useMemo(
        () =>
            new Map<number, EntryMemory>(
                (entries ?? []).map((entry) => [entry.mangaId, { notes: entry.notes, images: entry.images }]),
            ),
        [entries],
    );

    if (!entries && loading) {
        return <LoadingPlaceholder />;
    }

    if (!entries && error) {
        return (
            <EmptyViewAbsoluteCentered
                message={t`Unable to load data`}
                messageExtra={getErrorMessage(error)}
                retry={() => refetch().catch(defaultPromiseErrorHandler('Bookmarks::refetch'))}
            />
        );
    }

    const filters: { filter: BookmarkFilter; label: string }[] = [
        { filter: { kind: 'all' }, label: t`All` },
        { filter: { kind: 'unread' }, label: t`Unread` },
        { filter: { kind: 'notes' }, label: t`With notes` },
        ...types.map((type) => ({
            filter: { kind: 'type', typeId: type.id } as BookmarkFilter,
            label: getTypeName(type, t`Favorite`),
        })),
    ];

    return (
        <Stack sx={{ p: 1, gap: 1.5, maxWidth: 1000, width: '100%', mx: 'auto' }}>
            <Stack sx={{ flexDirection: { xs: 'column', sm: 'row' }, gap: 1, alignItems: { sm: 'center' } }}>
                <TextField
                    type="search"
                    label={t`Search series, chapters, characters, tags`}
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    size="small"
                    sx={{ flexGrow: 1 }}
                    slotProps={{
                        input: {
                            startAdornment: (
                                <InputAdornment position="start">
                                    <SearchIcon />
                                </InputAdornment>
                            ),
                        },
                    }}
                />
                {/* wraps in a small window, where the buttons go under the sorting */}
                <Stack sx={{ flexDirection: 'row', flexWrap: 'wrap', gap: 1 }}>
                    <TextField
                        select
                        label={t`Sort by`}
                        value={sort}
                        onChange={(event) => setSort(event.target.value as BookmarkSort)}
                        size="small"
                        sx={{ minWidth: 160, flexGrow: 1 }}
                    >
                        <MenuItem value="lastRead">{t`Last read`}</MenuItem>
                        <MenuItem value="title">{t`Title`}</MenuItem>
                        <MenuItem value="count">{t`Most bookmarks`}</MenuItem>
                    </TextField>
                    <Button
                        variant="outlined"
                        startIcon={<TuneIcon />}
                        onClick={() => setIsTypesDialogOpen(true)}
                        sx={{ flexShrink: 0 }}
                    >
                        {t`Types`}
                    </Button>
                    <Button
                        variant="outlined"
                        startIcon={<CollectionsBookmarkIcon />}
                        component={RouterLink}
                        to={AppRoutes.duskreaderCollections.path}
                        sx={{ flexShrink: 0 }}
                    >
                        {t`Collections`}
                    </Button>
                </Stack>
            </Stack>
            <Stack
                component="ul"
                aria-label={t`Filters`}
                sx={{ flexDirection: 'row', flexWrap: 'wrap', gap: 0.75, p: 0, m: 0, listStyle: 'none' }}
            >
                {filters.map(({ filter: option, label }) => {
                    const selected = filterKey(option) === filterKey(filter);
                    return (
                        <Box component="li" key={filterKey(option)}>
                            <Chip
                                label={label}
                                clickable
                                color={selected ? 'primary' : 'default'}
                                variant={selected ? 'filled' : 'outlined'}
                                aria-pressed={selected}
                                onClick={() => setFilter(option)}
                            />
                        </Box>
                    );
                })}
            </Stack>
            <Divider />
            {!hasBookmarks && (
                <Typography role="status" sx={{ color: 'text.secondary', textAlign: 'center', py: 6 }}>
                    {t`Chapters and scenes you bookmark show up here.`}
                </Typography>
            )}
            {hasBookmarks && !results.length && (
                <Typography role="status" sx={{ color: 'text.secondary', textAlign: 'center', py: 6 }}>
                    {t`No bookmarks match.`}
                </Typography>
            )}
            {results.map((group) => (
                <GroupCard
                    key={group.mangaId}
                    group={group}
                    thumbnailUrl={thumbnails.get(group.mangaId)}
                    types={types}
                    memory={memories.get(group.mangaId) ?? NO_MEMORY}
                />
            ))}
            {isTypesDialogOpen && <BookmarkTypesDialog open onClose={() => setIsTypesDialogOpen(false)} />}
        </Stack>
    );
};
