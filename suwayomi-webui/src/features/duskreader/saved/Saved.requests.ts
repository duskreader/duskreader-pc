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
    ADD_DUSKREADER_CHAPTER_IMAGE,
    CREATE_DUSKREADER_BOOKMARK_TYPE,
    DELETE_DUSKREADER_CHAPTER_IMAGE,
    DELETE_DUSKREADER_BOOKMARK_TYPE,
    GET_DUSKREADER_BOOKMARK_TYPES,
    GET_DUSKREADER_SAVED,
    GET_DUSKREADER_SAVED_ENTRIES,
    REMOVE_DUSKREADER_BOOKMARKS,
    SET_DUSKREADER_BOOKMARK,
    SET_DUSKREADER_CHAPTER_NOTE,
    SET_DUSKREADER_IMAGE_EDIT,
} from '@/features/duskreader/saved/Saved.gql.ts';
import type {
    BookmarkTarget,
    CreateBookmarkTypeResult,
    DuskreaderChapterImage,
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

/** @param skip when the caller already has the data, like the Bookmarks page */
export const useSavedData = (mangaId: number, { skip = false }: { skip?: boolean } = {}) =>
    useQuery(GET_DUSKREADER_SAVED, {
        client: getClient(),
        variables: { mangaId },
        skip,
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

/** The pages that list what is saved across entries, by the names of their queries. */
const LIST_QUERIES = ['GET_DUSKREADER_SAVED_ENTRIES', 'GET_DUSKREADER_GALLERY'];

/**
 * The Bookmarks page and the gallery read their entries again. While one shows, it keeps what it shows until the new
 * answer comes, so an open dialog on it stays open; otherwise it reads them the next time it shows anyway.
 */
const forgetEntries = () => {
    const client = getClient();
    const shown = [...client.getObservableQueries('active')]
        .map((query) => query.queryName)
        .filter((name): name is string => !!name && LIST_QUERIES.includes(name));
    if (shown.length) {
        client.refetchQueries({ include: [...new Set(shown)] });
    }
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

    /** Saves the whole note of a chapter; an empty one deletes it. */
    static async setNote(mangaId: number, chapterNumber: number, text: string): Promise<void> {
        const { data } = await getClient().mutate({
            mutation: SET_DUSKREADER_CHAPTER_NOTE,
            variables: { mangaId, chapterNumber, text },
        });
        if (data) {
            storeSaved(data.setDuskreaderChapterNote.saved);
        }
        forgetEntries();
    }

    /**
     * @param page the page it was taken from, counted from 0, for an image saved in the reader
     * @param pageOffset how far down that page the middle of the image is, from 0 to 1
     */
    static async addImage(
        mangaId: number,
        chapterNumber: number,
        image: File,
        { page, pageOffset }: { page?: number | null; pageOffset?: number | null } = {},
    ): Promise<DuskreaderChapterImage> {
        const { data } = await getClient().mutate({
            mutation: ADD_DUSKREADER_CHAPTER_IMAGE,
            variables: { mangaId, chapterNumber, image, page: page ?? null, pageOffset: pageOffset ?? null },
        });
        if (!data) {
            throw new Error('SavedRequests::addImage: no data');
        }

        storeSaved(data.addDuskreaderChapterImage.saved);
        forgetEntries();
        return data.addDuskreaderChapterImage.image;
    }

    static async deleteImage(id: number): Promise<void> {
        const { data } = await getClient().mutate({ mutation: DELETE_DUSKREADER_CHAPTER_IMAGE, variables: { id } });
        if (data) {
            storeSaved(data.deleteDuskreaderChapterImage.saved);
        }
        forgetEntries();
    }

    /** Crops and flips an image; the file itself stays as it is. */
    static async setImageEdit(
        id: number,
        edit: { cropLeft: number; cropTop: number; cropRight: number; cropBottom: number; isFlipped: boolean },
    ): Promise<void> {
        const { data } = await getClient().mutate({ mutation: SET_DUSKREADER_IMAGE_EDIT, variables: { id, ...edit } });
        if (data) {
            // the images are kept by id, so the gallery shows the edit too
            storeSaved(data.setDuskreaderImageEdit.saved);
        }
        forgetEntries();
    }
}
