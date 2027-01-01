/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { useQuery } from '@apollo/client/react';
import { requestManager } from '@/lib/requests/RequestManager.ts';
import {
    CREATE_DUSKREADER_BOOKMARK_TYPE,
    DELETE_DUSKREADER_BOOKMARK_TYPE,
    GET_DUSKREADER_BOOKMARK_TYPES,
    GET_DUSKREADER_SAVED,
    GET_DUSKREADER_SAVED_ENTRIES,
    REMOVE_DUSKREADER_BOOKMARKS,
    SET_DUSKREADER_BOOKMARK,
} from '@/features/duskreader/saved/Saved.gql.ts';
import type {
    BookmarkTarget,
    CreateBookmarkTypeResult,
    DuskreaderBookmarkTypes,
    DuskreaderSavedData,
} from '@/features/duskreader/saved/Saved.types.ts';

// Suwayomi's own Apollo client, so authentication and the server address work as everywhere else
const getClient = () => requestManager.graphQLClient.client;

export const useBookmarkTypes = () =>
    useQuery(GET_DUSKREADER_BOOKMARK_TYPES, {
        client: getClient(),
        fetchPolicy: 'cache-and-network',
        nextFetchPolicy: 'cache-first',
    });

export const useSavedData = (mangaId: number) =>
    useQuery(GET_DUSKREADER_SAVED, {
        client: getClient(),
        variables: { mangaId },
        fetchPolicy: 'cache-and-network',
        nextFetchPolicy: 'cache-first',
    });

export const useSavedEntries = () =>
    useQuery(GET_DUSKREADER_SAVED_ENTRIES, {
        client: getClient(),
        fetchPolicy: 'cache-and-network',
        nextFetchPolicy: 'cache-first',
    });

const storeSaved = (saved: DuskreaderSavedData) => {
    getClient().writeQuery({
        query: GET_DUSKREADER_SAVED,
        variables: { mangaId: saved.mangaId },
        data: { duskreaderSaved: saved },
    });
};

const storeTypes = (types: DuskreaderBookmarkTypes) => {
    getClient().writeQuery({ query: GET_DUSKREADER_BOOKMARK_TYPES, data: { duskreaderBookmarkTypes: types } });
};

/** The Bookmarks page is read again the next time it shows. */
const forgetEntries = () => {
    const { cache } = getClient();
    cache.evict({ id: 'ROOT_QUERY', fieldName: 'duskreaderSavedEntries' });
    cache.gc();
};

/** Keeps Suwayomi's bookmark flag of the chapters in step, as the server changes it with the types. */
const setChapterFlags = (chapterIds: readonly number[], isBookmarked: boolean) => {
    const { cache } = getClient();
    chapterIds.forEach((id) =>
        cache.modify({
            id: cache.identify({ __typename: 'ChapterType', id }),
            fields: { isBookmarked: () => isBookmarked },
        }),
    );
};

const toInput = ({ mangaId, chapterNumber, sceneId }: BookmarkTarget) => ({ mangaId, chapterNumber, sceneId });

export class SavedRequests {
    /**
     * Gives a chapter or scene exactly these types; none removes the bookmark.
     *
     * @param chapterIds the chapters with the bookmark's number, whose Suwayomi bookmark follows when it is a chapter's
     * @param pickedTypeId a type the user just picked from the list, which a click toggles from then on
     */
    static async setBookmark(
        target: BookmarkTarget,
        typeIds: number[],
        { chapterIds = [], pickedTypeId }: { chapterIds?: readonly number[]; pickedTypeId?: number } = {},
    ): Promise<DuskreaderSavedData> {
        const { data } = await getClient().mutate({
            mutation: SET_DUSKREADER_BOOKMARK,
            variables: { target: toInput(target), typeIds, pickedTypeId },
        });
        if (!data) {
            throw new Error('SavedRequests::setBookmark: no data');
        }

        storeSaved(data.setDuskreaderBookmark.saved);
        const types = getClient().readQuery({ query: GET_DUSKREADER_BOOKMARK_TYPES })?.duskreaderBookmarkTypes;
        if (types && types.lastTypeId !== data.setDuskreaderBookmark.lastTypeId) {
            storeTypes({ ...types, lastTypeId: data.setDuskreaderBookmark.lastTypeId });
        }
        if (target.sceneId === '0') {
            setChapterFlags(chapterIds, typeIds.length > 0);
        }
        forgetEntries();

        return data.setDuskreaderBookmark.saved;
    }

    static async removeBookmarks(targets: BookmarkTarget[]): Promise<void> {
        const { data } = await getClient().mutate({
            mutation: REMOVE_DUSKREADER_BOOKMARKS,
            variables: { targets: targets.map(toInput) },
        });
        data?.removeDuskreaderBookmarks.saved.forEach(storeSaved);
        forgetEntries();
    }

    static async createType(name: string): Promise<CreateBookmarkTypeResult> {
        const { data } = await getClient().mutate({ mutation: CREATE_DUSKREADER_BOOKMARK_TYPE, variables: { name } });
        if (!data) {
            throw new Error('SavedRequests::createType: no data');
        }

        storeTypes(data.createDuskreaderBookmarkType.types);
        return data.createDuskreaderBookmarkType.result;
    }

    static async deleteType(id: number): Promise<void> {
        const { data } = await getClient().mutate({ mutation: DELETE_DUSKREADER_BOOKMARK_TYPE, variables: { id } });
        if (data) {
            storeTypes(data.deleteDuskreaderBookmarkType.types);
        }
        // bookmarks that only had this type are gone
        const { cache } = getClient();
        cache.evict({ id: 'ROOT_QUERY', fieldName: 'duskreaderSaved' });
        cache.gc();
        forgetEntries();
    }
}
