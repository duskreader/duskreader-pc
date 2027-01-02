/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import PhonelinkIcon from '@mui/icons-material/Phonelink';
import { useEffect, useId, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { useLingui } from '@lingui/react/macro';
import { getErrorMessage } from '@/lib/HelperFunctions.ts';
import { PhoneSyncRequests } from '@/features/duskreader/phonesync/PhoneSync.requests.ts';
import {
    findNewlyPaired,
    formatTimeLeft,
    getTimeLeft,
    splitFingerprint,
} from '@/features/duskreader/phonesync/PhoneSync.logic.ts';
import type {
    DuskreaderPairingCode,
    DuskreaderSyncDevice,
    DuskreaderSyncStatus,
    SyncPairRefusal,
} from '@/features/duskreader/phonesync/PhoneSync.types.ts';

/** Ticks once a second while `active`, for the countdown. */
const useNow = (active: boolean): number => {
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => {
        if (!active) {
            return undefined;
        }
        setNow(Date.now());
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
    }, [active]);

    return now;
};

/** A fingerprint in lines of 8 pairs, the same in every language. */
export const Fingerprint = ({ fingerprint, label }: { fingerprint: string; label: string }) => (
    <Box
        component="code"
        aria-label={label}
        sx={{ display: 'block', fontFamily: 'monospace', fontSize: '0.85rem', wordBreak: 'break-all' }}
    >
        {splitFingerprint(fingerprint).map((line) => (
            <Box component="span" key={line} sx={{ display: 'block' }}>
                {line}
            </Box>
        ))}
    </Box>
);

export const AddressList = ({ addresses, label }: { addresses: readonly string[]; label: string }) => (
    <Box component="ul" aria-label={label} sx={{ m: 0, pl: 3 }}>
        {addresses.map((address) => (
            <Typography
                key={address}
                component="li"
                variant="body2"
                sx={{ fontFamily: 'monospace', wordBreak: 'break-all' }}
            >
                {address}
            </Typography>
        ))}
    </Box>
);

const RefusalMessage = ({ refusal }: { refusal: SyncPairRefusal }) => {
    const { t } = useLingui();

    if (refusal === 'SYNC_OFF') {
        return (
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                {t`Turn on phone sync first.`}
            </Typography>
        );
    }

    return (
        <Alert severity="info">
            {t`No login is set up for this server, so a phone can only be paired from a browser on this PC itself. Open Duskreader on the PC (at 127.0.0.1 or localhost) to pair, or set up a login in Settings → Server.`}
        </Alert>
    );
};

type Shown =
    | { kind: 'none' }
    | { kind: 'code'; pairingCode: DuskreaderPairingCode; knownIds: number[] }
    | { kind: 'paired'; name: string };

/**
 * "Pair a phone": makes a one-time code and shows it with the addresses and the certificate fingerprint, counts down
 * the 10 minutes, and says so when a phone paired with it.
 *
 * @param onWaitingChange true while a code waits for a phone, so the page asks the server for news more often
 */
