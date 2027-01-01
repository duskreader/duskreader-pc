/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { Fragment, useId, useState } from 'react';
import type { FormEvent } from 'react';
import { useLingui } from '@lingui/react/macro';
import { Notifications } from '@/base/notification/Notifications.ts';
import { dateTimeFormatter } from '@/base/utils/DateHelper.ts';
import { getErrorMessage } from '@/lib/HelperFunctions.ts';
import { PhoneSyncRequests } from '@/features/duskreader/phonesync/PhoneSync.requests.ts';
import { getDeviceNameProblem, MAX_DEVICE_NAME_LENGTH } from '@/features/duskreader/phonesync/PhoneSync.logic.ts';
import type { DuskreaderSyncDevice } from '@/features/duskreader/phonesync/PhoneSync.types.ts';

const formatTime = (epochMs: string) => dateTimeFormatter.format(new Date(Number(epochMs)));

const RenameDialog = ({ device, onClose }: { device: DuskreaderSyncDevice; onClose: () => void }) => {
    const { t } = useLingui();
    const titleId = useId();
    const [name, setName] = useState(device.name);
    const [isSaving, setIsSaving] = useState(false);
    const [serverSaysInvalid, setServerSaysInvalid] = useState(false);

    const problem = getDeviceNameProblem(name) ?? (serverSaysInvalid ? 'empty' : null);
    const isUnchanged = name.trim() === device.name;

    const save = async (event: FormEvent) => {
        event.preventDefault();
        if (isUnchanged) {
            onClose();
            return;
        }
        if (problem || isSaving) {
            return;
        }
        setIsSaving(true);
        try {
            const { result } = await PhoneSyncRequests.renameDevice(device.id, name.trim());
            if (result === 'INVALID_NAME') {
                setServerSaysInvalid(true);
                return;
            }
            if (result === 'NOT_FOUND') {
                Notifications.warn(t`This phone isn't paired any more.`);
            }
            onClose();
        } catch (e) {
            Notifications.error(t`Could not rename the phone`, getErrorMessage(e));
        } finally {
            setIsSaving(false);
        }
    };

    const helperText = (() => {
        switch (problem) {
            case 'empty':
                return t`Enter a name.`;
            case 'tooLong':
                return t`At most ${MAX_DEVICE_NAME_LENGTH} characters.`;
            default:
                return t`Only shown on this page and in the events.`;
        }
    })();

    return (
        <Dialog open onClose={onClose} aria-labelledby={titleId} fullWidth maxWidth="xs">
            <Box component="form" onSubmit={save} autoComplete="off">
                <DialogTitle id={titleId}>{t`Rename phone`}</DialogTitle>
                <DialogContent>
                    <TextField
                        autoFocus
                        fullWidth
                        margin="dense"
                        label={t`Phone name`}
                        value={name}
                        onChange={(e) => {
                            setName(e.target.value);
                            setServerSaysInvalid(false);
                        }}
                        error={!!problem}
                        helperText={helperText}
                    />
                </DialogContent>
                <DialogActions>
                    <Button onClick={onClose}>{t`Cancel`}</Button>
                    <Button type="submit" variant="contained" disabled={!!problem || isSaving}>
                        {t`Save`}
                    </Button>
                </DialogActions>
            </Box>
        </Dialog>
    );
};

