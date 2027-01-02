/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import CheckCircleOutlinedIcon from '@mui/icons-material/CheckCircleOutlined';
import ErrorOutlinedIcon from '@mui/icons-material/ErrorOutlined';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import RefreshIcon from '@mui/icons-material/Refresh';
import { useId, useState } from 'react';
import { useLingui } from '@lingui/react/macro';
import { useAppTitle } from '@/features/navigation-bar/hooks/useAppTitle.ts';
import { LoadingPlaceholder } from '@/base/components/feedback/LoadingPlaceholder.tsx';
import { EmptyViewAbsoluteCentered } from '@/base/components/feedback/EmptyViewAbsoluteCentered.tsx';
import { Notifications } from '@/base/notification/Notifications.ts';
import { dateTimeFormatter } from '@/base/utils/DateHelper.ts';
import { defaultPromiseErrorHandler } from '@/lib/DefaultPromiseErrorHandler.ts';
import { getErrorMessage } from '@/lib/HelperFunctions.ts';
import {
    PhoneSyncRequests,
    useSyncDevices,
    useSyncStatus,
} from '@/features/duskreader/phonesync/PhoneSync.requests.ts';
import {
    getEventTone,
    getListenerState,
    getPortProblem,
    isOnlyThisComputer,
    PAIRING_POLL_MS,
    withKeys,
} from '@/features/duskreader/phonesync/PhoneSync.logic.ts';
import type { DuskreaderSyncStatus, SyncSettingsChange } from '@/features/duskreader/phonesync/PhoneSync.types.ts';
import {
    AddressList,
    Fingerprint,
    PairPhoneSection,
} from '@/features/duskreader/phonesync/components/PairPhoneSection.tsx';
import { PairedPhonesSection } from '@/features/duskreader/phonesync/components/PairedPhonesSection.tsx';

/** Sends a settings change; the page shows the answer's status. */
const useSaveSettings = () => {
    const { t } = useLingui();
    const [isSaving, setIsSaving] = useState(false);

    const save = async (change: SyncSettingsChange): Promise<boolean> => {
        setIsSaving(true);
        try {
            const result = await PhoneSyncRequests.setSettings(change);
            return result === 'DONE';
        } catch (e) {
            Notifications.error(t`The setting couldn't be changed`, getErrorMessage(e));
            return false;
        } finally {
            setIsSaving(false);
        }
    };

    return { save, isSaving };
};

const OnlyAdminsNote = () => {
    const { t } = useLingui();

    return (
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {t`Only someone who may change the server settings can change this.`}
        </Typography>
    );
};

const PortForm = ({ status }: { status: DuskreaderSyncStatus }) => {
    const { t } = useLingui();
    const { save, isSaving } = useSaveSettings();
    const [port, setPort] = useState(String(status.httpsPort));
    const [serverRefused, setServerRefused] = useState(false);

    const problem = getPortProblem(port);
    const isUnchanged = port.trim() === String(status.httpsPort);

    const helperText = (() => {
        if (serverRefused) {
            return t`This port can't be used: choose one from 1 to 65535 that isn't the server's own port.`;
        }
        switch (problem) {
            case 'empty':
            case 'notANumber':
            case 'outOfRange':
                return t`Enter a number from 1 to 65535.`;
            default:
                return t`Phones connect to this port with HTTPS. The default is 4591.`;
        }
    })();

    return (
        <Stack
            component="form"
            autoComplete="off"
            onSubmit={async (e) => {
                e.preventDefault();
                if (problem || isUnchanged || isSaving) {
                    return;
                }
                setServerRefused(!(await save({ httpsPort: Number(port.trim()) })));
            }}
            sx={{ flexDirection: 'row', gap: 1, alignItems: 'flex-start', flexWrap: 'wrap' }}
        >
            <TextField
                label={t`HTTPS port`}
                value={port}
                onChange={(e) => {
                    setPort(e.target.value);
                    setServerRefused(false);
                }}
                error={!!problem || serverRefused}
                helperText={helperText}
                size="small"
                sx={{ width: { xs: '100%', sm: 320 } }}
                slotProps={{ htmlInput: { inputMode: 'numeric', spellCheck: false } }}
            />
            <Button type="submit" variant="outlined" disabled={!!problem || isUnchanged || isSaving}>
                {t`Save port`}
            </Button>
        </Stack>
    );
};

