/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// The page follows Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.feature.collections.CollectionScreen).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import CloseIcon from '@mui/icons-material/Close';
import type { DragEndEvent } from '@dnd-kit/core';
import { closestCenter, DndContext } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { useMemo, useState } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';
import { useLingui } from '@lingui/react/macro';
import { AppRoutes } from '@/base/AppRoute.constants.ts';
import { CustomTooltip } from '@/base/components/CustomTooltip.tsx';
import { LoadingPlaceholder } from '@/base/components/feedback/LoadingPlaceholder.tsx';
import { EmptyViewAbsoluteCentered } from '@/base/components/feedback/EmptyViewAbsoluteCentered.tsx';
import { Notifications } from '@/base/notification/Notifications.ts';
import { defaultPromiseErrorHandler } from '@/lib/DefaultPromiseErrorHandler.ts';
import { DndKitUtil } from '@/lib/dnd-kit/DndKitUtil.ts';
import { getErrorMessage } from '@/lib/HelperFunctions.ts';
import { requestManager } from '@/lib/requests/RequestManager.ts';
import { useAppTitle } from '@/features/navigation-bar/hooks/useAppTitle.ts';
import { Chapters } from '@/features/chapter/services/Chapters.ts';
import { formatChapter, formatSceneChapters, isSingleChapterScene } from '@/features/pornhwadb/PornhwaDb.logic.ts';
import type { BookmarkGroup, BookmarkItem } from '@/features/duskreader/saved/Bookmarks.logic.ts';
import { CHAPTER_SCENE_ID, getBookmarkGroup } from '@/features/duskreader/saved/Bookmarks.logic.ts';
import { useSavedEntries } from '@/features/duskreader/saved/Saved.requests.ts';
import type { DuskreaderSavedChapter, DuskreaderSavedEntry } from '@/features/duskreader/saved/Saved.types.ts';
import { MemoryDialog } from '@/features/duskreader/saved/memory/MemoryDialog.tsx';
import {
    getCollectionEntries,
    getTargetKey,
    mergeShownOrder,
    moveTo,
} from '@/features/duskreader/collections/Collections.logic.ts';
import type { CollectionEntry } from '@/features/duskreader/collections/Collections.logic.ts';
import { CollectionRequests, useCollections } from '@/features/duskreader/collections/Collections.requests.ts';
import {
    MoveButtons,
    SortableRow,
    VISUALLY_HIDDEN,
} from '@/features/duskreader/collections/components/SortableRow.tsx';

type Entry = CollectionEntry<BookmarkGroup<DuskreaderSavedChapter>, BookmarkItem<DuskreaderSavedChapter>> & {
    entry: DuskreaderSavedEntry;
};

type OpenedMemory = {
    mangaId: number;
    title: string;
    description?: string | null;
    chapterNumbers: number[];
};

/** "Chapter 3", "Scene in chapter 7.5" or "Scene in chapters 3–5", as the Bookmarks page names them. */
const useItemTitle = () => {
    const { t } = useLingui();
    return ({ target, scene }: BookmarkItem<DuskreaderSavedChapter>) => {
        const number = formatChapter(target.chapterNumber);
        if (scene) {
            const range = formatSceneChapters(scene);
            return isSingleChapterScene(scene) ? t`Scene in chapter ${range}` : t`Scene in chapters ${range}`;
        }
        return target.sceneId === CHAPTER_SCENE_ID ? t`Chapter ${number}` : t`Scene in chapter ${number}`;
    };
};

