/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// The viewer follows Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.feature.saved.components.ScreenshotViewer and ScreenshotViewerViewModel): one image at a time, the others one
// step away, and a question before an image is deleted; from the gallery also "Open chapter", Edit and saving a copy.
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import CropIcon from '@mui/icons-material/Crop';
import DownloadIcon from '@mui/icons-material/Download';
import MenuBookIcon from '@mui/icons-material/MenuBook';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import CloseIcon from '@mui/icons-material/Close';
import DeleteIcon from '@mui/icons-material/Delete';
import { useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { useLingui } from '@lingui/react/macro';
import { CustomTooltip } from '@/base/components/CustomTooltip.tsx';
import { Notifications } from '@/base/notification/Notifications.ts';
import { getErrorMessage } from '@/lib/HelperFunctions.ts';
import { formatChapter } from '@/features/pornhwadb/PornhwaDb.logic.ts';
import { SavedRequests } from '@/features/duskreader/saved/Saved.requests.ts';
import type { DuskreaderChapterImage } from '@/features/duskreader/saved/Saved.types.ts';
import { CroppedImage } from '@/features/duskreader/saved/memory/CroppedImage.tsx';
import type { RouteStateReader } from '@/features/reader/Reader.types.ts';
import { getImageTitleParts, hasChapter } from '@/features/duskreader/gallery/Gallery.logic.ts';
import { saveImageToDevice } from '@/features/duskreader/gallery/ImageFile.ts';
import { ImageEditorDialog } from '@/features/duskreader/gallery/components/ImageEditorDialog.tsx';

export const useImageTitle = () => {
    const { t } = useLingui();
    return (image: Pick<DuskreaderChapterImage, 'chapterNumber' | 'page'>) => {
        const chapter = formatChapter(image.chapterNumber);
        if (image.page === null || image.page === undefined) {
            return t`Chapter ${chapter}`;
        }
        const page = image.page + 1;
        return t`Chapter ${chapter}, page ${page}`;
    };
};

/** "Series, chapter 3, page 2", as the gallery names an image, where the series isn't clear. */
export const useSeriesImageTitle = () => {
    const { t } = useLingui();
    return (seriesTitle: string, image: Pick<DuskreaderChapterImage, 'chapterNumber' | 'page'>) => {
        const { chapter, page } = getImageTitleParts(image);
        if (chapter === null) {
            return seriesTitle;
        }
        if (page === null) {
            return t`${seriesTitle}, chapter ${chapter}`;
        }
        return t`${seriesTitle}, chapter ${chapter}, page ${page}`;
    };
};

/** Where "Open chapter" takes an image: its chapter in the reader, at its page. */
export type ImageChapterLink = { to: string; state: RouteStateReader };

/**
 * Shows the images one at a time; the arrow keys move between them.
 *
 * @param getSeriesTitle the series an image belongs to, for images of several series (the gallery); the title then
 * names it, and Edit and "Save to device" are offered
 * @param getChapterLink where "Open chapter" takes an image, or null when its entry no longer has the chapter;
 * without it, or where it gives undefined, there is no "Open chapter"
 */
export const ImageViewer = ({
    images,
    openedId,
    onOpen,
    onClose,
    getSeriesTitle,
    getChapterLink,
}: {
    images: DuskreaderChapterImage[];
    openedId: number | null;
    onOpen: (id: number) => void;
    onClose: () => void;
    getSeriesTitle?: (image: DuskreaderChapterImage) => string;
    getChapterLink?: (image: DuskreaderChapterImage) => ImageChapterLink | null | undefined;
}) => {
    const { t } = useLingui();
    const theme = useTheme();
    const isSmall = useMediaQuery(theme.breakpoints.down('sm'));
    const getTitle = useImageTitle();
    const getFullTitle = useSeriesImageTitle();
    const [isAskingToDelete, setIsAskingToDelete] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);
    const [isEditing, setIsEditing] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    // the image whose chapter is gone, so the message goes with it to the next image
    const [missingChapterId, setMissingChapterId] = useState<number | null>(null);

    const index = images.findIndex((image) => image.id === openedId);
    const image = index >= 0 ? images[index] : undefined;
    const previous = index > 0 ? images[index - 1] : undefined;
    const next = index >= 0 && index < images.length - 1 ? images[index + 1] : undefined;

    const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'ArrowLeft' && previous) {
            onOpen(previous.id);
        } else if (event.key === 'ArrowRight' && next) {
            onOpen(next.id);
        }
    };

    const deleteImage = async () => {
        if (!image) {
            return;
        }
        setIsDeleting(true);
        try {
            // the next image, or the one before, takes its place
            const following = next ?? previous;
            await SavedRequests.deleteImage(image.id);
            setIsAskingToDelete(false);
            if (following) {
                onOpen(following.id);
            } else {
                onClose();
            }
        } catch (e) {
            Notifications.error(t`Could not delete the image`, getErrorMessage(e));
        } finally {
            setIsDeleting(false);
        }
    };

    const saveToDevice = async () => {
        if (!image || !getSeriesTitle) {
            return;
        }
        setIsSaving(true);
        try {
            await saveImageToDevice(image, getSeriesTitle(image));
        } catch (e) {
            Notifications.error(t`Could not save the image`, getErrorMessage(e));
        } finally {
            setIsSaving(false);
        }
    };

    let title = '';
    if (image) {
        title = getSeriesTitle ? getFullTitle(getSeriesTitle(image), image) : getTitle(image);
    }
    const position = index + 1;
    const count = images.length;
    const chapterLink = image && getChapterLink && hasChapter(image) ? getChapterLink(image) : undefined;
    const hasOpenChapter = chapterLink !== undefined;
    const canEdit = !!getSeriesTitle;

    return (
        <>
            <Dialog
                open={!!image}
                onClose={onClose}
                onKeyDown={onKeyDown}
                fullScreen={isSmall}
                maxWidth="lg"
                aria-labelledby="duskreader-image-viewer-title"
            >
                {/* its own id, so the dialog is named by the image's title alone, without "2 of 3" */}
                <DialogTitle
                    id="duskreader-image-viewer-heading"
                    sx={{ display: 'flex', alignItems: 'center', gap: 1, pr: 1 }}
                >
                    <Typography
                        id="duskreader-image-viewer-title"
                        component="span"
                        variant="inherit"
                        sx={{ flexGrow: 1, overflowWrap: 'anywhere' }}
                    >
                        {title}
                    </Typography>
                    {count > 1 && (
                        <Typography component="span" variant="body2" sx={{ color: 'text.secondary' }}>
                            {t`${position} of ${count}`}
                        </Typography>
                    )}
                    <CustomTooltip title={t`Close`}>
                        <IconButton aria-label={t`Close`} onClick={onClose}>
                            <CloseIcon />
                        </IconButton>
                    </CustomTooltip>
                </DialogTitle>
                <DialogContent sx={{ display: 'flex', alignItems: 'center', gap: 1, px: { xs: 1, sm: 2 } }}>
                    <IconButton
                        aria-label={t`Previous image`}
                        onClick={() => previous && onOpen(previous.id)}
                        disabled={!previous}
                    >
                        <ChevronLeftIcon />
                    </IconButton>
                    <Stack sx={{ flexGrow: 1, minWidth: { sm: 360 }, alignItems: 'center' }}>
                        {image && (
                            <CroppedImage
                                key={image.id}
                                image={image}
                                alt={title}
                                maxHeight={isSmall ? 'calc(100vh - 180px)' : '70vh'}
                            />
                        )}
                    </Stack>
                    <IconButton aria-label={t`Next image`} onClick={() => next && onOpen(next.id)} disabled={!next}>
                        <ChevronRightIcon />
                    </IconButton>
                </DialogContent>
                {image && missingChapterId === image.id && (
                    <Typography role="status" variant="body2" sx={{ px: 3, color: 'warning.main' }}>
                        {t`This chapter is no longer in the app`}
                    </Typography>
                )}
                <DialogActions sx={{ flexWrap: 'wrap', gap: 0.5, '& > :not(style) ~ :not(style)': { ml: 0 } }}>
                    {image &&
                        hasOpenChapter &&
                        (chapterLink ? (
                            <Button
                                startIcon={<MenuBookIcon />}
                                component={RouterLink}
                                to={chapterLink.to}
                                state={chapterLink.state}
                            >
                                {t`Open chapter`}
                            </Button>
                        ) : (
                            <Button startIcon={<MenuBookIcon />} onClick={() => setMissingChapterId(image.id)}>
                                {t`Open chapter`}
                            </Button>
                        ))}
                    {canEdit && (
                        <Button startIcon={<CropIcon />} onClick={() => setIsEditing(true)}>
                            {t`Edit`}
                        </Button>
                    )}
                    {canEdit && (
                        <Button startIcon={<DownloadIcon />} onClick={saveToDevice} disabled={isSaving}>
                            {t`Save to device`}
                        </Button>
                    )}
                    <Button color="error" startIcon={<DeleteIcon />} onClick={() => setIsAskingToDelete(true)}>
                        {t`Delete`}
                    </Button>
                </DialogActions>
            </Dialog>
            {isEditing && image && (
                <ImageEditorDialog key={image.id} image={image} title={title} onClose={() => setIsEditing(false)} />
            )}
            <Dialog
                open={isAskingToDelete}
                onClose={() => setIsAskingToDelete(false)}
                aria-labelledby="duskreader-delete-image-title"
            >
                <DialogTitle id="duskreader-delete-image-title">{t`Delete this image?`}</DialogTitle>
                <DialogContent>
                    <DialogContentText>{t`The image is removed from the chapter and from the server.`}</DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setIsAskingToDelete(false)}>{t`Cancel`}</Button>
                    <Button color="error" onClick={deleteImage} disabled={isDeleting}>
                        {t`Delete`}
                    </Button>
                </DialogActions>
            </Dialog>
        </>
    );
};
