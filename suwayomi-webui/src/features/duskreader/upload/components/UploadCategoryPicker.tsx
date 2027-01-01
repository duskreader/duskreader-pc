/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Feature 12: choosing the categories to upload. Adapted from Duskreader for Android,
// https://github.com/duskreader/duskreader (mihon.feature.librarysync.LibrarySyncScreen CategoryPicker and CategoryRow).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useId, useState } from 'react';
import { useLingui } from '@lingui/react/macro';
import { Notifications } from '@/base/notification/Notifications.ts';
import { getErrorMessage } from '@/lib/HelperFunctions.ts';
import type { PornhwaDbUploadSettings } from '@/features/duskreader/upload/Upload.types.ts';
import {
    getAllCategoriesState,
    getExcludedCategoryIds,
    setAllCategoriesExcluded,
    toggleExcludedCategory,
} from '@/features/duskreader/upload/Upload.logic.ts';
import { PornhwaDbUploadRequests } from '@/features/duskreader/upload/Upload.requests.ts';

const CategoryRow = ({
    name,
    count,
    checked,
    indeterminate = false,
    disabled,
    onToggle,
}: {
    name: string;
    count: number;
    checked: boolean;
    indeterminate?: boolean;
    disabled: boolean;
    onToggle: (include: boolean) => void;
}) => {
    const labelId = useId();

    return (
        <ListItem
            disablePadding
            secondaryAction={
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    {count}
                </Typography>
            }
        >
            <ListItemButton dense onClick={() => onToggle(!checked)} disabled={disabled}>
                <ListItemIcon sx={{ minWidth: 40 }}>
                    <Checkbox
                        edge="start"
                        checked={checked}
                        indeterminate={indeterminate}
                        tabIndex={-1}
                        disableRipple
                        slotProps={{ input: { 'aria-labelledby': labelId } }}
                    />
                </ListItemIcon>
                <ListItemText id={labelId} primary={name} slotProps={{ primary: { noWrap: true } }} />
            </ListItemButton>
        </ListItem>
    );
};

export const UploadCategoryPicker = ({
    settings,
    onFind,
    isStarting,
}: {
    settings: PornhwaDbUploadSettings;
    onFind: () => void;
    isStarting: boolean;
}) => {
    const { t } = useLingui();
    const headingId = useId();
    const [isSaving, setIsSaving] = useState(false);
    const { categories, includedCount, totalCount, canUpload } = settings;
    const disabled = !canUpload || isSaving || isStarting;

    const save = async (excludedCategoryIds: number[]) => {
        setIsSaving(true);
        try {
            await PornhwaDbUploadRequests.setSettings({ excludedCategoryIds });
        } catch (e) {
            Notifications.error(t`Could not save the categories`, getErrorMessage(e));
        } finally {
            setIsSaving(false);
        }
    };

    const excluded = getExcludedCategoryIds(categories);
    const all = getAllCategoriesState(categories);

    return (
        <Stack component="section" aria-labelledby={headingId} sx={{ gap: 1 }}>
            <Typography id={headingId} variant="h6" component="h2">
                {t`Upload your library`}
            </Typography>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                {t`Adds entries you already read to your PornhwaDB library. Choose the categories to upload. The titles of their entries with read chapters that aren't matched yet are sent to pornhwadb.com to find their matches. Nothing is added to your library there until you check the list and upload it.`}
            </Typography>
            {!totalCount ? (
                <Typography variant="body2" sx={{ py: 2 }}>
                    {t`No entry in your library has a read chapter yet.`}
                </Typography>
            ) : (
                <List aria-label={t`Categories to upload`} sx={{ mx: -2 }}>
                    <CategoryRow
                        name={t`All categories`}
                        count={totalCount}
                        checked={all.checked}
                        indeterminate={all.indeterminate}
                        disabled={disabled}
                        onToggle={(include) =>
                            save(
                                setAllCategoriesExcluded(
                                    categories.map((category) => category.id),
                                    include,
                                ),
                            )
                        }
                    />
                    {categories.map((category) => (
                        <CategoryRow
                            key={category.id}
                            name={category.isDefault ? t`Default` : category.name}
                            count={category.count}
                            checked={category.isIncluded}
                            disabled={disabled}
                            onToggle={(include) => save(toggleExcludedCategory(excluded, category.id, include))}
                        />
                    ))}
                </List>
            )}
            <Stack sx={{ flexDirection: 'row' }}>
                <Button
                    variant="contained"
                    disabled={disabled || includedCount === 0 || !settings.hasApiKey}
                    onClick={onFind}
                >
                    {t`Find matches (${includedCount})`}
                </Button>
            </Stack>
        </Stack>
    );
};
