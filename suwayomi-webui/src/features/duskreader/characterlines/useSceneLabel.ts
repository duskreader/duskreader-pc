/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { useLingui } from '@lingui/react/macro';
import { formatSceneChapters, isSingleChapterScene } from '@/features/pornhwadb/PornhwaDb.logic.ts';
import type { PornhwaDbScene } from '@/features/pornhwadb/PornhwaDb.types.ts';

/** Names a scene by its chapters, like "Chapters 3–5". */
export const useSceneLabel = () => {
    const { t } = useLingui();

    return (scene: PornhwaDbScene) => {
        const chapters = formatSceneChapters(scene);
        return isSingleChapterScene(scene) ? t`Chapter ${chapters}` : t`Chapters ${chapters}`;
    };
};
