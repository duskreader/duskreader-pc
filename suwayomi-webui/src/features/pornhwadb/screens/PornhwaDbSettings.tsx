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
import Chip from '@mui/material/Chip';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormHelperText from '@mui/material/FormHelperText';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import KeyOffIcon from '@mui/icons-material/KeyOff';
import { useId, useState } from 'react';
import type { AlertColor } from '@mui/material/Alert';
import { Trans, useLingui } from '@lingui/react/macro';
import { useAppTitle } from '@/features/navigation-bar/hooks/useAppTitle.ts';
import { LoadingPlaceholder } from '@/base/components/feedback/LoadingPlaceholder.tsx';
import { EmptyViewAbsoluteCentered } from '@/base/components/feedback/EmptyViewAbsoluteCentered.tsx';
import { Notifications } from '@/base/notification/Notifications.ts';
import { defaultPromiseErrorHandler } from '@/lib/DefaultPromiseErrorHandler.ts';
import { getErrorMessage } from '@/lib/HelperFunctions.ts';
import { PornhwaDbRequests, usePornhwaDbSettings } from '@/features/pornhwadb/PornhwaDb.requests.ts';
import { useGalleryAdBlocking } from '@/features/pornhwadb/hooks/useGalleryAdBlocking.ts';
import { shortenErrorMessage } from '@/features/pornhwadb/PornhwaDb.logic.ts';
import type { SetPornhwaDbApiKeyResult } from '@/features/pornhwadb/PornhwaDb.types.ts';
import { PornhwaDbUploadSettingsLink } from '@/features/duskreader/upload/components/PornhwaDbUploadSettingsLink.tsx'; // Duskreader: feature 12

const DEVELOPER_PAGE_URL = 'https://pornhwadb.com/profile?tab=settings&section=developer';
const SUGGESTED_KEY_NAME = 'Duskreader PC';

const useResultMessage = (result: SetPornhwaDbApiKeyResult): { severity: AlertColor; text: string } => {
    const { t } = useLingui();

    switch (result) {
        case 'CONNECTED':
            return { severity: 'success', text: t`Connected. Characters and scenes now show on the series page.` };
        case 'REJECTED':
            return {
                severity: 'error',
                text: t`This key didn't work and wasn't saved. Copy it again and check that it has the "Catalogue: read" permission.`,
            };
        case 'UNCHECKED':
            return {
                severity: 'warning',
                text: t`Saved, but PornhwaDB couldn't be reached to check it. If nothing shows up later, add the key again.`,
            };
        case 'REMOVED':
            return { severity: 'info', text: t`The API key was removed.` };
        default:
            return { severity: 'info', text: result };
    }
};

const ResultMessage = ({ result }: { result: SetPornhwaDbApiKeyResult }) => {
    const { severity, text } = useResultMessage(result);

    return (
        <Alert severity={severity} role="status">
            {text}
        </Alert>
    );
};

// Features 8 and 9: what each permission of a key is for, and what happens without it
const Permissions = () => {
    const { t } = useLingui();
    const headingId = useId();

    return (
        <Stack component="section" aria-labelledby={headingId} sx={{ gap: 1 }}>
            <Typography id={headingId} variant="subtitle1" component="h3" sx={{ fontWeight: 'bold' }}>
                {t`What each permission is for`}
            </Typography>
            <Box component="ul" sx={{ m: 0, pl: 3, '& > li': { mb: 0.5 } }}>
                <Typography component="li" variant="body2">
                    {t`"Catalogue: read" (needed): characters, scenes, similar series and reviews.`}
                </Typography>
                <Typography component="li" variant="body2">
                    {t`"Library: read": shows your rating and favourite, and whether a series is in your PornhwaDB library. Without it, "Rate and reviews" still shows the reviews and says that this permission is missing.`}
                </Typography>
                <Typography component="li" variant="body2">
                    {t`"Library: write": rate, remove ratings, mark favourites and add series to your PornhwaDB library from "Rate and reviews". Without it, your rating and favourite are still shown, but a change is taken back with a message that names this permission.`}
                </Typography>
            </Box>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                {t`A key with only "Catalogue: read" works for everything else: characters, scenes, similar series and reviews don't need the other two. To rate series too, save a key that also has "Library: read" and "Library: write". Only users who may change the server settings can rate, because ratings go to the account the key belongs to.`}
            </Typography>
        </Stack>
    );
};

const Guide = () => {
    const { t } = useLingui();
    const headingId = useId();

    return (
        <Stack component="section" aria-labelledby={headingId} sx={{ gap: 1 }}>
            <Typography id={headingId} variant="h6" component="h2">
                {t`How to get an API key`}
            </Typography>
            <Box component="ol" sx={{ m: 0, pl: 3, '& > li': { mb: 1 } }}>
                <Typography component="li" variant="body2">
                    {t`Sign in to pornhwadb.com, or create an account there.`}
                </Typography>
                <Typography component="li" variant="body2">
                    <Trans>
                        Open the{' '}
                        <Link href={DEVELOPER_PAGE_URL} target="_blank" rel="noreferrer">
                            Developer page
                        </Link>
                        . If it does not open, go to My Profile → Account preferences → Developer.
                    </Trans>
                </Typography>
                <Typography component="li" variant="body2">
                    {t`Choose Create API key and name it, for example "${SUGGESTED_KEY_NAME}". Only the "Catalogue: read" permission is needed; to rate series and mark favourites from here too, also tick "Library: read" and "Library: write".`}
                </Typography>
                <Typography component="li" variant="body2">
                    {t`Copy the key, paste it above and choose Save.`}
                </Typography>
            </Box>
            <Permissions />
        </Stack>
    );
};

