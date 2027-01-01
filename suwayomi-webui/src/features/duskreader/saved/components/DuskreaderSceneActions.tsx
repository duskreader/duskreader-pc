/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { useLingui } from '@lingui/react/macro';
import { getBookmarkTypeIds, normalizeChapterNumber } from '@/features/duskreader/saved/Bookmarks.logic.ts';
import { useSavedData } from '@/features/duskreader/saved/Saved.requests.ts';
import { BookmarkControl } from '@/features/duskreader/saved/components/BookmarkControl.tsx';
import { formatSceneChapters, isSingleChapterScene } from '@/features/pornhwadb/PornhwaDb.logic.ts';
import type { PornhwaDbScene } from '@/features/pornhwadb/PornhwaDb.types.ts';

/** Duskreader's buttons on a scene of the series page: for now, the bookmark. A scene is kept by the chapter it starts in. */
export const DuskreaderSceneActions = ({ mangaId, scene }: { mangaId: number; scene: PornhwaDbScene }) => {
    const { t } = useLingui();
    const { data } = useSavedData(mangaId);
    const target = { mangaId, chapterNumber: normalizeChapterNumber(scene.chapterStart), sceneId: scene.id };
    const chapters = formatSceneChapters(scene);

    return (
        <BookmarkControl
            target={target}
            typeIds={getBookmarkTypeIds(data?.duskreaderSaved.bookmarks ?? [], target)}
            label={
                isSingleChapterScene(scene) ? t`the scene in chapter ${chapters}` : t`the scene in chapters ${chapters}`
            }
        />
    );
};
