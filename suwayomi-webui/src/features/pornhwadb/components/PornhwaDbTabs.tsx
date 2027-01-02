/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import type { ReactNode } from 'react';
import { useEffect, useId, useState } from 'react';
import { useElementSize } from '@mantine/hooks';
import { useLingui } from '@lingui/react/macro';
import { MediaQuery } from '@/base/utils/MediaQuery.tsx';
import { TabsMenu } from '@/base/components/tabs/TabsMenu.tsx';
import { useNavBarContext } from '@/features/navigation-bar/NavbarContext.tsx';
import type { MangaIdInfo, MangaTitleInfo } from '@/features/manga/Manga.types.ts';
import type { GqlMetaHolder } from '@/features/metadata/Metadata.types.ts';
import { SeriesImages } from '@/features/duskreader/gallery/components/SeriesImages.tsx';
import { DuskreaderSimilarPanel } from '@/features/duskreader/similar/components/DuskreaderSimilarPanel.tsx';
import { usePornhwaDbSeries } from '@/features/pornhwadb/PornhwaDb.requests.ts';
import { usePornhwaDbCharacterFilter } from '@/features/pornhwadb/PornhwaDbCharacterFilter.ts';
import { PornhwaDbGallery } from '@/features/pornhwadb/components/PornhwaDbGallery.tsx';
import { PornhwaDbScenes } from '@/features/pornhwadb/components/PornhwaDbScenes.tsx';

type SeriesTab = 'chapters' | 'scenes' | 'gallery' | 'similar' | 'images';

/** The chapter list and what else there is of a series in tabs, in the same order as on Android. */
export const PornhwaDbTabs = ({
    manga,
    children,
}: {
    manga: MangaIdInfo & MangaTitleInfo & GqlMetaHolder;
    /** The chapter list, which has to leave room for the tabs */
    children: (tabsHeight: number) => ReactNode;
}) => {
    const { t } = useLingui();
    const id = useId();
    const { appBarHeight } = useNavBarContext();
    const { ref: tabsRef, height: tabsHeight } = useElementSize();
    const [selectedTab, setSelectedTab] = useState<SeriesTab>('chapters');

    const { data } = usePornhwaDbSeries(manga.id);
    const payload = data?.pornhwaDbSeries;
    const details = payload?.details;
    const galleryUrl = details?.galleryUrl;
    const sceneCount = details?.scenes.length;
    const tabs: { value: SeriesTab; label: string; isShown: boolean }[] = [
        { value: 'chapters', label: t`Chapters`, isShown: true },
        {
            value: 'scenes',
            label: sceneCount === undefined ? t`Scenes` : t`Scenes (${sceneCount})`,
            isShown: payload?.status !== 'NO_API_KEY',
        },
        { value: 'gallery', label: t`Gallery`, isShown: !!galleryUrl },
        { value: 'similar', label: t`Similar`, isShown: !!details },
        { value: 'images', label: t`Images`, isShown: true },
    ];
    const shownTabs = tabs.filter(({ isShown }) => isShown);
    const tab = shownTabs.some(({ value }) => value === selectedTab) ? selectedTab : 'chapters';
    const isNarrow = MediaQuery.useIsBelowWidth('sm');

    // a character picked next to the tabs filters the chapters, so show them
    const characterId = usePornhwaDbCharacterFilter(manga.id)?.characterId;
    useEffect(() => setSelectedTab('chapters'), [characterId]);

    // the gallery page starts to load when its tab is opened, and then stays loaded behind the other tabs
    const [openedGalleryUrl, setOpenedGalleryUrl] = useState<string>();
    useEffect(() => {
        if (tab === 'gallery' && galleryUrl) {
            setOpenedGalleryUrl(galleryUrl);
        }
    }, [tab, galleryUrl]);

    return (
        <Stack sx={{ flexBasis: { md: '60%' }, flexGrow: 1, minWidth: 0 }}>
            <Box ref={tabsRef}>
                <TabsMenu
                    variant={isNarrow ? 'scrollable' : 'fullWidth'}
                    value={tab}
                    onChange={(_, newTab) => setSelectedTab(newTab)}
                >
                    {shownTabs.map(({ value, label }) => (
                        <Tab
                            key={value}
                            value={value}
                            id={`${id}-${value}`}
                            aria-controls={`${id}-panel`}
                            sx={{ textTransform: 'none' }}
                            label={label}
                        />
                    ))}
                </TabsMenu>
            </Box>
            <Stack
                role="tabpanel"
                id={`${id}-panel`}
                aria-labelledby={`${id}-${tab}`}
                sx={{
                    flexGrow: 1,
                    // the chapter list and the gallery scroll by themselves
                    ...(tab !== 'chapters' &&
                        tab !== 'gallery' && {
                            height: { md: `calc(100dvh - ${appBarHeight + tabsHeight}px)` },
                            flexGrow: { md: 0 },
                            overflowY: { md: 'auto' },
                        }),
                }}
            >
                {tab === 'chapters' && children(tabsHeight)}
                {tab === 'scenes' && <PornhwaDbScenes manga={manga} />}
                {tab === 'similar' && (
                    <Box sx={{ p: 2 }}>
                        <DuskreaderSimilarPanel mangaId={manga.id} />
                    </Box>
                )}
                {tab === 'images' && (
                    <Box sx={{ px: 2, py: 1 }}>
                        <SeriesImages mangaId={manga.id} title={manga.title} />
                    </Box>
                )}
                {galleryUrl && openedGalleryUrl === galleryUrl && (
                    <Box sx={{ display: tab === 'gallery' ? undefined : 'none' }}>
                        <PornhwaDbGallery
                            key={galleryUrl}
                            url={galleryUrl}
                            height={`calc(100dvh - ${appBarHeight + tabsHeight}px)`}
                        />
                    </Box>
                )}
            </Stack>
        </Stack>
    );
};
