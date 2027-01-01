/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import FilterAltIcon from '@mui/icons-material/FilterAlt';
import { plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import {
    PornhwaDbCharacterFilter,
    usePornhwaDbCharacterFilter,
} from '@/features/pornhwadb/PornhwaDbCharacterFilter.ts';

/** Shown above the chapter list while it only shows the chapters of the character picked on the series page. */
export const PornhwaDbChapterFilterBanner = ({ mangaId, chapterCount }: { mangaId: number; chapterCount: number }) => {
    const { t } = useLingui();
    const filter = usePornhwaDbCharacterFilter(mangaId);

    if (!filter) {
        return null;
    }

    const { name } = filter;

    return (
        <Stack
            role="status"
            sx={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 1, rowGap: 0.5, mt: 0.5 }}
        >
            <FilterAltIcon fontSize="small" color="primary" aria-hidden />
            <Typography variant="body2" sx={{ overflowWrap: 'anywhere', minWidth: 0 }}>
                {plural(chapterCount, {
                    one: `Showing # chapter with ${name}`,
                    other: `Showing # chapters with ${name}`,
                })}
            </Typography>
            <Button size="small" onClick={() => PornhwaDbCharacterFilter.clear(mangaId)}>
                {t`Show all`}
            </Button>
        </Stack>
    );
};
