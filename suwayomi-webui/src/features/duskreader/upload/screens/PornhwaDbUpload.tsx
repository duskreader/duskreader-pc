/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Feature 12: Settings → PornhwaDB → Upload library and reading progress (/settings/pornhwadb/upload). Adapted from
// Duskreader for Android, https://github.com/duskreader/duskreader (mihon.feature.librarysync.LibrarySyncScreen).
// The upload itself runs on the server; this page only starts it, shows where it is and sends the user's choices.
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { useLingui } from '@lingui/react/macro';
import { useAppTitle } from '@/features/navigation-bar/hooks/useAppTitle.ts';
import { LoadingPlaceholder } from '@/base/components/feedback/LoadingPlaceholder.tsx';
import { EmptyViewAbsoluteCentered } from '@/base/components/feedback/EmptyViewAbsoluteCentered.tsx';
import { Notifications } from '@/base/notification/Notifications.ts';
import { defaultPromiseErrorHandler } from '@/lib/DefaultPromiseErrorHandler.ts';
import { getErrorMessage } from '@/lib/HelperFunctions.ts';
import { PornhwaDbFindSeriesDialog } from '@/features/pornhwadb/components/PornhwaDbFindSeriesDialog.tsx';
import { PornhwaDbRequestStatusMessage } from '@/features/duskreader/pornhwadb-status/PornhwaDbRequestStatusMessage.tsx';
import {
    usePornhwaDbUpload,
    usePornhwaDbUploadSettings,
    PornhwaDbUploadRequests,
} from '@/features/duskreader/upload/Upload.requests.ts';
import type { PornhwaDbUploadEntry, PornhwaDbUploadState } from '@/features/duskreader/upload/Upload.types.ts';
import type { UploadChoice } from '@/features/duskreader/upload/Upload.logic.ts';
import { getRemainingPause, getSearchTitle } from '@/features/duskreader/upload/Upload.logic.ts';
import { UploadCategoryPicker } from '@/features/duskreader/upload/components/UploadCategoryPicker.tsx';
import { UploadReadingSettings } from '@/features/duskreader/upload/components/UploadReadingSettings.tsx';
import { UploadMessage, UploadProgress } from '@/features/duskreader/upload/components/UploadProgress.tsx';
import { UploadReview } from '@/features/duskreader/upload/components/UploadReview.tsx';

type Busy = 'find' | 'upload' | 'cancel' | 'reset' | null;

const formatTime = (millis: number): string =>
    new Date(millis).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