const GallerySettings = () => {
    const { t } = useLingui();
    const headingId = useId();
    const helpId = useId();
    const [isBlockingAds, setIsBlockingAds] = useGalleryAdBlocking();

    return (
        <Stack component="section" aria-labelledby={headingId} sx={{ gap: 0.5 }}>
            <Typography id={headingId} variant="h6" component="h2">
                {t`Gallery`}
            </Typography>
            <FormControlLabel
                control={
                    <Switch
                        checked={isBlockingAds}
                        onChange={(e) => setIsBlockingAds(e.target.checked)}
                        slotProps={{ input: { 'aria-describedby': helpId } }}
                    />
                }
                label={t`Block ads in the gallery`}
            />
            <FormHelperText id={helpId}>
                {t`Ads can look bad or open other pages, but they help pay for PornhwaDB. This is saved in this browser.`}
            </FormHelperText>
        </Stack>
    );
};

export const PornhwaDbSettings = () => {
    const { t } = useLingui();
    const titleId = useId();

    useAppTitle(t`PornhwaDB`);

    const { data, loading, error, refetch } = usePornhwaDbSettings();
    const hasApiKey = !!data?.pornhwaDbSettings.hasApiKey;

    const [apiKey, setApiKey] = useState('');
    const [isSaving, setIsSaving] = useState(false);
    const [lastResult, setLastResult] = useState<SetPornhwaDbApiKeyResult | null>(null);

    const save = async (key: string) => {
        setIsSaving(true);
        setLastResult(null);
        try {
            const { result } = await PornhwaDbRequests.setApiKey(key);
            setLastResult(result);
            if (result !== 'REJECTED') {
                // the key is never kept in the browser longer than needed
                setApiKey('');
            }
        } catch (e) {
            Notifications.error(t`Could not save the API key`, shortenErrorMessage(getErrorMessage(e)));
        } finally {
            setIsSaving(false);
        }
    };

    if (error && !data) {
        return (
            <EmptyViewAbsoluteCentered
                message={t`Unable to load data`}
                messageExtra={getErrorMessage(error)}
                retry={() => refetch().catch(defaultPromiseErrorHandler('PornhwaDbSettings::refetch'))}
            />
        );
    }

    if (loading && !data) {
        return <LoadingPlaceholder />;
    }

    return (
        <Stack sx={{ gap: 3, p: 2, maxWidth: 720 }}>
            <Stack sx={{ gap: 1 }}>
                <Typography variant="body1">
                    {t`Shows the characters, scenes and similar series of a series from PornhwaDB on its series page, and lets you rate it and read its reviews.`}
                </Typography>
                <Alert severity="warning" variant="outlined">
                    {t`PornhwaDB and this feature are for adults only (18+).`}
                </Alert>
            </Stack>

            <Stack
                component="form"
                aria-labelledby={titleId}
                autoComplete="off"
                onSubmit={(e) => {
                    e.preventDefault();
                    if (apiKey.trim()) {
                        save(apiKey);
                    }
                }}
                sx={{ gap: 1.5 }}
            >
                <Stack sx={{ flexDirection: 'row', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                    <Typography id={titleId} variant="h6" component="h2">
                        {t`API key`}
                    </Typography>
                    {hasApiKey ? (
                        <Chip size="small" color="success" icon={<CheckCircleIcon />} label={t`Saved on the server`} />
                    ) : (
                        <Chip size="small" icon={<KeyOffIcon />} label={t`Not added`} />
                    )}
                </Stack>
                <TextField
                    type="password"
                    label={hasApiKey ? t`New API key` : t`API key`}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    autoComplete="off"
                    fullWidth
                    size="small"
                    helperText={
                        hasApiKey
                            ? t`A key is saved. It is never shown here. Paste a new one to replace it.`
                            : t`Paste the key you created on PornhwaDB.`
                    }
                    slotProps={{ htmlInput: { spellCheck: false, autoCapitalize: 'off', autoCorrect: 'off' } }}
                />
                <Stack sx={{ flexDirection: 'row', gap: 1, flexWrap: 'wrap' }}>
                    <Button type="submit" variant="contained" disabled={isSaving || !apiKey.trim()}>
                        {t`Save`}
                    </Button>
                    <Button variant="outlined" color="error" disabled={isSaving || !hasApiKey} onClick={() => save('')}>
                        {t`Remove`}
                    </Button>
                </Stack>
                {lastResult && <ResultMessage result={lastResult} />}
            </Stack>

            {/* Duskreader: feature 12 */}
            <PornhwaDbUploadSettingsLink />

            <GallerySettings />

            <Guide />

            <Stack sx={{ gap: 0.5 }}>
                <Typography variant="h6" component="h2">
                    {t`Privacy`}
                </Typography>
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    {t`The key stays on the server. It is never shown or sent to the browser after you save it.`}
                </Typography>
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    {t`The title of every series you open is sent to pornhwadb.com to find its match.`}
                </Typography>
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    {t`Ratings, favourites and series added from "Rate and reviews" are saved to the PornhwaDB account the key belongs to, for every user of this server. Series added from here are kept private on your profile.`}
                </Typography>
            </Stack>
        </Stack>
    );
};
