/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// The dialog follows Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.feature.saved.components.BookmarkTypesDialog).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import DeleteIcon from '@mui/icons-material/Delete';
import FavoriteIcon from '@mui/icons-material/Favorite';
import BookmarkIcon from '@mui/icons-material/Bookmark';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { useLingui } from '@lingui/react/macro';
import { Notifications } from '@/base/notification/Notifications.ts';
import { getErrorMessage } from '@/lib/HelperFunctions.ts';
import { getTypeName, isTypeNameTaken } from '@/features/duskreader/saved/Bookmarks.logic.ts';
import { SavedRequests, useBookmarkTypes } from '@/features/duskreader/saved/Saved.requests.ts';
import type { DuskreaderBookmarkType } from '@/features/duskreader/saved/Saved.types.ts';

const DeleteTypeDialog = ({ type, onClose }: { type: DuskreaderBookmarkType | null; onClose: () => void }) => {
    const { t } = useLingui();
    const name = type?.name ?? '';

    const remove = async () => {
        if (!type) {
            return;
        }
        try {
            await SavedRequests.deleteType(type.id);
        } catch (e) {
            Notifications.error(t`Could not delete the bookmark type`, getErrorMessage(e));
        }
        onClose();
    };

    return (
        <Dialog open={!!type} onClose={onClose} aria-labelledby="duskreader-delete-type-title">
            <DialogTitle id="duskreader-delete-type-title">{t`Delete bookmark type`}</DialogTitle>
            <DialogContent>
                <DialogContentText>
                    {t`Delete "${name}"? Chapters with it stay bookmarked, but scenes that only have this type don't.`}
                </DialogContentText>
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

/** Lists the bookmark types, and creates and deletes them. The favourite can't be deleted. */
export const BookmarkTypesDialog = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
    const { t } = useLingui();
    const theme = useTheme();
    const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
    const { data } = useBookmarkTypes();
    const types = data?.duskreaderBookmarkTypes.types ?? [];
    const [name, setName] = useState('');
    const [isSaving, setIsSaving] = useState(false);
    const [typeToDelete, setTypeToDelete] = useState<DuskreaderBookmarkType | null>(null);

    const isTaken = isTypeNameTaken(types, name);
    const canCreate = !!name.trim() && !isTaken && !isSaving;

    const create = async (event: FormEvent) => {
        event.preventDefault();
        if (!canCreate) {
            return;
        }
        setIsSaving(true);
        try {
            const result = await SavedRequests.createType(name);
            if (result === 'CREATED') {
                setName('');
            }
        } catch (e) {
            Notifications.error(t`Could not create the bookmark type`, getErrorMessage(e));
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <Dialog
            open={open}
            onClose={onClose}
            fullScreen={isMobile}
            fullWidth
            maxWidth="xs"
            aria-labelledby="duskreader-types-title"
        >
            <DialogTitle id="duskreader-types-title">{t`Bookmark types`}</DialogTitle>
            <DialogContent>
                <List dense aria-label={t`Bookmark types`}>
                    {types.map((type) => (
                        <ListItem
                            key={type.id}
                            disableGutters
                            secondaryAction={
                                !type.isFavorite && (
                                    <IconButton
                                        edge="end"
                                        aria-label={t`Delete ${type.name}`}
                                        onClick={() => setTypeToDelete(type)}
                                    >
                                        <DeleteIcon />
                                    </IconButton>
                                )
                            }
                        >
                            <ListItemIcon sx={{ minWidth: 36 }}>
                                {type.isFavorite ? <FavoriteIcon color="error" /> : <BookmarkIcon color="primary" />}
                            </ListItemIcon>
                            <ListItemText primary={getTypeName(type, t`Favorite`)} sx={{ overflowWrap: 'anywhere' }} />
                        </ListItem>
                    ))}
                </List>
                <Stack
                    component="form"
                    onSubmit={create}
                    sx={{ flexDirection: 'row', gap: 1, alignItems: 'flex-start', mt: 1 }}
                >
                    <TextField
                        label={t`New type`}
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        error={isTaken}
                        helperText={isTaken ? t`This type already exists` : ' '}
                        size="small"
                        fullWidth
                        slotProps={{ htmlInput: { maxLength: 100 } }}
                    />
                    <Button type="submit" variant="contained" disabled={!canCreate} sx={{ mt: 0.25 }}>
                        {t`Add`}
                    </Button>
                </Stack>
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}>{t`Close`}</Button>
            </DialogActions>
            <DeleteTypeDialog type={typeToDelete} onClose={() => setTypeToDelete(null)} />
        </Dialog>
    );
};
