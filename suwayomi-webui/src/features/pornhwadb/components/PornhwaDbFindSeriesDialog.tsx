/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import Avatar from '@mui/material/Avatar';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemAvatar from '@mui/material/ListItemAvatar';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import SearchIcon from '@mui/icons-material/Search';
import MenuBookIcon from '@mui/icons-material/MenuBook';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLingui } from '@lingui/react/macro';
import { AppRoutes } from '@/base/AppRoute.constants.ts';
import { MediaQuery } from '@/base/utils/MediaQuery.tsx';
import { Notifications } from '@/base/notification/Notifications.ts';
import { getErrorMessage } from '@/lib/HelperFunctions.ts';
import type { PornhwaDbSearchError } from '@/features/pornhwadb/PornhwaDb.logic.ts';
import { getSearchErrorReason, shortenErrorMessage } from '@/features/pornhwadb/PornhwaDb.logic.ts';
import { PornhwaDbRequests } from '@/features/pornhwadb/PornhwaDb.requests.ts';
import type { PornhwaDbSearchResult } from '@/features/pornhwadb/PornhwaDb.types.ts';

type SearchState =
    | { kind: 'idle' }
    | { kind: 'loading' }
    | { kind: 'done'; results: PornhwaDbSearchResult[] }
    | { kind: 'error'; reason: PornhwaDbSearchError; message: string };

const SearchError = ({ reason, message }: { reason: PornhwaDbSearchError; message: string }) => {
    const { t } = useLingui();

    const needsSettings = reason === 'NO_API_KEY' || reason === 'KEY_REJECTED';
    let text: string;
    switch (reason) {
        case 'NO_API_KEY':
            text = t`Add your PornhwaDB API key in the settings first.`;
            break;
        case 'KEY_REJECTED':
            text = t`PornhwaDB rejected your API key. Check it in the settings.`;
            break;
        case 'RATE_LIMITED':
            text = t`PornhwaDB can't take more requests right now. Try again in a few minutes.`;
            break;
        case 'OFFLINE':
            text = t`PornhwaDB can't be reached. Try again later.`;
            break;
        case 'UNKNOWN':
        default:
            text = t`The search failed: ${message}`;
            break;
    }

    return (
        <Stack role="alert" sx={{ gap: 1, alignItems: 'flex-start', py: 2 }}>
            <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
                {text}
            </Typography>
            {needsSettings && (
                <Button
                    component={Link}
                    to={AppRoutes.settings.children.pornhwaDb.path}
                    variant="outlined"
                    size="small"
                >
                    {t`Open PornhwaDB settings`}
                </Button>
            )}
        </Stack>
    );
};

const SearchResultItem = ({
    result,
    disabled,
    onPick,
}: {
    result: PornhwaDbSearchResult;
    disabled: boolean;
    onPick: () => void;
}) => (
    <ListItem disablePadding>
        <ListItemButton onClick={onPick} disabled={disabled} sx={{ gap: 1.5, alignItems: 'flex-start' }}>
            <ListItemAvatar sx={{ minWidth: 0 }}>
                <Avatar
                    variant="rounded"
                    src={result.coverUrl ?? undefined}
                    alt=""
                    aria-hidden
                    slotProps={{ img: { loading: 'lazy', referrerPolicy: 'no-referrer' } }}
                    sx={{ width: 40, height: 56, bgcolor: 'action.selected', color: 'text.secondary' }}
                >
                    <MenuBookIcon />
                </Avatar>
            </ListItemAvatar>
            <ListItemText
                primary={result.title}
                secondary={result.creators.join(', ') || undefined}
                slotProps={{
                    primary: { sx: { overflowWrap: 'anywhere' } },
                    secondary: { sx: { overflowWrap: 'anywhere' } },
                }}
            />
        </ListItemButton>
    </ListItem>
);

