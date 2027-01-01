/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// The dialog follows Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.feature.collections.CollectionsScreen's NameDialog).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import TextField from '@mui/material/TextField';
import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import { useLingui } from '@lingui/react/macro';
import { Notifications } from '@/base/notification/Notifications.ts';
import { getErrorMessage } from '@/lib/HelperFunctions.ts';
import {
    getCollectionNameProblem,
    MAX_COLLECTION_NAME_LENGTH,
} from '@/features/duskreader/collections/Collections.logic.ts';
import { CollectionRequests, useCollections } from '@/features/duskreader/collections/Collections.requests.ts';
import type {
    CollectionNameResult,
    DuskreaderCollection,
} from '@/features/duskreader/collections/Collections.types.ts';
import type { BookmarkTarget } from '@/features/duskreader/saved/Saved.types.ts';

/**
 * Asks for the name of a new collection, or a new name for one. It stays open when the server says the name is taken
 * (another window may have used it in the meantime).
 *
 * @param collection the collection to rename, none for a new one
 * @param onSave sends the name; the dialog closes when it answers DONE
 */
export const CollectionNameDialog = ({
    collections,
    collection,
    title,
    onSave,
    onClose,
}: {
    collections: readonly DuskreaderCollection[];
    collection?: DuskreaderCollection;
    title: string;
    onSave: (name: string) => Promise<CollectionNameResult>;
    onClose: () => void;
}) => {
    const { t } = useLingui();
    const titleId = useId();
    const [name, setName] = useState(collection?.name ?? '');
    const [isSaving, setIsSaving] = useState(false);
    const [serverSaysTaken, setServerSaysTaken] = useState(false);

    const problem = serverSaysTaken ? 'taken' : getCollectionNameProblem(collections, name, collection?.id);
    const isUnchanged = !!collection && name.trim() === collection.name;
    const canSave = !problem && !isSaving && !isUnchanged;

    const save = async (event: FormEvent) => {
        event.preventDefault();
        if (isUnchanged) {
            onClose();
            return;
        }
        if (!canSave) {
            return;
        }
        setIsSaving(true);
        try {
            const result = await onSave(name.trim());
            if (result === 'DONE') {
                onClose();
                return;
            }
            if (result === 'EXISTS') {
                setServerSaysTaken(true);
            } else if (result === 'NOT_FOUND') {
                Notifications.error(t`This collection doesn't exist any more`);
                onClose();
                return;
            }
        } catch (e) {
            Notifications.error(t`Could not save the collection`, getErrorMessage(e));
        }
        setIsSaving(false);
    };

    let helperText = ' ';
    if (problem === 'taken') {
        helperText = t`This collection already exists`;
    } else if (problem === 'tooLong') {
        helperText = t`Use at most ${MAX_COLLECTION_NAME_LENGTH} characters`;
    }

    return (
        <Dialog open onClose={onClose} fullWidth maxWidth="xs" aria-labelledby={titleId}>
            <form onSubmit={save}>
                <DialogTitle id={titleId}>{title}</DialogTitle>
                <DialogContent>
                    <TextField
                        autoFocus
                        label={t`Name`}
                        value={name}
                        onChange={(event) => {
                            setName(event.target.value);
                            setServerSaysTaken(false);
                        }}
                        error={problem === 'taken' || problem === 'tooLong'}
                        helperText={helperText}
                        fullWidth
                        margin="dense"
                        slotProps={{ htmlInput: { maxLength: MAX_COLLECTION_NAME_LENGTH + 20 } }}
                    />
                </DialogContent>
                <DialogActions>
                    <Button onClick={onClose}>{t`Cancel`}</Button>
                    <Button type="submit" variant="contained" disabled={!canSave && !isUnchanged}>
                        {t`Save`}
                    </Button>
                </DialogActions>
            </form>
        </Dialog>
    );
};

/**
 * Creates a collection from a bookmark menu, with the chapter or scene in it; it is bookmarked first when it isn't.
 *
 * @param chapterIds the chapters with a chapter target's number, whose Suwayomi bookmark follows
 */
export const NewCollectionDialog = ({
    target,
    chapterIds = [],
    onClose,
}: {
    target: BookmarkTarget;
    chapterIds?: readonly number[];
    onClose: () => void;
}) => {
    const { t } = useLingui();
    const { data } = useCollections();

    return (
        <CollectionNameDialog
            collections={data?.duskreaderCollections ?? []}
            title={t`New collection`}
            onSave={(name) =>
                CollectionRequests.create(name, [target], { chapterIds: target.sceneId === '0' ? chapterIds : [] })
            }
            onClose={onClose}
        />
    );
};