const SyncSwitchSection = ({ status }: { status: DuskreaderSyncStatus }) => {
    const { t } = useLingui();
    const headingId = useId();
    const { save, isSaving } = useSaveSettings();
    const state = getListenerState(status);
    const port = status.httpsPort;
    // the server's message may end with a full stop of its own
    const listenerError = (status.listenerError ?? '').trim().replace(/\.+$/, '');

    return (
        <Stack component="section" aria-labelledby={headingId} sx={{ gap: 1.5, minWidth: 0 }}>
            <Typography id={headingId} variant="h6" component="h2">
                {t`Sync`}
            </Typography>
            <FormControlLabel
                control={
                    <Switch
                        checked={status.enabled}
                        disabled={!status.canChangeSettings || isSaving}
                        onChange={(e) => save({ enabled: e.target.checked })}
                    />
                }
                label={t`Phone sync`}
            />
            {!status.canChangeSettings && <OnlyAdminsNote />}
            {state === 'off' && (
                <Typography variant="body2" sx={{ color: 'text.secondary' }} role="status">
                    {t`Phone sync is off. No phone can sync with this PC.`}
                </Typography>
            )}
            {state === 'listening' && (
                <Typography variant="body2" role="status">
                    {t`On. Phones can sync with this PC over HTTPS, on port ${port}.`}
                </Typography>
            )}
            {state === 'starting' && (
                <Typography variant="body2" role="status">
                    {t`Starting…`}
                </Typography>
            )}
            {state === 'failed' && (
                <Alert severity="error" role="status">
                    {t`Phone sync is on, but phones can't reach it: ${listenerError}. Choose another port.`}
                </Alert>
            )}
            {status.canChangeSettings && <PortForm key={port} status={status} />}
        </Stack>
    );
};

const ThisPcSection = ({ status }: { status: DuskreaderSyncStatus }) => {
    const { t } = useLingui();
    const headingId = useId();
    const onlyHere = isOnlyThisComputer(status.listenAddress);
    const { listenAddress } = status;

    return (
        <Stack component="section" aria-labelledby={headingId} sx={{ gap: 1.5, minWidth: 0 }}>
            <Typography id={headingId} variant="h6" component="h2">
                {t`This PC`}
            </Typography>
            {onlyHere && (
                <Alert severity="info">
                    {t`The server listens only on this computer (${listenAddress}), so no phone can reach it. To sync, set the IP address in Settings → Server to 0.0.0.0 (every network) or to this PC's home network or Tailscale address.`}
                </Alert>
            )}
            <Stack sx={{ gap: 0.5 }}>
                <Typography variant="subtitle2" component="h3">
                    {t`Addresses for phones`}
                </Typography>
                {status.addresses.length ? (
                    <AddressList addresses={status.addresses} label={t`Addresses for phones`} />
                ) : (
                    <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                        {status.enabled ? t`None yet.` : t`Shown once phone sync is on.`}
                    </Typography>
                )}
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                    {t`Home network addresses come first, then Tailscale. A phone away from home can reach the PC only through Tailscale.`}
                </Typography>
            </Stack>
            <Stack sx={{ gap: 0.5 }}>
                <Typography variant="subtitle2" component="h3">
                    {t`Certificate fingerprint (SHA-256)`}
                </Typography>
                {status.certificateFingerprint ? (
                    <Fingerprint fingerprint={status.certificateFingerprint} label={t`Certificate fingerprint`} />
                ) : (
                    <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                        {t`Made when phone sync is turned on for the first time.`}
                    </Typography>
                )}
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                    {t`This PC made its own certificate. A paired phone checks this fingerprint every time, so no other computer can pose as this PC.`}
                </Typography>
            </Stack>
        </Stack>
    );
};

