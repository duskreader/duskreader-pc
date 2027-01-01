/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Feature 9: "Rate and reviews" on the series page: the user's rating and favourite on PornhwaDB, and what others
// wrote about the series.
//
// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (eu.kanade.presentation.manga.components.SeriesOpinionSheet, eu.kanade.tachiyomi.ui.manga.SeriesOpinionViewModel).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import Link from '@mui/material/Link';
import Rating from '@mui/material/Rating';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import FavoriteIcon from '@mui/icons-material/Favorite';
import FavoriteBorderIcon from '@mui/icons-material/FavoriteBorder';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useLingui } from '@lingui/react/macro';
import { CustomTooltip } from '@/base/components/CustomTooltip.tsx';
import { dateFormatter } from '@/base/utils/DateHelper.ts';
import { MediaQuery } from '@/base/utils/MediaQuery.tsx';
import { getErrorMessage } from '@/lib/HelperFunctions.ts';
import { shortenErrorMessage } from '@/features/pornhwadb/PornhwaDb.logic.ts';
import type { PornhwaDbRequestStatus } from '@/features/duskreader/pornhwadb-status/RequestStatus.logic.ts';
import {
    PornhwaDbRequestStatusMessage,
    usePornhwaDbRequestStatusText,
} from '@/features/duskreader/pornhwadb-status/PornhwaDbRequestStatusMessage.tsx';
import { PornhwaDbOpinionRequests } from '@/features/duskreader/opinion/Opinion.requests.ts';
import type { Opinion, PornhwaDbLibraryStatus, ReviewsState } from '@/features/duskreader/opinion/Opinion.logic.ts';
import {
    ADDABLE_LIBRARY_STATUSES,
    addReviewsPage,
    applyLibraryResult,
    applyRatingResult,
    emptyReviewsState,
    formatRating,
    getRatingNote,
    getReviewTime,
    isValidRating,
    MAX_RATING,
    previewFavorite,
    previewRating,
    RATING_SEND_DELAY_MS,
    RATING_STEP,
    toOpinion,
} from '@/features/duskreader/opinion/Opinion.logic.ts';
import type { PornhwaDbReview } from '@/features/duskreader/opinion/Opinion.types.ts';

/** Why something couldn't be loaded or sent: a status from the server, or an error of the request itself. */
type Problem = { status: PornhwaDbRequestStatus; missingPermission?: string | null } | { message: string };

const ProblemMessage = ({
    problem,
    onRetry,
    role,
}: {
    problem: Problem;
    onRetry?: () => void;
    role: 'status' | 'alert';
}) => {
    const { t } = useLingui();

    if ('status' in problem) {
        return (
            <PornhwaDbRequestStatusMessage
                status={problem.status}
                missingPermission={problem.missingPermission}
                onRetry={onRetry}
                role={role}
            />
        );
    }

    const { message } = problem;
    return (
        <Stack role={role} sx={{ gap: 1, alignItems: 'flex-start' }}>
            <Typography
                variant="body2"
                sx={{ color: role === 'alert' ? 'error.main' : 'text.secondary', overflowWrap: 'anywhere' }}
            >
                {t`Something went wrong: ${message}`}
            </Typography>
            {onRetry && (
                <Button size="small" variant="outlined" onClick={onRetry}>
                    {t`Retry`}
                </Button>
            )}
        </Stack>
    );
};

const Loading = ({ label }: { label: string }) => (
    <Stack sx={{ alignItems: 'center', py: 2 }}>
        <CircularProgress size={32} aria-label={label} />
    </Stack>
);

const useLibraryStatusLabel = () => {
    const { t } = useLingui();

    return (status: (typeof ADDABLE_LIBRARY_STATUSES)[number]): string => {
        switch (status) {
            case 'READING':
                return t`Reading`;
            case 'COMPLETED':
                return t`Completed`;
            case 'PLAN_TO_READ':
            default:
                return t`Plan to read`;
        }
    };
};

