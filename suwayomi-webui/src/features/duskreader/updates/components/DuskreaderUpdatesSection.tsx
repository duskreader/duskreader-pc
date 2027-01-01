/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (eu.kanade.presentation.more.NewUpdateScreen: what's new, download, then install, or skip the version).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import { useEffect, useState } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import LinearProgress from '@mui/material/LinearProgress';
import Link from '@mui/material/Link';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Typography from '@mui/material/Typography';
import { useLingui } from '@lingui/react/macro';
import { ListSubheader } from '@/base/components/lists/ListSubheader.tsx';
import { Notifications } from '@/base/notification/Notifications.ts';
import { getErrorMessage } from '@/lib/HelperFunctions.ts';
import { UpdateRequests, useDuskreaderUpdate } from '@/features/duskreader/updates/Updates.requests.ts';
import type {
    DuskreaderInstallBlock,
    DuskreaderUpdateProblem,
    DuskreaderUpdateStatus,
} from '@/features/duskreader/updates/Updates.types.ts';
import { formatBytes, getDownloadPercent, isBusyState } from '@/features/duskreader/updates/Updates.logic.ts';
import { ReleaseNotes } from '@/features/duskreader/updates/components/ReleaseNotes.tsx';

const RESTART_POLL_MS = 2000;
const RESTART_TIMEOUT_MS = 5 * 60 * 1000;
const SHOW_DONE_FOR_MS = 7 * 24 * 60 * 60 * 1000;

const formatTime = (epochMs: string | number | null | undefined) =>
    epochMs ? new Date(Number(epochMs)).toLocaleString() : '';

const formatDate = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString() : '');

/** Waits for the server to stop for the update and come back, then reloads the page. */
const useReloadWhenBack = (active: boolean, versionBefore: string) => {
    const [tookTooLong, setTookTooLong] = useState(false);
    useEffect(() => {
        if (!active) {
            return () => {};
        }
        let stopped = false;
        let sawItStop = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const started = Date.now();
        const poll = async () => {
            const version = await UpdateRequests.currentVersion();
            if (stopped) {
                return;
            }
            if (version === null) {
                sawItStop = true;
            } else if (sawItStop || version !== versionBefore) {
                window.location.reload();
                return;
            }
            if (Date.now() - started > RESTART_TIMEOUT_MS) {
                setTookTooLong(true);
            }
            timer = setTimeout(poll, RESTART_POLL_MS);
        };
        timer = setTimeout(poll, RESTART_POLL_MS);
        return () => {
            stopped = true;
            clearTimeout(timer);
        };
    }, [active, versionBefore]);
    return tookTooLong;
};

const ProblemAlert = ({ status }: { status: DuskreaderUpdateStatus }) => {
    const { t } = useLingui();
    const retryTime = formatTime(status.retryAt);
    const fileName = status.release ? `DuskreaderPC-windows-${status.release.version}.zip` : '';
    const messages: Record<DuskreaderUpdateProblem, string> = {
        OFFLINE: t`GitHub could not be reached. Check your internet connection and try again later.`,
        RATE_LIMITED: t`GitHub is limiting requests from this network. Try again after ${retryTime}.`,
        NO_WINDOWS_FILE: t`This release has no Windows download (${fileName}), so it can't be installed from here. Open its page to see what to do.`,
        NO_CHECKSUM: t`This release has no SHA256SUMS.txt checksum file, so its download can't be checked and isn't offered here. Open its page to download it by hand.`,
        DOWNLOAD_FAILED: t`The download failed. Check your internet connection and try again.`,
        TOO_LARGE: t`The download is much larger than a Duskreader for PC package should be, so it was stopped and deleted.`,
        CHECKSUM_MISMATCH: t`The download didn't match the release's SHA-256 checksum, so it was deleted. Nothing was installed. Try again; if it keeps happening, tell the developers.`,
        BAD_PACKAGE: t`The download isn't a Duskreader for PC package of this version, so it was deleted. Nothing was installed.`,
        INSTALL_FAILED: t`The updater could not be started. Nothing was changed.`,
    };
    if (!status.problem) {
        return null;
    }
    const isError = status.state === 'FAILED';
    return (
        <Alert severity={isError ? 'error' : 'warning'} sx={{ mx: 2, mb: 1 }}>
            {messages[status.problem]}
        </Alert>
    );
};