const UnencryptedSection = ({ status }: { status: DuskreaderSyncStatus }) => {
    const { t } = useLingui();
    const headingId = useId();
    const warningId = useId();
    const dialogTitleId = useId();
    const { save, isSaving } = useSaveSettings();
    const [isAsking, setIsAsking] = useState(false);

    return (
        <Stack component="section" aria-labelledby={headingId} sx={{ gap: 1.5, minWidth: 0 }}>
            <Typography id={headingId} variant="h6" component="h2">
                {t`Unencrypted sync`}
            </Typography>
            <Alert severity="warning" id={warningId}>
                {t`Without encryption, anyone on the same Wi-Fi could read the synced data and copy the phone's key to this PC. Allow it only if a phone can't use HTTPS. It works only from private network addresses (home network and Tailscale), and only for phones that allowed it when they paired.`}
            </Alert>
            <FormControlLabel
                control={
                    <Switch
                        checked={status.allowUnencrypted}
                        disabled={!status.canChangeSettings || isSaving}
                        slotProps={{ input: { 'aria-describedby': warningId } }}
                        onChange={(e) => {
                            if (e.target.checked) {
                                setIsAsking(true);
                            } else {
                                save({ allowUnencrypted: false });
                            }
                        }}
                    />
                }
                label={t`Allow unencrypted sync`}
            />
            {!status.canChangeSettings && <OnlyAdminsNote />}
            {status.allowUnencrypted && status.unencryptedAddresses.length > 0 && (
                <Stack sx={{ gap: 0.5 }}>
                    <Typography variant="subtitle2" component="h3">
                        {t`Unencrypted addresses`}
                    </Typography>
                    <AddressList addresses={status.unencryptedAddresses} label={t`Unencrypted addresses`} />
                </Stack>
            )}
            <Dialog open={isAsking} onClose={() => setIsAsking(false)} aria-labelledby={dialogTitleId}>
                <DialogTitle id={dialogTitleId}>{t`Allow unencrypted sync?`}</DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        {t`Anyone on the same Wi-Fi could read what a phone syncs without encryption, including your bookmarks, notes and saved images, and could copy the phone's key to sync as that phone. HTTPS keeps working for the other phones.`}
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button autoFocus onClick={() => setIsAsking(false)}>
                        {t`Cancel`}
                    </Button>
                    <Button
                        color="warning"
                        onClick={async () => {
                            setIsAsking(false);
                            await save({ allowUnencrypted: true });
                        }}
                    >
                        {t`Allow unencrypted sync`}
                    </Button>
                </DialogActions>
            </Dialog>
        </Stack>
    );
};

const WaitingSection = ({ status }: { status: DuskreaderSyncStatus }) => {
    const { t } = useLingui();
    const headingId = useId();
    const { pending } = status;

    if (!pending && !status.sourcesToInstall.length) {
        return null;
    }

    return (
        <Stack component="section" aria-labelledby={headingId} sx={{ gap: 1, minWidth: 0 }}>
            <Typography id={headingId} variant="h6" component="h2">
                {t`Waiting`}
            </Typography>
            {pending > 0 && (
                <Typography variant="body2">
                    {t`${pending} synced changes wait: reading progress for chapters the source hasn't listed yet, or images whose file hasn't arrived. They are applied when the chapters or files come.`}
                </Typography>
            )}
            {status.sourcesToInstall.length > 0 && (
                <>
                    <Typography variant="subtitle2" component="h3">
                        {t`Sources to install`}
                    </Typography>
                    <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                        {t`Series from a phone whose source isn't installed here. Install the source from Browse → Extensions to read them on this PC.`}
                    </Typography>
                    <List dense disablePadding aria-label={t`Sources to install`}>
                        {status.sourcesToInstall.map((source) => {
                            const { sourceId, entries } = source;
                            return (
                                <ListItem key={sourceId} disableGutters>
                                    <ListItemText
                                        primary={t`Source ${sourceId}: ${entries} series`}
                                        secondary={source.titles.join(', ')}
                                        slotProps={{ primary: { sx: { wordBreak: 'break-all' } } }}
                                    />
                                </ListItem>
                            );
                        })}
                    </List>
                </>
            )}
        </Stack>
    );
};

const EventIcon = ({ type }: { type: string }) => {
    switch (getEventTone(type)) {
        case 'good':
            return <CheckCircleOutlinedIcon color="success" aria-hidden />;
        case 'problem':
            return <ErrorOutlinedIcon color="error" aria-hidden />;
        default:
            return <InfoOutlinedIcon color="action" aria-hidden />;
    }
};

