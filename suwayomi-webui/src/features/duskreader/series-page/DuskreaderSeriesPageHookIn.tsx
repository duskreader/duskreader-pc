/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// The one place the series page shows the pc-features components until the new series page layout gives them their
// own tabs: MangaDetails.tsx renders this below the PornhwaDB section. It shows nothing until the entry is matched
// with a PornhwaDB series. Each component here needs only the manga id, so it can move to a tab as it is.

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { useId, useState } from 'react';
import { useLingui } from '@lingui/react/macro';
import { usePornhwaDbMatch } from '@/features/duskreader/series-page/usePornhwaDbMatch.ts';
// feature 8
import { DuskreaderSimilarPanel } from '@/features/duskreader/similar/components/DuskreaderSimilarPanel.tsx';
// feature 9
import { DuskreaderOpinionButton } from '@/features/duskreader/opinion/components/DuskreaderOpinionButton.tsx';

export const DuskreaderSeriesPageHookIn = ({ mangaId }: { mangaId: number }) => {
    const { t } = useLingui();
    const match = usePornhwaDbMatch(mangaId);
    const similarId = useId();
    // Feature 8: the similar series load when first shown, then stay while the page is open
    const [isSimilarShown, setIsSimilarShown] = useState(false);
    const [hasShownSimilar, setHasShownSimilar] = useState(false);

    if (!match) {
        return null;
    }

    return (
        <Stack sx={{ gap: 1, minWidth: 0 }}>
            <Stack sx={{ flexDirection: 'row', flexWrap: 'wrap', gap: 1 }}>
                {/* Feature 9 */}
                <DuskreaderOpinionButton mangaId={mangaId} />
                {/* Feature 8 */}
                <Button
                    size="small"
                    variant="outlined"
                    startIcon={isSimilarShown ? <ExpandLessIcon /> : <ExpandMoreIcon />}
                    aria-expanded={isSimilarShown}
                    aria-controls={similarId}
                    onClick={() => {
                        setIsSimilarShown(!isSimilarShown);
                        setHasShownSimilar(true);
                    }}
                >
                    {t`Similar series`}
                </Button>
            </Stack>
            {/* Feature 8 */}
            <Box id={similarId} role="region" aria-label={t`Similar series`} hidden={!isSimilarShown}>
                {hasShownSimilar && <DuskreaderSimilarPanel mangaId={mangaId} />}
            </Box>
        </Stack>
    );
};
