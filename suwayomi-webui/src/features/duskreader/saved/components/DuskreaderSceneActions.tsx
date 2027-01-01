/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { useLingui } from '@lingui/react/macro';
import Stack from '@mui/material/Stack';
import {
    getBookmarkTypeIds,
    getItemChapterNumbers,
    normalizeChapterNumber,
} from '@/features/duskreader/saved/Bookmarks.logic.ts';
import { useSavedData } from '@/features/duskreader/saved/Saved.requests.ts';
import { BookmarkControl } from '@/features/duskreader/saved/components/BookmarkControl.tsx';
import { MemoryButtons } from '@/features/duskreader/saved/memory/MemoryButtons.tsx';
import { formatSceneChapters, isSingleChapterScene } from '@/features/pornhwadb/PornhwaDb.logic.ts';
import type { PornhwaDbScene } from '@/features/pornhwadb/PornhwaDb.types.ts';

/**
 * Duskreader's buttons on a scene of the series page: images, note and bookmark. A scene is bookmarked by the chapter it
 * starts in, and shows the images and notes of all its chapters.
 *
 * @param chapters the source's chapters, or undefined while they load
 */
export const DuskreaderSceneActions = ({
    mangaId,
    scene,
    chapters: sourceChapters,
}: {
    mangaId: number;
    scene: PornhwaDbScene;
    chapters?: readonly { chapterNumber: number }[];
}) => {
    const { t } = useLingui();
    const { data } = useSavedData(mangaId);
    const target = { mangaId, chapterNumber: normalizeChapterNumber(scene.chapterStart), sceneId: scene.id };
    const chapters = formatSceneChapters(scene);

    const label = isSingleChapterScene(scene)
        ? t`the scene in chapter ${chapters}`
        : t`the scene in chapters ${chapters}`;

    return (
        <Stack sx={{ flexDirection: 'row', alignItems: 'center', flexShrink: 0 }}>
            <MemoryButtons
                mangaId={mangaId}
                label={label}
                title={isSingleChapterScene(scene) ? t`Scene in chapter ${chapters}` : t`Scene in chapters ${chapters}`}
                description={scene.description}
                chapterNumbers={getItemChapterNumbers(scene.chapterStart, scene, sourceChapters ?? [])}
            />
            <BookmarkControl
                target={target}
                typeIds={getBookmarkTypeIds(data?.duskreaderSaved.bookmarks ?? [], target)}
                label={label}
            />
        </Stack>
    );
};
