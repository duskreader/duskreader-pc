/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Feature 9: the "Rate and reviews" button of the series page and its dialog. Self-contained: it needs only the manga
// id, and shows nothing until the entry is matched with a PornhwaDB series.

import Button from '@mui/material/Button';
import StarBorderIcon from '@mui/icons-material/StarBorder';
import { useState } from 'react';
import { useLingui } from '@lingui/react/macro';
import { usePornhwaDbMatch } from '@/features/duskreader/series-page/usePornhwaDbMatch.ts';
import { PornhwaDbOpinionDialog } from '@/features/duskreader/opinion/components/PornhwaDbOpinionDialog.tsx';

export const DuskreaderOpinionButton = ({ mangaId }: { mangaId: number }) => {
    const { t } = useLingui();
    const match = usePornhwaDbMatch(mangaId);
    const [isOpen, setIsOpen] = useState(false);

    if (!match) {
        return null;
    }

    return (
        <>
            <Button
                size="small"
                variant="outlined"
                startIcon={<StarBorderIcon />}
                onClick={() => setIsOpen(true)}
                sx={{ alignSelf: 'flex-start' }}
            >
                {t`Rate and reviews`}
            </Button>
            {/* keyed by the series, so a new match starts with its own reviews */}
            <PornhwaDbOpinionDialog
                key={match.seriesId}
                open={isOpen}
                mangaId={mangaId}
                seriesTitle={match.title}
                seriesUrl={match.url}
                onClose={() => setIsOpen(false)}
            />
        </>
    );
};