export const PornhwaDbFindSeriesDialog = ({
    open,
    mangaId,
    mangaTitle,
    onClose,
    onLinked,
    pickSeries,
}: {
    open: boolean;
    mangaId: number;
    mangaTitle: string;
    onClose: () => void;
    onLinked?: () => void;
    /** Duskreader feature 12: does something else with the picked series instead of matching the entry with it */
    pickSeries?: (result: PornhwaDbSearchResult) => Promise<void>;
}) => {
    const { t } = useLingui();
    const titleId = useId();
    const isMobileWidth = MediaQuery.useIsMobileWidth();

    const [query, setQuery] = useState(mangaTitle);
    const [searchState, setSearchState] = useState<SearchState>({ kind: 'idle' });
    const [isLinking, setIsLinking] = useState(false);
    const latestSearchRef = useRef(0);

    const search = useCallback(async (text: string) => {
        const trimmed = text.trim();
        if (!trimmed) {
            return;
        }

        latestSearchRef.current += 1;
        const searchNumber = latestSearchRef.current;
        setSearchState({ kind: 'loading' });

        try {
            const results = await PornhwaDbRequests.search(trimmed);
            if (searchNumber === latestSearchRef.current) {
                setSearchState({ kind: 'done', results });
            }
        } catch (e) {
            if (searchNumber === latestSearchRef.current) {
                const message = getErrorMessage(e);
                setSearchState({
                    kind: 'error',
                    reason: getSearchErrorReason(message),
                    message: shortenErrorMessage(message),
                });
            }
        }
    }, []);

    // search for the series' title right away when the dialog opens
    useEffect(() => {
        if (!open) {
            return;
        }

        setQuery(mangaTitle);
        search(mangaTitle);
    }, [open, mangaTitle, search]);

    const pick = async (result: PornhwaDbSearchResult) => {
        const { title } = result;
        setIsLinking(true);
        try {
            if (pickSeries) {
                await pickSeries(result); // Duskreader: feature 12
            } else {
                const payload = await PornhwaDbRequests.linkSeries(mangaId, result.id);
                if (payload.status === 'MATCHED') {
                    Notifications.success(t`Matched with ${title}`);
                }
            }
            onLinked?.();
            onClose();
        } catch (e) {
            Notifications.error(t`Could not match the series`, getErrorMessage(e));
        } finally {
            setIsLinking(false);
        }
    };

    return (
        <Dialog
            open={open}
            onClose={onClose}
            fullWidth
            maxWidth="sm"
            fullScreen={isMobileWidth}
            scroll="paper"
            aria-labelledby={titleId}
        >
            <DialogTitle id={titleId}>{t`Find series on PornhwaDB`}</DialogTitle>
            <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', gap: 1, minHeight: 240 }}>
                <Stack
                    component="form"
                    role="search"
                    onSubmit={(e) => {
                        e.preventDefault();
                        search(query);
                    }}
                    sx={{ pt: 0.5 }}
                >
                    <TextField
                        autoFocus
                        fullWidth
                        size="small"
                        label={t`Title`}
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        slotProps={{
                            input: {
                                endAdornment: (
                                    <InputAdornment position="end">
                                        {/* not disabled while searching: a disabled button loses the focus, and */}
                                        {/* the dialog then no longer closes with Escape; a new search replaces the old */}
                                        <IconButton
                                            type="submit"
                                            edge="end"
                                            aria-label={t`Search`}
                                            disabled={!query.trim()}
                                        >
                                            <SearchIcon />
                                        </IconButton>
                                    </InputAdornment>
                                ),
                            },
                        }}
                    />
                </Stack>
                <Stack aria-live="polite" sx={{ flexGrow: 1 }}>
                    {searchState.kind === 'loading' && (
                        <Stack sx={{ alignItems: 'center', py: 3 }}>
                            <CircularProgress aria-label={t`Searching`} />
                        </Stack>
                    )}
                    {searchState.kind === 'error' && (
                        <SearchError reason={searchState.reason} message={searchState.message} />
                    )}
                    {searchState.kind === 'done' && !searchState.results.length && (
                        <Typography variant="body2" sx={{ py: 2, color: 'text.secondary' }}>
                            {t`No series found. Try a shorter title or another spelling.`}
                        </Typography>
                    )}
                    {searchState.kind === 'done' && !!searchState.results.length && (
                        <List dense={!isMobileWidth} aria-label={t`Search results`} sx={{ mx: -3 }}>
                            {searchState.results.map((result) => (
                                <SearchResultItem
                                    key={result.id}
                                    result={result}
                                    disabled={isLinking}
                                    onPick={() => pick(result)}
                                />
                            ))}
                        </List>
                    )}
                </Stack>
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}>{t`Cancel`}</Button>
            </DialogActions>
        </Dialog>
    );
};