const AddToLibrary = ({ enabled, onAdd }: { enabled: boolean; onAdd: (status: PornhwaDbLibraryStatus) => void }) => {
    const { t } = useLingui();
    const getLabel = useLibraryStatusLabel();

    return (
        <Stack sx={{ gap: 1.5 }}>
            <Typography variant="body2">
                {t`Only series in your PornhwaDB library can be rated. Add this one as:`}
            </Typography>
            <Stack sx={{ flexDirection: 'row', flexWrap: 'wrap', gap: 1 }}>
                {ADDABLE_LIBRARY_STATUSES.map((status) => (
                    <Button key={status} variant="outlined" disabled={!enabled} onClick={() => onAdd(status)}>
                        {getLabel(status)}
                    </Button>
                ))}
            </Stack>
        </Stack>
    );
};

const YourOpinion = ({
    opinion,
    enabled,
    onRate,
    onRemoveRating,
    onFavoriteChange,
}: {
    opinion: Opinion;
    enabled: boolean;
    onRate: (value: number) => void;
    onRemoveRating: () => void;
    onFavoriteChange: (isFavorite: boolean) => void;
}) => {
    const { t } = useLingui();
    const labelId = useId();
    const { rating } = opinion;
    const note = getRatingNote(opinion);
    const favoriteLabel = t`Favourite on PornhwaDB`;

    return (
        <Stack sx={{ gap: 1 }}>
            <Stack sx={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 1.5 }}>
                <Typography id={labelId} variant="subtitle2" component="span" sx={{ width: '100%' }}>
                    {t`Your rating`}
                </Typography>
                {/* MUI's stars are radio buttons, one for each half star, which arrow keys move through */}
                <Stack role="radiogroup" aria-labelledby={labelId}>
                    <Rating
                        name="pornhwadb-your-rating"
                        value={rating}
                        precision={RATING_STEP}
                        max={MAX_RATING}
                        size="large"
                        disabled={!enabled}
                        getLabelText={(value) => formatRating(value)}
                        emptyLabelText={t`Not rated`}
                        // MUI gives null when the rating shown is picked again; removing it has its own button
                        onChange={(_, value) => {
                            if (value !== null && isValidRating(value)) {
                                onRate(value);
                            }
                        }}
                    />
                </Stack>
                {/* an output, so a screen reader says the new rating */}
                <Typography
                    variant="subtitle1"
                    component="output"
                    aria-live="polite"
                    sx={{ flexGrow: 1, minWidth: '4em' }}
                >
                    {rating === null ? t`Not rated` : formatRating(rating)}
                </Typography>
                <CustomTooltip title={favoriteLabel}>
                    <IconButton
                        aria-label={favoriteLabel}
                        aria-pressed={opinion.isFavorite}
                        disabled={!enabled}
                        onClick={() => onFavoriteChange(!opinion.isFavorite)}
                        color={opinion.isFavorite ? 'error' : 'default'}
                    >
                        {opinion.isFavorite ? <FavoriteIcon /> : <FavoriteBorderIcon />}
                    </IconButton>
                </CustomTooltip>
            </Stack>
            {note && (
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                    {note === 'hint'
                        ? t`Pick a star to rate the series, or the left half of a star for half a star. Ratings and favourites are saved to the PornhwaDB account of the API key.`
                        : t`A moderator has to accept this rating before it counts.`}
                </Typography>
            )}
            {rating !== null && (
                <Button
                    variant="outlined"
                    size="small"
                    disabled={!enabled}
                    onClick={onRemoveRating}
                    sx={{ alignSelf: 'flex-start' }}
                >
                    {t`Remove rating`}
                </Button>
            )}
        </Stack>
    );
};