const InstallBlockNote = ({ block }: { block: DuskreaderInstallBlock }) => {
    const { t } = useLingui();
    const messages: Record<DuskreaderInstallBlock, string> = {
        NOT_WINDOWS: t`Installing from here works on Windows only. Download the new version from its page and replace the app's files by hand; your data folder stays as it is.`,
        NOT_PACKAGED: t`This copy wasn't started from a Duskreader for PC folder with "Start Duskreader PC.bat", so it can't replace itself. Download the new version from its page instead.`,
        DATA_INSIDE_APP_FOLDER: t`Your data folder is inside the app folder, so installing from here could lose it. Move the data folder elsewhere (with -DataDir) or update by hand.`,
    };
    return (
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {messages[block]}
        </Typography>
    );
};

const LastInstall = ({ status }: { status: DuskreaderUpdateStatus }) => {
    const { t } = useLingui();
    const last = status.lastInstall;
    if (!last) {
        return null;
    }
    const when = formatDate(last.finishedAt);
    if (last.status === 'done') {
        // only for a week, and while this is the version it installed; an older note isn't news
        const age = last.finishedAt ? Date.now() - Date.parse(last.finishedAt) : 0;
        if (last.toVersion !== status.currentVersion || age > SHOW_DONE_FOR_MS) {
            return null;
        }
        return (
            <Alert severity="success" sx={{ mx: 2, mb: 1 }}>
                {t`Updated from ${last.fromVersion} to ${last.toVersion} on ${when}.`}
            </Alert>
        );
    }
    return (
        <Alert severity="warning" sx={{ mx: 2, mb: 1 }}>
            {last.status === 'rolled-back'
                ? t`The update to ${last.toVersion} on ${when} failed, so version ${last.fromVersion} was put back.`
                : t`The update to ${last.toVersion} on ${when} failed.`}{' '}
            {last.message}
        </Alert>
    );
};

/**
 * Settings → About → Updates: checks GitHub for new versions of Duskreader for PC, shows what's new, downloads the new
 * version on a click and checks its SHA-256, and installs it on a second click (with a confirmation). Nothing is
 * downloaded or installed otherwise. A self-contained block that needs nothing passed in.
 */