const EventsSection = ({ status }: { status: DuskreaderSyncStatus }) => {
    const { t } = useLingui();
    const headingId = useId();
    const [isRefreshing, setIsRefreshing] = useState(false);

    const refresh = async () => {
        setIsRefreshing(true);
        try {
            await PhoneSyncRequests.refresh();
        } catch (e) {
            Notifications.error(t`Unable to load data`, getErrorMessage(e));
        } finally {
            setIsRefreshing(false);
        }
    };

    return (
        <Stack component="section" aria-labelledby={headingId} sx={{ gap: 1, minWidth: 0 }}>
            <Stack sx={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                <Typography id={headingId} variant="h6" component="h2">
                    {t`Recent sync events`}
                </Typography>
                <Button size="small" startIcon={<RefreshIcon />} disabled={isRefreshing} onClick={refresh}>
                    {t`Refresh`}
                </Button>
            </Stack>
            {!status.events.length && (
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    {t`Nothing has happened yet.`}
                </Typography>
            )}
            {!!status.events.length && (
                <List dense disablePadding aria-label={t`Recent sync events`}>
                    {withKeys(status.events, (event) => `${event.at}-${event.type}-${event.device ?? ''}`).map(
                        ({ key, item: event }) => {
                            const at = dateTimeFormatter.format(new Date(Number(event.at)));
                            return (
                                <ListItem key={key} disableGutters>
                                    <ListItemIcon sx={{ minWidth: 36 }}>
                                        <EventIcon type={event.type} />
                                    </ListItemIcon>
                                    <ListItemText
                                        primary={event.text}
                                        secondary={event.device ? `${at} · ${event.device}` : at}
                                        slotProps={{ primary: { sx: { wordBreak: 'break-word' } } }}
                                    />
                                </ListItem>
                            );
                        },
                    )}
                </List>
            )}
        </Stack>
    );
};

/**
 * Settings → Phone sync (feature 15): turn sync on, pair phones, see the PC's addresses and certificate, the paired
 * phones and what happened lately. Everything stays between the user's own phone and this PC.
 */
export const PhoneSync = () => {
    const { t } = useLingui();

    useAppTitle(t`Phone sync`);

    const [isWaitingForPhone, setIsWaitingForPhone] = useState(false);
    const pollInterval = isWaitingForPhone ? PAIRING_POLL_MS : 0;
    const statusQuery = useSyncStatus(pollInterval);
    const devicesQuery = useSyncDevices(pollInterval);

    const error = statusQuery.error ?? devicesQuery.error;
    if (error && (!statusQuery.data || !devicesQuery.data)) {
        return (
            <EmptyViewAbsoluteCentered
                message={t`Unable to load data`}
                messageExtra={getErrorMessage(error)}
                retry={() => PhoneSyncRequests.refresh().catch(defaultPromiseErrorHandler('PhoneSync::refetch'))}
            />
        );
    }

    if (!statusQuery.data || !devicesQuery.data) {
        return <LoadingPlaceholder />;
    }

    const status = statusQuery.data.duskreaderSyncStatus;
    const devices = devicesQuery.data.duskreaderSyncDevices;

    return (
        <Stack sx={{ gap: 3, p: 2, maxWidth: 720, minWidth: 0 }}>
            <Stack sx={{ gap: 1 }}>
                <Typography variant="body1">
                    {t`Keeps Duskreader for Android and this PC in step: the library and categories, reading progress, bookmarks, chapter notes, collections, saved images and PornhwaDB matches. Each side keeps its own full copy and works on its own; a paired phone swaps what changed whenever it can reach this PC.`}
                </Typography>
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    {t`Your data goes only between your own paired phones and this PC, directly over your network. No other server is involved. Nothing syncs until you pair a phone, and unpairing stops it at once.`}
                </Typography>
            </Stack>
            {status.loginOff && (
                <Alert severity="warning">
                    {t`No login is set up for this server, so anyone on the same network can open your library in a browser. Set up a login in Settings → Server, or let the server listen only on its Tailscale address.`}
                </Alert>
            )}
            <SyncSwitchSection status={status} />
            <PairPhoneSection status={status} devices={devices} onWaitingChange={setIsWaitingForPhone} />
            <PairedPhonesSection devices={devices} />
            <ThisPcSection status={status} />
            <UnencryptedSection status={status} />
            <WaitingSection status={status} />
            <EventsSection status={status} />
        </Stack>
    );
};
