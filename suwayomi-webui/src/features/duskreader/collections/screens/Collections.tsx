/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// The page follows Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.feature.collections.CollectionsScreen).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import type { DragEndEvent } from '@dnd-kit/core';
import { closestCenter, DndContext } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { useId, useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { AppRoutes } from '@/base/AppRoute.constants.ts';
import { CustomTooltip } from '@/base/components/CustomTooltip.tsx';
import { LoadingPlaceholder } from '@/base/components/feedback/LoadingPlaceholder.tsx';
import { EmptyViewAbsoluteCentered } from '@/base/components/feedback/EmptyViewAbsoluteCentered.tsx';
import { Notifications } from '@/base/notification/Notifications.ts';
import { defaultPromiseErrorHandler } from '@/lib/DefaultPromiseErrorHandler.ts';
import { DndKitUtil } from '@/lib/dnd-kit/DndKitUtil.ts';
import { getErrorMessage } from '@/lib/HelperFunctions.ts';
import { useAppTitle } from '@/features/navigation-bar/hooks/useAppTitle.ts';
import { getBookmarkGroup } from '@/features/duskreader/saved/Bookmarks.logic.ts';
import { useSavedEntries } from '@/features/duskreader/saved/Saved.requests.ts';
import { getCollectionEntries, moveTo } from '@/features/duskreader/collections/Collections.logic.ts';
import { CollectionRequests, useCollections } from '@/features/duskreader/collections/Collections.requests.ts';
import type { DuskreaderCollection } from '@/features/duskreader/collections/Collections.types.ts';
import { CollectionNameDialog } from '@/features/duskreader/collections/components/CollectionNameDialog.tsx';
import {
    MoveButtons,
    SortableRow,
    VISUALLY_HIDDEN,
} from '@/features/duskreader/collections/components/SortableRow.tsx';

type NameDialogState = { kind: 'create' } | { kind: 'rename'; collection: DuskreaderCollection };

const DeleteCollectionDialog = ({
    collection,
    onClose,
}: {
    collection: DuskreaderCollection | null;
    onClose: () => void;
}) => {
    const { t } = useLingui();
    const titleId = useId();
    const name = collection?.name ?? '';

    const remove = async () => {
        if (!collection) {
            return;
        }
        try {
            await CollectionRequests.delete(collection.id);
        } catch (e) {
            Notifications.error(t`Could not delete the collection`, getErrorMessage(e));
        }
        onClose();
    };

    return (
        <Dialog open={!!collection} onClose={onClose} aria-labelledby={titleId}>
            <DialogTitle id={titleId}>{t`Delete collection`}</DialogTitle>
            <DialogContent>
                <DialogContentText>{t`Delete "${name}"? Everything in it stays bookmarked.`}</DialogContentText>
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}>{t`Cancel`}</Button>
                <Button color="error" onClick={remove}>
                    {t`Delete`}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

/** The user's collections, to open, create, rename, delete and put in order. */
export const Collections = () => {
    const { t } = useLingui();
    useAppTitle(t`Collections`);

    const { data, loading, error, refetch } = useCollections();
    const { data: entriesData } = useSavedEntries();
    const dndSensors = DndKitUtil.useSensorsForDevice();
    const [nameDialog, setNameDialog] = useState<NameDialogState | null>(null);
    const [toDelete, setToDelete] = useState<DuskreaderCollection | null>(null);
    const [announcement, setAnnouncement] = useState('');

    const collections = data?.duskreaderCollections;
    const entries = entriesData?.duskreaderSavedEntries;
    const groups = useMemo(() => (entries ?? []).map((entry) => getBookmarkGroup(entry)), [entries]);

    if (!collections && loading) {
        return <LoadingPlaceholder />;
    }

    if (!collections && error) {
        return (
            <EmptyViewAbsoluteCentered
                message={t`Unable to load data`}
                messageExtra={getErrorMessage(error)}
                retry={() => refetch().catch(defaultPromiseErrorHandler('Collections::refetch'))}
            />
        );
    }

    const list = collections ?? [];

    const move = (from: number, to: number) => {
        const reordered = moveTo(list, from, to);
        if (reordered[to] !== list[from]) {
            return;
        }
        setAnnouncement(t`${list[from].name} moved to place ${to + 1} of ${list.length}`);
        CollectionRequests.reorder(reordered.map(({ id }) => id)).catch((e) =>
            Notifications.error(t`Could not reorder the collections`, getErrorMessage(e)),
        );
    };

    const onDragEnd = ({ active, over }: DragEndEvent) => {
        if (!over || active.id === over.id) {
            return;
        }
        move(
            list.findIndex(({ id }) => id === active.id),
            list.findIndex(({ id }) => id === over.id),
        );
    };

    return (
        <Stack sx={{ p: 1, gap: 1.5, maxWidth: 1000, width: '100%', mx: 'auto' }}>
            <Stack sx={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
                <Button variant="contained" startIcon={<AddIcon />} onClick={() => setNameDialog({ kind: 'create' })}>
                    {t`New collection`}
                </Button>
            </Stack>
            {!list.length && (
                <Typography role="status" sx={{ color: 'text.secondary', textAlign: 'center', py: 6 }}>
                    {t`Group bookmarked chapters and scenes from any series into lists. Press "New collection" to create your first one.`}
                </Typography>
            )}
            {!!list.length && (
                <DndContext sensors={dndSensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
                    <SortableContext items={list.map(({ id }) => id)} strategy={verticalListSortingStrategy}>
                        <Stack
                            component="ul"
                            aria-label={t`Collections`}
                            sx={{ gap: 1, p: 0, m: 0, listStyle: 'none' }}
                        >
                            {list.map((collection, index) => {
                                // only what is bookmarked now counts, like what the collection shows
                                const count = entries ? getCollectionEntries(collection.items, groups).length : null;
                                return (
                                    <SortableRow key={collection.id} id={collection.id} label={collection.name}>
                                        <Stack sx={{ flexGrow: 1, minWidth: 0 }}>
                                            <Link
                                                component={RouterLink}
                                                to={AppRoutes.duskreaderCollection.path(collection.id)}
                                                variant="subtitle1"
                                                sx={{ fontWeight: 'bold', overflowWrap: 'anywhere' }}
                                            >
                                                {collection.name}
                                            </Link>
                                            {count !== null && (
                                                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                                                    {plural(count, { one: '# item', other: '# items' })}
                                                </Typography>
                                            )}
                                        </Stack>
                                        <Stack
                                            sx={{
                                                flexDirection: { xs: 'column', sm: 'row' },
                                                alignItems: 'center',
                                                flexShrink: 0,
                                            }}
                                        >
                                            <MoveButtons
                                                index={index}
                                                count={list.length}
                                                name={collection.name}
                                                onMove={move}
                                            />
                                            <Stack sx={{ flexDirection: 'row' }}>
                                                <CustomTooltip title={t`Rename`}>
                                                    <IconButton
                                                        aria-label={t`Rename ${collection.name}`}
                                                        onClick={() => setNameDialog({ kind: 'rename', collection })}
                                                        size="small"
                                                    >
                                                        <EditIcon fontSize="small" />
                                                    </IconButton>
                                                </CustomTooltip>
                                                <CustomTooltip title={t`Delete`}>
                                                    <IconButton
                                                        aria-label={t`Delete ${collection.name}`}
                                                        onClick={() => setToDelete(collection)}
                                                        size="small"
                                                    >
                                                        <DeleteIcon fontSize="small" />
                                                    </IconButton>
                                                </CustomTooltip>
                                            </Stack>
                                        </Stack>
                                    </SortableRow>
                                );
                            })}
                        </Stack>
                    </SortableContext>
                </DndContext>
            )}
            <Box role="status" aria-live="polite" sx={VISUALLY_HIDDEN}>
                {announcement}
            </Box>
            {nameDialog?.kind === 'create' && (
                <CollectionNameDialog
                    collections={list}
                    title={t`New collection`}
                    onSave={(name) => CollectionRequests.create(name)}
                    onClose={() => setNameDialog(null)}
                />
            )}
            {nameDialog?.kind === 'rename' && (
                <CollectionNameDialog
                    collections={list}
                    collection={nameDialog.collection}
                    title={t`Rename collection`}
                    onSave={(name) => CollectionRequests.rename(nameDialog.collection.id, name)}
                    onClose={() => setNameDialog(null)}
                />
            )}
            <DeleteCollectionDialog collection={toDelete} onClose={() => setToDelete(null)} />
        </Stack>
    );
};