export const DuskreaderUpdatesSection = () => {
    const { t } = useLingui();
    const { data, loading, error } = useDuskreaderUpdate();
    const status = data?.duskreaderUpdate;
    const [confirmInstall, setConfirmInstall] = useState(false);
    const [pending, setPending] = useState(false);
    const installing = status?.state === 'INSTALLING';
    const tookTooLong = useReloadWhenBack(installing, status?.currentVersion ?? '');

    const run = async (action: () => Promise<unknown>, failure: string) => {
        setPending(true);
        try {
            await action();
        } catch (e) {
            Notifications.error(failure, getErrorMessage(e));
        } finally {
            setPending(false);
        }
    };

    const header = (
        <ListSubheader component="div" id="about-duskreader-updates">
            {t`Updates`}
        </ListSubheader>
    );

    if (!status) {
        return (
            <List sx={{ padding: 0 }} subheader={header} aria-labelledby="about-duskreader-updates">
                <ListItem>
                    <ListItemText
                        primary={loading ? t`Reading the update status…` : t`The update status could not be read.`}
                        secondary={error ? getErrorMessage(error) : undefined}
                    />
                </ListItem>
                <Divider />
            </List>
        );
    }

    if (!status.canUpdate) {
        return (
            <List sx={{ padding: 0 }} subheader={header} aria-labelledby="about-duskreader-updates">
                <ListItem>
                    <ListItemText
                        primary={t`Duskreader for PC ${status.currentVersion}`}
                        secondary={t`Only an admin of this server can update it.`}
                    />
                </ListItem>
                <Divider />
            </List>
        );
    }

    const { release } = status;
    const busy = isBusyState(status.state) || pending;
    const limited = status.problem === 'RATE_LIMITED' && Number(status.retryAt) > Date.now();
    const downloaded = Number(status.downloadedBytes);
    const total = status.totalBytes ? Number(status.totalBytes) : null;
    const percent = getDownloadPercent(downloaded, total);
    const canDownload =
        !!release &&
        (status.state === 'AVAILABLE' || status.state === 'FAILED') &&
        status.problem !== 'NO_WINDOWS_FILE' &&
        status.problem !== 'NO_CHECKSUM';
    const isSkipped = !!release && status.skippedVersion === release.version;
    const downloadedText = formatBytes(downloaded);
    const totalText = total ? formatBytes(total) : '';
    const progressText = totalText
        ? t`Downloading… ${downloadedText} of ${totalText}`
        : t`Downloading… ${downloadedText}`;
    const sizeText = release?.assetSize ? formatBytes(Number(release.assetSize)) : '';
    let downloadLabel = sizeText ? t`Download (${sizeText})` : t`Download`;
    if (status.state === 'FAILED') {
        downloadLabel = t`Try again`;
    }
    const downloadVersion = status.downloadVersion ?? '';

    let summary: string;
    switch (status.state) {
        case 'IDLE':
            summary = t`Not checked yet.`;
            break;
        case 'CHECKING':
            summary = t`Checking for updates…`;
            break;
        case 'UP_TO_DATE':
            summary = t`You have the newest version.`;
            break;
        case 'INSTALLING':
            summary = t`Installing version ${downloadVersion}…`;
            break;
        default:
            summary = release ? t`Version ${release.version} is available.` : t`You have the newest version.`;
    }
    const checkedLine = status.lastCheckedAt ? t`Last checked ${formatTime(status.lastCheckedAt)}.` : '';

    return (
        <List sx={{ padding: 0 }} subheader={header} aria-labelledby="about-duskreader-updates">
            <ListItem sx={{ flexWrap: 'wrap', gap: 1 }}>
                <ListItemText
                    sx={{ minWidth: 200 }}
                    primary={t`Duskreader for PC ${status.currentVersion}`}
                    secondary={
                        <span role="status" aria-live="polite">
                            {summary} {checkedLine}
                        </span>
                    }
                />
                <Button
                    variant="outlined"
                    onClick={() => run(UpdateRequests.check, t`Could not check for updates`)}
                    disabled={busy || limited}
                    startIcon={status.state === 'CHECKING' ? <CircularProgress size={16} /> : undefined}
                >
                    {t`Check now`}
                </Button>
            </ListItem>

            <LastInstall status={status} />
            <ProblemAlert status={status} />

            {release && (
                <Box sx={{ px: 2, pb: 2 }}>
                    <Paper variant="outlined" sx={{ p: 2 }}>
                        <Typography variant="subtitle1" component="h3" sx={{ mb: 1 }}>
                            {t`What's new`}
                        </Typography>
                        <Stack
                            sx={{ gap: 2, maxHeight: 420, overflowY: 'auto' }}
                            tabIndex={0}
                            role="region"
                            aria-label={t`What's new`}
                        >
                            {status.newerReleases.map((newer) => (
                                <Box key={newer.version}>
                                    <Typography variant="subtitle2" component="h4" sx={{ color: 'text.secondary' }}>
                                        {newer.publishedAt
                                            ? t`Version ${newer.version}, ${formatDate(newer.publishedAt)}`
                                            : t`Version ${newer.version}`}
                                    </Typography>
                                    {newer.notes.trim() ? (
                                        <ReleaseNotes markdown={newer.notes} />
                                    ) : (
                                        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                                            {t`No notes for this version.`}
                                        </Typography>
                                    )}
                                </Box>
                            ))}
                        </Stack>
                        <Link
                            href={release.url}
                            target="_blank"
                            rel="noreferrer"
                            variant="body2"
                            sx={{ display: 'inline-block', mt: 1 }}
                        >
                            {t`Open the release page`}
                        </Link>
                    </Paper>

                    <Stack sx={{ gap: 1, mt: 2 }}>
                        {(status.state === 'DOWNLOADING' || status.state === 'VERIFYING') && (
                            <>
                                <LinearProgress
                                    variant={
                                        status.state === 'DOWNLOADING' && percent !== null
                                            ? 'determinate'
                                            : 'indeterminate'
                                    }
                                    value={percent ?? undefined}
                                    aria-label={t`Download of version ${downloadVersion}`}
                                />
                                <Typography variant="body2" role="status" aria-live="polite">
                                    {status.state === 'VERIFYING' ? t`Checking the download's SHA-256…` : progressText}
                                </Typography>
                            </>
                        )}
                        {status.state === 'READY' && (
                            <Typography variant="body2" role="status">
                                {t`Version ${downloadVersion} is downloaded and its SHA-256 checksum matches. It is installed only when you click Install and restart.`}
                            </Typography>
                        )}
                        {installing && (
                            <Alert severity="info" role="status">
                                {tookTooLong
                                    ? t`This is taking longer than expected. If Duskreader for PC doesn't come back, start it with "Start Duskreader PC.bat". The updater's log, update.log, is in the duskreader/update folder of the data folder.`
                                    : t`Duskreader for PC is closing to install version ${downloadVersion}. A window shows the progress; keep it open. This page reloads when the app is back.`}
                            </Alert>
                        )}
                        {status.state === 'READY' && status.installBlockedBy && (
                            <InstallBlockNote block={status.installBlockedBy} />
                        )}

                        <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
                            {canDownload && (
                                <Button
                                    variant="contained"
                                    disabled={busy}
                                    onClick={() =>
                                        run(
                                            () => UpdateRequests.download(release.version),
                                            t`Could not start the download`,
                                        )
                                    }
                                >
                                    {downloadLabel}
                                </Button>
                            )}
                            {(status.state === 'DOWNLOADING' || status.state === 'VERIFYING') && (
                                <Button onClick={() => run(UpdateRequests.discard, t`Could not stop the download`)}>
                                    {t`Cancel download`}
                                </Button>
                            )}
                            {status.state === 'READY' && (
                                <>
                                    <Button
                                        variant="contained"
                                        disabled={busy || !!status.installBlockedBy}
                                        onClick={() => setConfirmInstall(true)}
                                    >
                                        {t`Install and restart`}
                                    </Button>
                                    <Button
                                        disabled={busy}
                                        onClick={() => run(UpdateRequests.discard, t`Could not delete the download`)}
                                    >
                                        {t`Delete download`}
                                    </Button>
                                </>
                            )}
                            {!installing && status.state !== 'READY' && !isSkipped && (
                                <Button
                                    disabled={busy}
                                    onClick={() =>
                                        run(
                                            () => UpdateRequests.setSettings({ skippedVersion: release.version }),
                                            t`Could not skip the version`,
                                        )
                                    }
                                >
                                    {t`Skip this version`}
                                </Button>
                            )}
                        </Stack>
                        {isSkipped && (
                            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                                {t`You skipped version ${release.version}, so you aren't told about it outside this page.`}{' '}
                                <Link
                                    component="button"
                                    variant="body2"
                                    onClick={() =>
                                        run(
                                            () => UpdateRequests.setSettings({ skippedVersion: '' }),
                                            t`Could not change the setting`,
                                        )
                                    }
                                >
                                    {t`Undo`}
                                </Link>
                            </Typography>
                        )}
                    </Stack>
                </Box>
            )}

            <ListItem>
                <ListItemText
                    id="duskreader-auto-update-check"
                    primary={t`Check for updates automatically`}
                    secondary={t`Once a day. It only checks and tells admins; nothing is downloaded or installed without your click.`}
                />
                <Switch
                    edge="end"
                    checked={status.autoCheck}
                    // not disabled while saving: a disabled switch loses the keyboard focus
                    onChange={(_, checked) => {
                        if (!pending) {
                            run(
                                () => UpdateRequests.setSettings({ autoCheck: checked }),
                                t`Could not change the setting`,
                            );
                        }
                    }}
                    slotProps={{ input: { 'aria-labelledby': 'duskreader-auto-update-check' } }}
                />
            </ListItem>
            <ListItem>
                <ListItemText
                    primary={t`Your data stays as it is`}
                    secondary={t`An update replaces only the app's files. Your library, settings, downloads, bookmarks and images are in the data folder, which is never touched. The previous version is kept in the app folder's "previous-version" folder.`}
                />
            </ListItem>

            <Dialog
                open={confirmInstall}
                onClose={() => setConfirmInstall(false)}
                aria-labelledby="duskreader-install-title"
            >
                <DialogTitle id="duskreader-install-title">{t`Install version ${downloadVersion} and restart?`}</DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        {t`Duskreader for PC closes, replaces its app files with version ${downloadVersion} and starts again. A window shows the progress; keep it open until the app is back. Your library, settings and downloads stay as they are.`}
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setConfirmInstall(false)} autoFocus>
                        {t`Cancel`}
                    </Button>
                    <Button
                        variant="contained"
                        onClick={() => {
                            setConfirmInstall(false);
                            run(
                                () => UpdateRequests.install(status.downloadVersion ?? ''),
                                t`Could not install the update`,
                            );
                        }}
                    >
                        {t`Install and restart`}
                    </Button>
                </DialogActions>
            </Dialog>
            <Divider />
        </List>
    );
};