const Review = ({ review }: { review: PornhwaDbReview }) => {
    const { t } = useLingui();
    const time = getReviewTime(review.createdAt);
    const name = review.userName ?? t`Anonymous`;

    return (
        <Stack component="article" aria-label={t`Review by ${name}`} sx={{ gap: 0.5, py: 1.5 }}>
            <Stack sx={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 1 }}>
                <Typography variant="subtitle2" component="h4" sx={{ overflowWrap: 'anywhere' }}>
                    {name}
                </Typography>
                {review.userRating !== null && review.userRating !== undefined && (
                    <Rating
                        value={review.userRating}
                        precision={RATING_STEP}
                        max={MAX_RATING}
                        size="small"
                        readOnly
                        getLabelText={(value) => formatRating(value)}
                    />
                )}
            </Stack>
            <Typography variant="body2" sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>
                {review.text}
            </Typography>
            {time !== null && (
                <Typography
                    variant="caption"
                    component="time"
                    dateTime={review.createdAt}
                    sx={{ color: 'text.secondary' }}
                >
                    {dateFormatter.format(time)}
                </Typography>
            )}
        </Stack>
    );
};

export const PornhwaDbOpinionDialog = ({
    open,
    mangaId,
    seriesTitle,
    seriesUrl,
    onClose,
}: {
    open: boolean;
    mangaId: number;
    seriesTitle: string;
    /** The series page on the website, where reviews are written */
    seriesUrl: string;
    onClose: () => void;
}) => {
    const { t } = useLingui();
    const titleId = useId();
    const opinionHeadingId = useId();
    const reviewsHeadingId = useId();
    const isMobileWidth = MediaQuery.useIsMobileWidth();
    const getStatusText = usePornhwaDbRequestStatusText();

    // the opinion as shown, the last one PornhwaDB confirmed, and whether the user may change it
    const [opinion, setOpinion] = useState<Opinion | null>(null);
    const confirmedRef = useRef<Opinion | null>(null);
    const [canChange, setCanChange] = useState(false);
    const [opinionProblem, setOpinionProblem] = useState<Problem | null>(null);
    const [isSending, setIsSending] = useState(false);
    // also a ref, since a rating is sent from a timer that holds an older render's values
    const isSendingRef = useRef(false);
    const [sendProblem, setSendProblem] = useState<Problem | null>(null);
    const ratingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const loadNumberRef = useRef(0);

    const [reviews, setReviews] = useState<ReviewsState<PornhwaDbReview>>(emptyReviewsState);
    const [isLoadingReviews, setIsLoadingReviews] = useState(false);
    const [reviewsProblem, setReviewsProblem] = useState<Problem | null>(null);
    const isLoadingReviewsRef = useRef(false);

    /** The user can also change it on the website, so it's read every time the dialog opens. */
    const loadOpinion = useCallback(async () => {
        loadNumberRef.current += 1;
        const loadNumber = loadNumberRef.current;
        setOpinion(null);
        confirmedRef.current = null;
        setOpinionProblem(null);
        setSendProblem(null);
        try {
            const payload = await PornhwaDbOpinionRequests.getOpinion(mangaId);
            if (loadNumber !== loadNumberRef.current) {
                return;
            }
            setCanChange(payload.canChange);
            if (payload.status !== 'OK') {
                setOpinionProblem({ status: payload.status, missingPermission: payload.missingPermission });
                return;
            }
            const loaded = toOpinion(payload);
            confirmedRef.current = loaded;
            setOpinion(loaded);
        } catch (e) {
            if (loadNumber === loadNumberRef.current) {
                setOpinionProblem({ message: shortenErrorMessage(getErrorMessage(e)) });
            }
        }
    }, [mangaId]);

    const loadReviews = useCallback(async () => {
        if (isLoadingReviewsRef.current || !reviews.hasMore) {
            return;
        }
        isLoadingReviewsRef.current = true;
        setIsLoadingReviews(true);
        setReviewsProblem(null);
        const page = reviews.pagesRead + 1;
        try {
            const payload = await PornhwaDbOpinionRequests.getReviews(mangaId, page);
            if (payload.status === 'OK') {
                setReviews((state) => addReviewsPage(state, payload));
            } else {
                setReviewsProblem({ status: payload.status });
            }
        } catch (e) {
            setReviewsProblem({ message: shortenErrorMessage(getErrorMessage(e)) });
        } finally {
            isLoadingReviewsRef.current = false;
            setIsLoadingReviews(false);
        }
    }, [mangaId, reviews.hasMore, reviews.pagesRead]);

    useEffect(() => {
        if (!open) {
            return;
        }
        loadOpinion();
        if (!reviews.pagesRead) {
            loadReviews();
        }
        // only when the dialog opens
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, mangaId]);

    useEffect(
        () => () => {
            if (ratingTimerRef.current) {
                clearTimeout(ratingTimerRef.current);
            }
        },
        [],
    );

    /**
     * Shows a change right away and takes it back when it can't be sent, like the Android app.
     *
     * @param preview the opinion to show until it's sent
     * @param send sends the change and returns the opinion after it, or the problem PornhwaDB gave
     */
    const change = async (
        preview: (shown: Opinion) => Opinion,
        send: (confirmed: Opinion) => Promise<Opinion | Problem>,
    ) => {
        const confirmed = confirmedRef.current;
        if (!confirmed || isSendingRef.current) {
            return;
        }
        setOpinion((shown) => (shown ? preview(shown) : shown));
        isSendingRef.current = true;
        setIsSending(true);
        setSendProblem(null);
        try {
            const result = await send(confirmed);
            if ('status' in result || 'message' in result) {
                setOpinion(confirmedRef.current);
                setSendProblem(result);
                return;
            }
            confirmedRef.current = result;
            setOpinion(result);
        } catch (e) {
            setOpinion(confirmedRef.current);
            setSendProblem({ message: shortenErrorMessage(getErrorMessage(e)) });
        } finally {
            isSendingRef.current = false;
            setIsSending(false);
        }
    };

    const sendRating = (value: number | null) =>
        change(
            (shown) => previewRating(shown, value),
            async (confirmed) => {
                const result = await PornhwaDbOpinionRequests.rate(mangaId, value);
                if (result.status !== 'OK') {
                    return { status: result.status, missingPermission: result.missingPermission };
                }
                return applyRatingResult(confirmed, result);
            },
        );

    /** Shows the stars picked right away and sends the rating once they stay put for a moment. */
    const rate = (value: number) => {
        setOpinion((shown) => (shown ? previewRating(shown, value) : shown));
        if (ratingTimerRef.current) {
            clearTimeout(ratingTimerRef.current);
        }
        ratingTimerRef.current = setTimeout(() => {
            ratingTimerRef.current = null;
            sendRating(value);
        }, RATING_SEND_DELAY_MS);
    };

    const removeRating = () => {
        if (ratingTimerRef.current) {
            clearTimeout(ratingTimerRef.current);
            ratingTimerRef.current = null;
        }
        sendRating(null);
    };

    const setFavorite = (isFavorite: boolean) =>
        change(
            (shown) => previewFavorite(shown, isFavorite),
            async (confirmed) => {
                const result = await PornhwaDbOpinionRequests.setFavorite(mangaId, isFavorite);
                if (result.status !== 'OK') {
                    return { status: result.status, missingPermission: result.missingPermission };
                }
                return previewFavorite(confirmed, result.isFavorite ?? isFavorite);
            },
        );

    const addToLibrary = (status: PornhwaDbLibraryStatus) =>
        change(
            (shown) => shown,
            async (confirmed) => {
                const result = await PornhwaDbOpinionRequests.addToLibrary(mangaId, status);
                if (result.status !== 'OK') {
                    return { status: result.status, missingPermission: result.missingPermission };
                }
                return applyLibraryResult(confirmed, result.libraryStatus);
            },
        );

    const close = () => {
        // a rating still waiting to be sent is sent now rather than lost
        if (ratingTimerRef.current && opinion?.rating) {
            clearTimeout(ratingTimerRef.current);
            ratingTimerRef.current = null;
            sendRating(opinion.rating);
        }
        onClose();
    };

    const isEnabled = canChange && !isSending;

    let opinionContent;
    if (opinionProblem) {
        opinionContent = <ProblemMessage problem={opinionProblem} onRetry={loadOpinion} role="status" />;
    } else if (!opinion) {
        opinionContent = <Loading label={t`Loading your rating`} />;
    } else if (!opinion.isInLibrary) {
        opinionContent = <AddToLibrary enabled={isEnabled} onAdd={addToLibrary} />;
    } else {
        opinionContent = (
            <YourOpinion
                opinion={opinion}
                enabled={isEnabled}
                onRate={rate}
                onRemoveRating={removeRating}
                onFavoriteChange={setFavorite}
            />
        );
    }

    let reviewsStatus = null;
    if (reviewsProblem) {
        reviewsStatus = <ProblemMessage problem={reviewsProblem} onRetry={loadReviews} role="status" />;
    } else if (isLoadingReviews) {
        reviewsStatus = <Loading label={t`Loading reviews`} />;
    } else if (!reviews.reviews.length && !reviews.hasMore) {
        reviewsStatus = (
            <Typography role="status" variant="body2" sx={{ color: 'text.secondary', py: 1 }}>
                {t`No reviews yet.`}
            </Typography>
        );
    } else if (reviews.hasMore && reviews.pagesRead > 0) {
        reviewsStatus = (
            <Button size="small" onClick={loadReviews} sx={{ alignSelf: 'flex-start' }}>
                {t`Show more reviews`}
            </Button>
        );
    }

    return (
        <Dialog
            open={open}
            onClose={close}
            fullWidth
            maxWidth="sm"
            fullScreen={isMobileWidth}
            scroll="paper"
            aria-labelledby={titleId}
        >
            <DialogTitle id={titleId} sx={{ pb: 0.5 }}>
                {t`Rate and reviews`}
                <Typography
                    variant="body2"
                    component="span"
                    sx={{ display: 'block', color: 'text.secondary', overflowWrap: 'anywhere' }}
                >
                    {seriesTitle}
                </Typography>
            </DialogTitle>
            <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <Stack component="section" aria-labelledby={opinionHeadingId} sx={{ gap: 1.5 }}>
                    <Typography id={opinionHeadingId} variant="h6" component="h3">
                        {t`Your opinion`}
                    </Typography>
                    {opinionContent}
                    {opinion && !canChange && (
                        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                            {t`Only users who can change the settings can rate, because ratings go to the PornhwaDB account of the server's API key.`}
                        </Typography>
                    )}
                    {isSending && <CircularProgress size={20} aria-label={t`Saving`} />}
                    {sendProblem && (
                        <Alert severity="error" role="alert">
                            {'status' in sendProblem
                                ? getStatusText(sendProblem.status, sendProblem.missingPermission)
                                : t`Could not save it: ${sendProblem.message}`}
                        </Alert>
                    )}
                </Stack>
                <Divider />
                <Stack component="section" aria-labelledby={reviewsHeadingId} sx={{ gap: 0.5 }}>
                    <Stack sx={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
                        <Typography id={reviewsHeadingId} variant="h6" component="h3" sx={{ flexGrow: 1 }}>
                            {t`Reviews`}
                        </Typography>
                        {/* reviews can only be written there */}
                        <Link
                            href={seriesUrl}
                            target="_blank"
                            rel="noreferrer"
                            variant="body2"
                            sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}
                        >
                            {t`Write on the website`}
                            <OpenInNewIcon sx={{ fontSize: 'inherit' }} titleAccess={t`opens in a new tab`} />
                        </Link>
                    </Stack>
                    <Stack divider={<Divider flexItem />}>
                        {reviews.reviews.map((review) => (
                            <Review key={review.id} review={review} />
                        ))}
                    </Stack>
                    {reviewsStatus}
                </Stack>
            </DialogContent>
            <DialogActions>
                <Button onClick={close}>{t`Close`}</Button>
            </DialogActions>
        </Dialog>
    );
};
