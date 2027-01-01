/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// The behaviour follows Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.feature.saved.components.SavedButtons and mihon.domain.saved.interactor.SetBookmark): a click toggles the type
// used last, and the list of types changes any of them. The collections are listed under the types, like in the
// Android app's bookmark types dialog.
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import Box from '@mui/material/Box';
import Checkbox from '@mui/material/Checkbox';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import BookmarkIcon from '@mui/icons-material/Bookmark';
import BookmarkBorderIcon from '@mui/icons-material/BookmarkBorder';
import FavoriteIcon from '@mui/icons-material/Favorite';
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';
import TuneIcon from '@mui/icons-material/Tune';
import BookmarkRemoveIcon from '@mui/icons-material/BookmarkRemove';
import { useRef, useState } from 'react';
import type { SyntheticEvent } from 'react';
import { useLingui } from '@lingui/react/macro';
import { CustomTooltip } from '@/base/components/CustomTooltip.tsx';
import { Notifications } from '@/base/notification/Notifications.ts';
import { getErrorMessage } from '@/lib/HelperFunctions.ts';
import { getTypeName, toggleTypeId } from '@/features/duskreader/saved/Bookmarks.logic.ts';
import { SavedRequests, useBookmarkTypes } from '@/features/duskreader/saved/Saved.requests.ts';
import type { BookmarkTarget } from '@/features/duskreader/saved/Saved.types.ts';
import { BookmarkTypesDialog } from '@/features/duskreader/saved/components/BookmarkTypesDialog.tsx';
import { CollectionsMenuSection } from '@/features/duskreader/collections/components/CollectionsMenuSection.tsx';
import { NewCollectionDialog } from '@/features/duskreader/collections/components/CollectionNameDialog.tsx';

/** Keeps clicks and presses from reaching a chapter card around the control, which would open the reader. */
const stop = (event: SyntheticEvent) => {
    event.stopPropagation();
};

const stopAndPrevent = (event: SyntheticEvent) => {
    event.stopPropagation();
    event.preventDefault();
};

/**
 * The bookmark button of a chapter or scene: a click toggles the type used last (the favourite at first), the arrow
 * next to it, or a right click, lists all types and the collections.
 *
 * @param label what the bookmark is on, for screen readers, e.g. "chapter 3"
 * @param chapterIds the chapters with the target's number, whose Suwayomi bookmark follows a chapter bookmark
 * @param isFlagged whether the chapter has Suwayomi's own bookmark without a type
 */