const ItemRow = ({
    entry: { group, item, entry },
    index,
    count,
    onMove,
    onRemove,
    onOpenMemory,
}: {
    entry: Entry;
    index: number;
    count: number;
    onMove: (from: number, to: number) => void;
    onRemove: () => void;
    onOpenMemory: () => void;
}) => {
    const { t } = useLingui();
    const getTitle = useItemTitle();
    const title = getTitle(item);
    const [chapter] = item.chapters;
    const isChapter = item.target.sceneId === CHAPTER_SCENE_ID;
    const number = formatChapter(item.target.chapterNumber);
    const name = `${group.title}: ${title}`;

    return (
        <SortableRow id={getTargetKey(item.target)} label={name}>
            <Box
                component={RouterLink}
                to={AppRoutes.manga.path(group.mangaId)}
                aria-label={t`Open ${group.title}`}
                sx={{
                    flexShrink: 0,
                    width: { xs: 40, sm: 48 },
                    height: { xs: 56, sm: 68 },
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
                        sx={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                    />
                )}
            </Box>
            <Stack sx={{ flexGrow: 1, minWidth: 0 }}>
                <Typography
                    variant="body2"
                    sx={{ color: 'text.secondary', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                >
                    {group.title}
                </Typography>
                {chapter ? (
                    <Link
                        component={RouterLink}
                        to={AppRoutes.reader.path(group.mangaId, chapter.sourceOrder)}
                        state={Chapters.getReaderOpenChapterLocationState(chapter, true)}
                        variant="subtitle1"
                        aria-label={t`Read chapter ${number} (${title})`}
                        sx={{ fontWeight: 'bold', overflowWrap: 'anywhere', alignSelf: 'flex-start' }}
                    >
                        {title}
                    </Link>
                ) : (
                    // the source doesn't have the chapter, so its images and notes open instead, like in the Android app
                    <Link
                        component="button"
                        type="button"
                        variant="subtitle1"
                        onClick={onOpenMemory}
                        aria-label={t`Images and notes of ${title}`}
                        sx={{
                            fontWeight: 'bold',
                            overflowWrap: 'anywhere',
                            textAlign: 'start',
                            alignSelf: 'flex-start',
                        }}
                    >
                        {title}
                    </Link>
                )}
                {chapter && isChapter && chapter.name !== title && (
                    <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
                        {chapter.name}
                    </Typography>
                )}
                {!chapter && (
                    <Typography variant="caption" sx={{ color: 'warning.main' }}>
                        {t`This source doesn't have chapter ${number}.`}
                    </Typography>
                )}
                {!!item.scene && !!item.characters.length && (
                    <Typography
                        variant="body2"
                        sx={{
                            color: 'text.secondary',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                        }}
                    >
                        {item.characters.map((character) => character.name).join(', ')}
                    </Typography>
                )}
            </Stack>
            <Stack sx={{ flexDirection: { xs: 'column', sm: 'row' }, alignItems: 'center', flexShrink: 0 }}>
                <MoveButtons index={index} count={count} name={name} onMove={onMove} />
                <CustomTooltip title={t`Remove from collection`}>
                    <IconButton aria-label={t`Remove ${name} from the collection`} onClick={onRemove} size="small">
                        <CloseIcon fontSize="small" />
                    </IconButton>
                </CustomTooltip>
            </Stack>
        </SortableRow>
    );
};

/** The chapters and scenes of one collection, from any series, in the user's order. */
export const Collection = () => {
    const { t } = useLingui();
    const id = Number(useParams<{ id: string }>().id);
    const { data, loading, error, refetch } = useCollections();
    const { data: entriesData, loading: entriesLoading } = useSavedEntries();
    const dndSensors = DndKitUtil.useSensorsForDevice();
    const getTitle = useItemTitle();
    const [announcement, setAnnouncement] = useState('');
    const [opened, setOpened] = useState<OpenedMemory | null>(null);

    const collection = data?.duskreaderCollections.find((c) => c.id === id);
    useAppTitle(collection?.name ?? t`Collection`);

    const savedEntries = entriesData?.duskreaderSavedEntries;
    const shown = useMemo(() => {
        const byManga = new Map((savedEntries ?? []).map((entry) => [entry.mangaId, entry]));
        const groups = (savedEntries ?? []).map((entry) => getBookmarkGroup(entry));
        return getCollectionEntries(collection?.items ?? [], groups).flatMap((shownEntry): Entry[] => {
            const entry = byManga.get(shownEntry.group.mangaId);
            return entry ? [{ ...shownEntry, entry }] : [];
        });
    }, [collection, savedEntries]);

    if ((!data && loading) || (!savedEntries && entriesLoading)) {
        return <LoadingPlaceholder />;
    }

    if (!data && error) {
        return (
            <EmptyViewAbsoluteCentered
                message={t`Unable to load data`}
                messageExtra={getErrorMessage(error)}
                retry={() => refetch().catch(defaultPromiseErrorHandler('Collection::refetch'))}
            />
        );
    }

    if (!collection) {
        return (
            <Stack sx={{ p: 2, gap: 1, alignItems: 'center', textAlign: 'center' }}>
                <Typography role="status">{t`This collection doesn't exist.`}</Typography>
                <Link component={RouterLink} to={AppRoutes.duskreaderCollections.path}>
                    {t`All collections`}
                </Link>
            </Stack>
        );
    }

    const move = (from: number, to: number) => {
        const reordered = moveTo(shown, from, to);
        if (reordered[to] !== shown[from]) {
            return;
        }
        setAnnouncement(t`${getTitle(shown[from].item)} moved to place ${to + 1} of ${shown.length}`);
        const targets = mergeShownOrder(
            collection.items,
            reordered.map(({ item }) => item.target),
        );
        CollectionRequests.reorderItems(collection.id, targets).catch((e) =>
            Notifications.error(t`Could not reorder the collection`, getErrorMessage(e)),
        );
    };

    const remove = (shownEntry: Entry) => {
        const title = getTitle(shownEntry.item);
        CollectionRequests.remove(collection.id, [shownEntry.item.target])
            .then(() => setAnnouncement(t`${title} was removed from the collection`))
            .catch((e) => Notifications.error(t`Could not change the collection`, getErrorMessage(e)));
    };

    const onDragEnd = ({ active, over }: DragEndEvent) => {
        if (!over || active.id === over.id) {
            return;
        }
        const keys = shown.map(({ item }) => getTargetKey(item.target));
        move(keys.indexOf(String(active.id)), keys.indexOf(String(over.id)));
    };

    return (
        <Stack sx={{ p: 1, gap: 1.5, maxWidth: 1000, width: '100%', mx: 'auto' }}>
            {!shown.length && (
                <Typography role="status" sx={{ color: 'text.secondary', textAlign: 'center', py: 6 }}>
                    {t`This collection is empty. Open the bookmark menu of a chapter or scene (the arrow next to its bookmark button) to add it.`}
                </Typography>
            )}
            {!!shown.length && (
                <DndContext sensors={dndSensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
                    <SortableContext
                        items={shown.map(({ item }) => getTargetKey(item.target))}
                        strategy={verticalListSortingStrategy}
                    >
                        <Stack
                            component="ul"
                            aria-label={collection.name}
                            sx={{ gap: 1, p: 0, m: 0, listStyle: 'none' }}
                        >
                            {shown.map((shownEntry, index) => (
                                <ItemRow
                                    key={getTargetKey(shownEntry.item.target)}
                                    entry={shownEntry}
                                    index={index}
                                    count={shown.length}
                                    onMove={move}
                                    onRemove={() => remove(shownEntry)}
                                    onOpenMemory={() =>
                                        setOpened({
                                            mangaId: shownEntry.group.mangaId,
                                            title: getTitle(shownEntry.item),
                                            description: shownEntry.item.scene?.description,
                                            chapterNumbers: shownEntry.item.chapterNumbers,
                                        })
                                    }
                                />
                            ))}
                        </Stack>
                    </SortableContext>
                </DndContext>
            )}
            <Box role="status" aria-live="polite" sx={VISUALLY_HIDDEN}>
                {announcement}
            </Box>
            {opened && (
                // without saved data of its own, the dialog reads the series' and follows its changes
                <MemoryDialog
                    open
                    onClose={() => setOpened(null)}
                    mangaId={opened.mangaId}
                    title={opened.title}
                    description={opened.description}
                    chapterNumbers={opened.chapterNumbers}
                />
            )}
        </Stack>
    );
};