const UnpairDialog = ({ device, onClose }: { device: DuskreaderSyncDevice; onClose: () => void }) => {
    const { t } = useLingui();
    const titleId = useId();
    const [isUnpairing, setIsUnpairing] = useState(false);
    const { name } = device;

    const unpair = async () => {
        setIsUnpairing(true);
        try {
            await PhoneSyncRequests.unpairDevice(device.id);
        } catch (e) {
            Notifications.error(t`Could not unpair the phone`, getErrorMessage(e));
        }
        setIsUnpairing(false);
        onClose();
    };

    return (
        <Dialog open onClose={onClose} aria-labelledby={titleId}>
            <DialogTitle id={titleId}>{t`Unpair phone`}</DialogTitle>
            <DialogContent>
                <DialogContentText>
                    {t`Unpair "${name}"? It can't sync until it is paired again. Nothing it synced is deleted, here or on the phone.`}
                </DialogContentText>
            </DialogContent>
            <DialogActions>
                <Button autoFocus onClick={onClose}>
                    {t`Cancel`}
                </Button>
                <Button color="error" disabled={isUnpairing} onClick={unpair}>
                    {t`Unpair`}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

type DialogState = { kind: 'rename' | 'unpair'; device: DuskreaderSyncDevice } | null;

/** The signed-in user's paired phones, with the last sync, Rename and Unpair. */
export const PairedPhonesSection = ({ devices }: { devices: readonly DuskreaderSyncDevice[] }) => {
    const { t } = useLingui();
    const headingId = useId();
    const [dialog, setDialog] = useState<DialogState>(null);

    return (
        <Stack component="section" aria-labelledby={headingId} sx={{ gap: 1, minWidth: 0 }}>
            <Typography id={headingId} variant="h6" component="h2">
                {t`Paired phones`}
            </Typography>
            {!devices.length && (
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    {t`No phone is paired yet.`}
                </Typography>
            )}
            {!!devices.length && (
                <Stack component="ul" aria-label={t`Paired phones`} sx={{ m: 0, p: 0, listStyle: 'none', minWidth: 0 }}>
                    {devices.map((device, index) => {
                        const { name } = device;
                        const lastSync = formatTime(device.lastSeenAt);
                        const pairedAt = formatTime(device.pairedAt);
                        return (
                            <Fragment key={device.id}>
                                {index > 0 && <Divider component="li" aria-hidden />}
                                <Stack
                                    component="li"
                                    aria-label={name}
                                    sx={{
                                        py: 1,
                                        gap: 1,
                                        minWidth: 0,
                                        flexDirection: { xs: 'column', sm: 'row' },
                                        alignItems: { xs: 'stretch', sm: 'center' },
                                    }}
                                >
                                    <Stack sx={{ flexGrow: 1, minWidth: 0, gap: 0.25 }}>
                                        <Typography variant="body1" sx={{ wordBreak: 'break-word' }}>
                                            {name}
                                        </Typography>
                                        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                                            {t`Last sync: ${lastSync}`}
                                        </Typography>
                                        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                                            {t`Paired: ${pairedAt}`}
                                        </Typography>
                                        {device.lastAddress && (
                                            <Typography
                                                variant="body2"
                                                sx={{ color: 'text.secondary', wordBreak: 'break-all' }}
                                            >
                                                {t`Last seen at ${device.lastAddress}`}
                                            </Typography>
                                        )}
                                        {device.allowsUnencrypted && (
                                            <Box>
                                                <Chip
                                                    size="small"
                                                    variant="outlined"
                                                    color="warning"
                                                    label={t`May sync unencrypted`}
                                                />
                                            </Box>
                                        )}
                                    </Stack>
                                    <Stack sx={{ flexDirection: 'row', gap: 1, flexShrink: 0 }}>
                                        <Button
                                            variant="outlined"
                                            size="small"
                                            aria-label={t`Rename ${name}`}
                                            onClick={() => setDialog({ kind: 'rename', device })}
                                        >
                                            {t`Rename`}
                                        </Button>
                                        <Button
                                            variant="outlined"
                                            size="small"
                                            color="error"
                                            aria-label={t`Unpair ${name}`}
                                            onClick={() => setDialog({ kind: 'unpair', device })}
                                        >
                                            {t`Unpair`}
                                        </Button>
                                    </Stack>
                                </Stack>
                            </Fragment>
                        );
                    })}
                </Stack>
            )}
            {dialog?.kind === 'rename' && <RenameDialog device={dialog.device} onClose={() => setDialog(null)} />}
            {dialog?.kind === 'unpair' && <UnpairDialog device={dialog.device} onClose={() => setDialog(null)} />}
        </Stack>
    );
};
