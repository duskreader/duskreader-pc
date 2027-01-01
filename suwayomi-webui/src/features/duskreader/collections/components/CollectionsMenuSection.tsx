/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// The collections part of the bookmark menu, like the "Collections" section of the bookmark types dialog in Duskreader
// for Android, https://github.com/duskreader/duskreader (mihon.feature.saved.components.BookmarkTypesDialog and
// mihon.feature.saved.SavedViewModel.toggleCollection).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import Checkbox from '@mui/material/Checkbox';
import Divider from '@mui/material/Divider';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import MenuItem from '@mui/material/MenuItem';
import CreateNewFolderIcon from '@mui/icons-material/CreateNewFolder';
import CollectionsBookmarkIcon from '@mui/icons-material/CollectionsBookmark';
import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { useLingui } from '@lingui/react/macro';
import { AppRoutes } from '@/base/AppRoute.constants.ts';
import { ListSubheader } from '@/base/components/lists/ListSubheader.tsx';
import { Notifications } from '@/base/notification/Notifications.ts';
import { getErrorMessage } from '@/lib/HelperFunctions.ts';
import { isInCollection } from '@/features/duskreader/collections/Collections.logic.ts';
import { CollectionRequests, useCollections } from '@/features/duskreader/collections/Collections.requests.ts';
import type { DuskreaderCollection } from '@/features/duskreader/collections/Collections.types.ts';
import type { BookmarkTarget } from '@/features/duskreader/saved/Saved.types.ts';

/**
 * A checkbox for each collection, "New collection…" and "Manage collections…", for the menu of a bookmark button.
 * Only bookmarks can be in a collection, so adding something that isn't bookmarked bookmarks it with the type used
 * last, as the server does. It is only there while the menu is open, so the collections are read when the menu opens,
 * not for every chapter card. The items end up next to the menu's own, where its arrow keys reach them.
 *
 * @param chapterIds the chapters with a chapter target's number, whose Suwayomi bookmark follows
 * @param onNewCollection opens the dialog for a new collection, outside the menu
 */
export const CollectionsMenuSection = ({
    target,
    chapterIds = [],
    onNewCollection,
    onNavigate,
}: {
    target: BookmarkTarget;
    chapterIds?: readonly number[];
    onNewCollection: () => void;
    onNavigate: () => void;
}) => {
    const { t } = useLingui();
    const { data } = useCollections();
    const collections = data?.duskreaderCollections ?? [];
    const [busyId, setBusyId] = useState<number | null>(null);

    const toggle = async (collection: DuskreaderCollection) => {
        setBusyId(collection.id);
        try {
            if (isInCollection(collection, [target])) {
                await CollectionRequests.remove(collection.id, [target]);
            } else {
                await CollectionRequests.add(collection.id, [target], {
                    chapterIds: target.sceneId === '0' ? chapterIds : [],
                });
            }
        } catch (e) {
            Notifications.error(t`Could not change the collection`, getErrorMessage(e));
        } finally {
            setBusyId(null);
        }
    };

    return (
        <>
            <Divider />
            <ListSubheader disableSticky sx={{ lineHeight: 2.5 }}>
                {t`Collections`}
            </ListSubheader>
            {collections.map((collection) => {
                const checked = isInCollection(collection, [target]);
                return (
                    <MenuItem
                        key={collection.id}
                        role="menuitemcheckbox"
                        aria-checked={checked}
                        disabled={busyId !== null}
                        onClick={() => toggle(collection)}
                    >
                        <ListItemIcon>
                            <Checkbox edge="start" checked={checked} tabIndex={-1} disableRipple size="small" />
                        </ListItemIcon>
                        <ListItemText primary={collection.name} sx={{ overflowWrap: 'anywhere' }} />
                    </MenuItem>
                );
            })}
            <MenuItem onClick={onNewCollection}>
                <ListItemIcon>
                    <CreateNewFolderIcon fontSize="small" />
                </ListItemIcon>
                <ListItemText primary={t`New collection…`} />
            </MenuItem>
            <MenuItem component={RouterLink} to={AppRoutes.duskreaderCollections.path} onClick={onNavigate}>
                <ListItemIcon>
                    <CollectionsBookmarkIcon fontSize="small" />
                </ListItemIcon>
                <ListItemText primary={t`Manage collections…`} />
            </MenuItem>
        </>
    );
};