export const PairPhoneSection = ({
    status,
    devices,
    onWaitingChange,
}: {
    status: DuskreaderSyncStatus;
    devices: readonly DuskreaderSyncDevice[];
    onWaitingChange: (waiting: boolean) => void;
}) => {
    const { t } = useLingui();
    const headingId = useId();
    const codeRef = useRef<HTMLDivElement>(null);

    const [shown, setShown] = useState<Shown>({ kind: 'none' });
    const [isMaking, setIsMaking] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [refusedNow, setRefusedNow] = useState<SyncPairRefusal | null>(null);

    const now = useNow(shown.kind === 'code');
    const timeLeft = shown.kind === 'code' ? getTimeLeft(shown.pairingCode.expiresAt, now) : 0;
    const isWaiting = shown.kind === 'code' && timeLeft > 0;
    const isExpired = shown.kind === 'code' && timeLeft === 0;
    const newlyPaired = shown.kind === 'code' ? findNewlyPaired(devices, shown.knownIds) : null;

    useEffect(() => onWaitingChange(isWaiting), [isWaiting]);

    useEffect(() => {
        if (newlyPaired) {
            setShown({ kind: 'paired', name: newlyPaired.name });
        }
    }, [newlyPaired?.id]);

    // sync was turned off meanwhile: the code can't be used any more
    useEffect(() => {
        if (!status.enabled && shown.kind === 'code') {
            setShown({ kind: 'none' });
        }
    }, [status.enabled]);

    const makeCode = async () => {
        setIsMaking(true);
        setError(null);
        setRefusedNow(null);
        try {
            const { result, pairingCode } = await PhoneSyncRequests.createPairingCode();
            if (result === 'DONE' && pairingCode) {
                setShown({ kind: 'code', pairingCode, knownIds: devices.map((device) => device.id) });
                // after the render, so the code is read out and Tab goes on from there
                setTimeout(() => codeRef.current?.focus(), 0);
            } else {
                setShown({ kind: 'none' });
                setRefusedNow(result === 'DONE' ? null : result);
            }
        } catch (e) {
            setError(getErrorMessage(e));
        } finally {
            setIsMaking(false);
        }
    };

    const refusal = refusedNow ?? status.pairRefusal;
    const buttonLabel = shown.kind === 'code' ? t`Make a new code` : t`Pair a phone`;

    return (
        <Stack component="section" aria-labelledby={headingId} sx={{ gap: 1.5, minWidth: 0 }}>
            <Typography id={headingId} variant="h6" component="h2">
                {t`Pair a phone`}
            </Typography>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                {t`In Duskreader for Android, open Settings → Data and storage → Sync with Duskreader PC. Then make a code here and scan it with the phone, or type it in there. A code works once, for 10 minutes.`}
            </Typography>
            {refusal && <RefusalMessage refusal={refusal} />}
            <Box>
                <Button
                    variant={shown.kind === 'code' ? 'outlined' : 'contained'}
                    startIcon={<PhonelinkIcon />}
                    disabled={!!status.pairRefusal || isMaking}
                    onClick={makeCode}
                >
                    {buttonLabel}
                </Button>
            </Box>
            {error && (
                <Alert severity="error" role="status">
                    {t`No code could be made: ${error}`}
                </Alert>
            )}
            {shown.kind === 'paired' && (
                <Alert severity="success" role="status">
                    {t`"${shown.name}" is paired. It syncs on its own from now on.`}
                </Alert>
            )}
            {shown.kind === 'code' && (
                <Paper variant="outlined" sx={{ p: 2, minWidth: 0 }}>
                    <Stack sx={{ gap: 1.5, minWidth: 0 }}>
                        <Stack
                            ref={codeRef}
                            tabIndex={-1}
                            sx={{ gap: 0.5, outlineOffset: 4, '&:focus-visible': { outline: '2px solid' } }}
                        >
                            <Typography variant="subtitle2" component="p">
                                {t`Pairing code`}
                            </Typography>
                            <Typography
                                component="output"
                                aria-label={t`Pairing code`}
                                variant="h4"
                                sx={{
                                    fontFamily: 'monospace',
                                    letterSpacing: '0.1em',
                                    color: isExpired ? 'text.disabled' : 'text.primary',
                                    textDecoration: isExpired ? 'line-through' : 'none',
                                }}
                            >
                                {shown.pairingCode.code}
                            </Typography>
                            {isWaiting ? (
                                <Typography variant="body2" role="timer" aria-live="off">
                                    {t`Time left: ${formatTimeLeft(timeLeft)}`}
                                </Typography>
                            ) : (
                                <Alert severity="warning" role="status">
                                    {t`This code has expired. Make a new code.`}
                                </Alert>
                            )}
                        </Stack>
                        {isWaiting && (
                            <>
                                {!!shown.pairingCode.addresses.length && (
                                    // white around the code in dark mode too, or phones can't read it
                                    <Box sx={{ alignSelf: 'flex-start', maxWidth: '100%', p: 2, bgcolor: '#fff' }}>
                                        <QRCodeSVG
                                            value={shown.pairingCode.qrText}
                                            title={t`QR code to scan with the phone`}
                                            size={240}
                                            style={{ display: 'block', maxWidth: '100%', height: 'auto' }}
                                        />
                                    </Box>
                                )}
                                <Stack sx={{ gap: 0.5 }}>
                                    <Typography variant="subtitle2" component="p">
                                        {t`Addresses of this PC`}
                                    </Typography>
                                    {shown.pairingCode.addresses.length ? (
                                        <AddressList
                                            addresses={shown.pairingCode.addresses}
                                            label={t`Addresses for the phone`}
                                        />
                                    ) : (
                                        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                                            {t`None a phone could use: the server listens only on this computer.`}
                                        </Typography>
                                    )}
                                </Stack>
                                {shown.pairingCode.certificateFingerprint && (
                                    <Stack sx={{ gap: 0.5 }}>
                                        <Typography variant="subtitle2" component="p">
                                            {t`Certificate fingerprint (SHA-256)`}
                                        </Typography>
                                        <Fingerprint
                                            fingerprint={shown.pairingCode.certificateFingerprint}
                                            label={t`Certificate fingerprint for the phone`}
                                        />
                                        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                                            {t`When you type the code, the phone shows the fingerprint of the PC it reached. Pair only if it is the same as this one.`}
                                        </Typography>
                                    </Stack>
                                )}
                                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                                    {t`Waiting for the phone… This page notices when it has paired.`}
                                </Typography>
                            </>
                        )}
                    </Stack>
                </Paper>
            )}
        </Stack>
    );
};
