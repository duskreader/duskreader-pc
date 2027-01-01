/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { useLingui } from '@lingui/react/macro';
import {
    CHAPTER_SCENE_ID,
    getBookmarkTypeIds,
    normalizeChapterNumber,
} from '@/features/duskreader/saved/Bookmarks.logic.ts';
import { useSavedData } from '@/features/duskreader/saved/Saved.requests.ts';
import { BookmarkControl } from '@/features/duskreader/saved/components/BookmarkControl.tsx';
import { MemoryButtons } from '@/features/duskreader/saved/memory/MemoryButtons.tsx';
import { formatChapter } from '@/features/pornhwadb/PornhwaDb.logic.ts';

/** Duskreader's buttons on a chapter card of the series page: images, note and bookmark. */
export const DuskreaderChapterActions = ({
    chapter,
    color,
}: {
    chapter: { id: number; mangaId: number; chapterNumber: number; isBookmarked: boolean };
    color?: string;
}) => {
    const { t } = useLingui();
    const { data } = useSavedData(chapter.mangaId);

    // without a number there is nothing to tell the chapter apart by, like in the Android app
    if (chapter.chapterNumber < 0) {
        return null;
    }

    const target = {
        mangaId: chapter.mangaId,
        chapterNumber: normalizeChapterNumber(chapter.chapterNumber),
        sceneId: CHAPTER_SCENE_ID,
    };
    const typeIds = getBookmarkTypeIds(data?.duskreaderSaved.bookmarks ?? [], target);
    const number = formatChapter(chapter.chapterNumber);

    return (
        <>
            <MemoryButtons
                mangaId={chapter.mangaId}
                label={t`chapter ${number}`}
                title={t`Chapter ${number}`}
                chapterNumbers={[target.chapterNumber]}
            />
            <BookmarkControl
                target={target}
                typeIds={typeIds}
                label={t`chapter ${number}`}
                chapterIds={[chapter.id]}
                isFlagged={chapter.isBookmarked && !typeIds.length}
                color={color}
            />
        </>
    );
};