export const BookmarkControl = ({
    target,
    typeIds,
    label,
    chapterIds,
    isFlagged = false,
    color,
}: {
    target: BookmarkTarget;
    typeIds: number[];
    label: string;
    chapterIds?: readonly number[];
    isFlagged?: boolean;
    color?: string;
}) => {
    const { t } = useLingui();
    const { data } = useBookmarkTypes();
    const types = data?.duskreaderBookmarkTypes.types ?? [];
    const lastTypeId = data?.duskreaderBookmarkTypes.lastTypeId;
    const lastType = types.find((type) => type.id === lastTypeId);
    const anchorRef = useRef<HTMLDivElement>(null);
    const [isMenuOpen, setIsMenuOpen] = useState(false);
    const [isTypesDialogOpen, setIsTypesDialogOpen] = useState(false);
    const [isNewCollectionOpen, setIsNewCollectionOpen] = useState(false);
    const [isSaving, setIsSaving] = useState(false);

    const isBookmarked = typeIds.length > 0 || isFlagged;
    const hasFavorite = types.some((type) => type.isFavorite && typeIds.includes(type.id));
    const lastTypeName = lastType ? getTypeName(lastType, t`Favorite`) : '';

    const save = async (newTypeIds: number[], pickedTypeId?: number) => {
        setIsSaving(true);
        try {
            await SavedRequests.setBookmark(target, newTypeIds, { chapterIds, pickedTypeId });
        } catch (e) {
            Notifications.error(t`Could not change the bookmark`, getErrorMessage(e));
        } finally {
            setIsSaving(false);
        }
    };

    const toggleLastType = (event: SyntheticEvent) => {
        stopAndPrevent(event);
        if (lastTypeId === undefined || isSaving) {
            return;
        }
        save(toggleTypeId(typeIds, lastTypeId));
    };

    const openMenu = (event: SyntheticEvent) => {
        stopAndPrevent(event);
        setIsMenuOpen(true);
    };

    const toggleLabel = typeIds.includes(lastTypeId ?? -1)
        ? t`Remove "${lastTypeName}" from ${label}`
        : t`Bookmark ${label} as "${lastTypeName}"`;

    return (
        <Box
            ref={anchorRef}
            // a chapter card around the control reacts to these too
            onClick={stop}
            onMouseDown={stop}
            onPointerDown={stop}
            onTouchStart={stop}
            onKeyDown={stop}
            onContextMenu={openMenu}
            sx={{ display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}
        >
            <CustomTooltip title={toggleLabel}>
                <IconButton
                    aria-label={toggleLabel}
                    aria-pressed={isBookmarked}
                    onClick={toggleLastType}
                    disabled={lastTypeId === undefined}
                    size="small"
                    sx={{ color: color ?? (isBookmarked ? 'primary.main' : 'inherit') }}
                >
                    {hasFavorite && <FavoriteIcon fontSize="small" />}
                    {!hasFavorite && isBookmarked && <BookmarkIcon fontSize="small" />}
                    {!isBookmarked && <BookmarkBorderIcon fontSize="small" />}
                </IconButton>
            </CustomTooltip>
            <CustomTooltip title={t`Bookmark types`}>
                <IconButton
                    aria-label={t`Bookmark types of ${label}`}
                    aria-haspopup="menu"
                    aria-expanded={isMenuOpen}
                    onClick={openMenu}
                    size="small"
                    sx={{ color: color ?? 'inherit', ml: -1, px: 0 }}
                >
                    <ArrowDropDownIcon fontSize="small" />
                </IconButton>
            </CustomTooltip>
            <Menu
                open={isMenuOpen}
                anchorEl={anchorRef.current}
                onClose={() => setIsMenuOpen(false)}
                onClick={stop}
                slotProps={{ list: { 'aria-label': t`Bookmark types of ${label}` } }}
            >
                {types.map((type) => {
                    const checked = typeIds.includes(type.id);
                    const name = getTypeName(type, t`Favorite`);
                    return (
                        <MenuItem
                            key={type.id}
                            role="menuitemcheckbox"
                            aria-checked={checked}
                            disabled={isSaving}
                            onClick={() => save(toggleTypeId(typeIds, type.id), checked ? undefined : type.id)}
                        >
                            <ListItemIcon>
                                <Checkbox edge="start" checked={checked} tabIndex={-1} disableRipple size="small" />
                            </ListItemIcon>
                            <ListItemText primary={name} sx={{ overflowWrap: 'anywhere' }} />
                            {type.isFavorite && <FavoriteIcon fontSize="small" color="error" sx={{ ml: 1 }} />}
                        </MenuItem>
                    );
                })}
                <Divider />
                {isBookmarked && (
                    <MenuItem
                        onClick={() => {
                            setIsMenuOpen(false);
                            save([]);
                        }}
                    >
                        <ListItemIcon>
                            <BookmarkRemoveIcon fontSize="small" />
                        </ListItemIcon>
                        <ListItemText primary={t`Remove bookmark`} />
                    </MenuItem>
                )}
                <MenuItem
                    onClick={() => {
                        setIsMenuOpen(false);
                        setIsTypesDialogOpen(true);
                    }}
                >
                    <ListItemIcon>
                        <TuneIcon fontSize="small" />
                    </ListItemIcon>
                    <ListItemText primary={t`Manage bookmark types…`} />
                </MenuItem>
                <CollectionsMenuSection
                    target={target}
                    chapterIds={chapterIds}
                    onNewCollection={() => {
                        setIsMenuOpen(false);
                        setIsNewCollectionOpen(true);
                    }}
                    onNavigate={() => setIsMenuOpen(false)}
                />
            </Menu>
            {isTypesDialogOpen && <BookmarkTypesDialog open onClose={() => setIsTypesDialogOpen(false)} />}
            {isNewCollectionOpen && (
                <NewCollectionDialog
                    target={target}
                    chapterIds={chapterIds}
                    onClose={() => setIsNewCollectionOpen(false)}
                />
            )}
        </Box>
    );
};