export const PornhwaDbUpload = () => {
    const { t } = useLingui();
    const settingsQuery = usePornhwaDbUploadSettings();
    const uploadQuery = usePornhwaDbUpload();
    const settings = settingsQuery.data?.pornhwaDbUploadSettings;
    const state: PornhwaDbUploadState | undefined = uploadQuery.data?.pornhwaDbUpload;

    useAppTitle(state?.phase === 'REVIEW' ? t`Choose what to upload` : t`Upload library`);

    const [busy, setBusy] = useState<Busy>(null);
    // kept while the dialog closes, so its content doesn't change during the animation
    const [entriesToMatch, setEntriesToMatch] = useState<PornhwaDbUploadEntry[]>([]);
    const [isFindSeriesOpen, setIsFindSeriesOpen] = useState(false);

    const run = async (what: Exclude<Busy, null>, action: () => Promise<{ accepted: boolean }>, failure: string) => {
        setBusy(what);
        try {
            const { accepted } = await action();
            if (!accepted) {
                // another tab or user changed it meanwhile; show where it is now
                await uploadQuery.refetch();
            }
        } catch (e) {
            Notifications.error(failure, getErrorMessage(e));
        } finally {
            setBusy(null);
        }
    };

    const findMatches = () =>
        run('find', () => PornhwaDbUploadRequests.startMatching(), t`Could not start finding the matches`);
    const upload = () => run('upload', () => PornhwaDbUploadRequests.startUpload(), t`Could not start the upload`);
    const cancel = () => run('cancel', () => PornhwaDbUploadRequests.cancel(), t`Could not cancel`);
    const reset = async () => {
        await run('reset', () => PornhwaDbUploadRequests.reset(), t`Could not go back to the categories`);
        // what was read since may have changed the counts
        settingsQuery.refetch().catch(defaultPromiseErrorHandler('PornhwaDbUpload::refetchSettings'));
    };

    const choose = (seriesId: string | null, choice: UploadChoice) => {
        PornhwaDbUploadRequests.choose(seriesId, choice).catch((e) =>
            Notifications.error(t`Could not change what to send`, getErrorMessage(e)),
        );
    };

    const error = settingsQuery.error ?? uploadQuery.error;
    if (error && (!settings || !state)) {
        return (
            <EmptyViewAbsoluteCentered
                message={t`Unable to load data`}
                messageExtra={getErrorMessage(error)}
                retry={() => {
                    settingsQuery.refetch().catch(defaultPromiseErrorHandler('PornhwaDbUpload::refetchSettings'));
                    uploadQuery.refetch().catch(defaultPromiseErrorHandler('PornhwaDbUpload::refetchUpload'));
                }}
            />
        );
    }

    if (!settings || !state) {
        return <LoadingPlaceholder />;
    }

    const { canUpload } = settings;
    const showsSettings =
        state.phase === 'IDLE' || state.phase === 'DONE' || state.phase === 'FAILED' || state.phase === 'STOPPED';
    const { uploadedCount, failedCount, current, total } = state;

    const renderPhase = () => {
        switch (state.phase) {
            case 'FINDING':
                return (
                    <UploadProgress
                        label={t`Finding matches`}
                        text={total === 0 ? t`Connecting to PornhwaDB…` : t`Finding matches: ${current} of ${total}`}
                        current={current}
                        total={total}
                        onCancel={cancel}
                        isCancelling={busy === 'cancel'}
                    />
                );
            case 'UPLOADING': {
                const remaining = getRemainingPause(state.pausedUntil, Date.now());
                const time = remaining === null ? '' : formatTime(Number(state.pausedUntil));
                return (
                    <UploadProgress
                        label={t`Uploading`}
                        text={t`Uploading: ${current} of ${total}`}
                        detail={remaining === null ? null : t`Upload limit reached. It goes on by itself at ${time}.`}
                        current={current}
                        total={total}
                        onCancel={cancel}
                        isCancelling={busy === 'cancel'}
                    />
                );
            }
            case 'REVIEW':
                return (
                    <Stack sx={{ gap: 2 }}>
                        <Stack sx={{ flexDirection: 'row', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                            <Typography variant="body2" sx={{ color: 'text.secondary', flexGrow: 1, minWidth: 200 }}>
                                {t`Check the matches and choose what to send for each series. A wrong match can be changed with the series title under it.`}
                            </Typography>
                            <Button onClick={reset} disabled={!canUpload || busy !== null}>
                                {t`Change categories`}
                            </Button>
                        </Stack>
                        <UploadReview
                            state={state}
                            canUpload={canUpload}
                            isStartingUpload={busy === 'upload'}
                            onChoose={choose}
                            onFindSeries={(entries) => {
                                setEntriesToMatch(entries);
                                setIsFindSeriesOpen(true);
                            }}
                            onUpload={upload}
                        />
                    </Stack>
                );
            case 'DONE':
                return (
                    <UploadMessage
                        actions={
                            <Button variant="contained" onClick={reset} disabled={busy !== null}>
                                {t`Done`}
                            </Button>
                        }
                    >
                        <Typography variant="h6" component="p">
                            {t`${uploadedCount} uploaded, ${failedCount} failed`}
                        </Typography>
                        {failedCount > 0 && (
                            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                                {t`The server log says why. Upload again to try those once more.`}
                            </Typography>
                        )}
                    </UploadMessage>
                );
            case 'FAILED':
                return (
                    <UploadMessage
                        role="alert"
                        actions={
                            <>
                                <Button
                                    variant="contained"
                                    onClick={findMatches}
                                    disabled={!canUpload || busy !== null}
                                >
                                    {t`Try again`}
                                </Button>
                                <Button onClick={reset} disabled={!canUpload || busy !== null}>
                                    {t`Change categories`}
                                </Button>
                            </>
                        }
                    >
                        {state.status ? (
                            <PornhwaDbRequestStatusMessage
                                status={state.status}
                                missingPermission={state.missingPermission}
                            />
                        ) : (
                            <Typography variant="body1">
                                {t`The upload stopped because of an error. The server log has the details.`}
                            </Typography>
                        )}
                        {uploadedCount + failedCount > 0 && (
                            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                                {t`Before that: ${uploadedCount} uploaded, ${failedCount} failed`}
                            </Typography>
                        )}
                    </UploadMessage>
                );
            case 'STOPPED':
                return (
                    <UploadMessage
                        actions={
                            <Button variant="contained" onClick={reset} disabled={!canUpload || busy !== null}>
                                {t`Start again`}
                            </Button>
                        }
                    >
                        <Typography variant="body1">
                            {t`The upload stopped because the server was stopped. What was uploaded before stays uploaded.`}
                        </Typography>
                        {total > 0 && (
                            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                                {t`${uploadedCount} of ${total} uploaded`}
                            </Typography>
                        )}
                    </UploadMessage>
                );
            case 'IDLE':
            default:
                return <UploadCategoryPicker settings={settings} onFind={findMatches} isStarting={busy === 'find'} />;
        }
    };

    const [first] = entriesToMatch;

    return (
        <Stack sx={{ gap: 3, p: 2, maxWidth: 1200, minWidth: 0 }}>
            {!settings.hasApiKey && <PornhwaDbRequestStatusMessage status="NO_API_KEY" />}
            {!canUpload && (
                <Alert severity="info">
                    {t`Only someone who can change the server's settings can upload. Everything goes to the PornhwaDB account of the server's API key.`}
                </Alert>
            )}

            {renderPhase()}

            {showsSettings && (
                <>
                    <Divider />
                    <UploadReadingSettings settings={settings} />
                </>
            )}

            {first && (
                <PornhwaDbFindSeriesDialog
                    open={isFindSeriesOpen}
                    mangaId={first.mangaId}
                    mangaTitle={getSearchTitle(first.title)}
                    onClose={() => setIsFindSeriesOpen(false)}
                    pickSeries={async (result) => {
                        const { accepted } = await PornhwaDbUploadRequests.match(
                            entriesToMatch.map((entry) => entry.mangaId),
                            result.id,
                        );
                        const { title } = result;
                        if (accepted) {
                            Notifications.success(t`Matched with ${title}`);
                        } else {
                            await uploadQuery.refetch();
                        }
                    }}
                />
            )}
        </Stack>
    );
};
