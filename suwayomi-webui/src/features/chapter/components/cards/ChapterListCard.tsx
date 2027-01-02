/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import Stack from '@mui/material/Stack';
import { useMemo, type ComponentProps } from 'react';
import { ChapterCard } from '@/features/chapter/components/cards/ChapterCard.tsx';

import { Chapters } from '@/features/chapter/services/Chapters.ts';
import { applyStyles } from '@/base/utils/ApplyStyles.ts';
import { MissingChaptersInfoSeparator } from '@/features/chapter/components/MissingChaptersInfoSeparator.tsx';
import { CharacterLinesRow } from '@/features/duskreader/characterlines/CharacterLinesRow.tsx'; // Duskreader
import type { CharacterLines } from '@/features/duskreader/characterlines/useCharacterLines.ts'; // Duskreader
import { DuskreaderChapterActions } from '@/features/duskreader/saved/components/DuskreaderChapterActions.tsx'; // Duskreader
import { ReaderService } from '@/features/reader/services/ReaderService.ts'; // Duskreader

type ChapterCardProps = ComponentProps<typeof ChapterCard>;

export const ChapterListCard = ({
    index,
    isSortDesc,
    chapters,
    showMissingChaptersGap = true, // Duskreader
    characterLines, // Duskreader
    ...chapterCardProps
}: Omit<ChapterCardProps, 'chapter'> & {
    index: number;
    isSortDesc: boolean;
    chapters: ChapterCardProps['chapter'][];
    /** Duskreader: off while the chapter list only shows the chapters of a PornhwaDB character */
    showMissingChaptersGap?: boolean;
    /** Duskreader: the coloured lines of the PornhwaDB characters with scenes in each chapter */
    characterLines?: CharacterLines | null;
}) => {
    const missingChaptersGap = useMemo(
        () => Chapters.getGapToPrevious(index, isSortDesc, chapters),
        [index, isSortDesc, chapters],
    );
    const areChaptersMissing = showMissingChaptersGap && missingChaptersGap > 0; // Duskreader: showMissingChaptersGap

    return (
        <Stack sx={applyStyles(!isSortDesc, { flexDirection: 'column-reverse' })}>
            {/* Duskreader: CharacterLinesRow adds the character lines next to the card and the separator */}
            <CharacterLinesRow
                lines={characterLines}
                segments={characterLines?.getChapterSegments(chapters[index].id)}
                topInset={8}
                chapterNumber={chapters[index].chapterNumber}
                onOpenChapter={() => ReaderService.openReader(chapters[index], true)}
            >
                <ChapterCard
                    {...chapterCardProps}
                    chapter={chapters[index]}
                    duskreaderActions={<DuskreaderChapterActions chapter={chapters[index]} />} // Duskreader
                />
            </CharacterLinesRow>
            {areChaptersMissing && (
                <CharacterLinesRow lines={characterLines} segments={characterLines?.getGapSegments(chapters[index].id)}>
                    <MissingChaptersInfoSeparator missingChaptersGap={missingChaptersGap} />
                </CharacterLinesRow>
            )}
        </Stack>
    );
};
