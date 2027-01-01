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
    ADD_TO_DUSKREADER_COLLECTION,
    CREATE_DUSKREADER_COLLECTION,
    DELETE_DUSKREADER_COLLECTION,
    GET_DUSKREADER_COLLECTIONS,
    REMOVE_FROM_DUSKREADER_COLLECTION,
    RENAME_DUSKREADER_COLLECTION,
    REORDER_DUSKREADER_COLLECTION_ITEMS,
    REORDER_DUSKREADER_COLLECTIONS,
} from '@/features/duskreader/collections/Collections.gql.ts';
import type { SavedBookmarks } from '@/features/duskreader/collections/Collections.gql.ts';
import type {
    CollectionNameResult,
    DuskreaderCollection,
} from '@/features/duskreader/collections/Collections.types.ts';
import { GET_DUSKREADER_SAVED, GET_DUSKREADER_SAVED_ENTRIES } from '@/features/duskreader/saved/Saved.gql.ts';
import type { BookmarkTarget } from '@/features/duskreader/saved/Saved.types.ts';

// Suwayomi's own Apollo client, so authentication and the server address work as everywhere else
const getClient = () => requestManager.graphQLClient.client;

/**
 * The user's collections. Each new screen or menu asks the server again once, because removing a bookmark elsewhere
 * takes it out of its collections on the server.
 */
export const useCollections = () =>
    useQuery(GET_DUSKREADER_COLLECTIONS, {
        client: getClient(),
        fetchPolicy: 'cache-and-network',
        nextFetchPolicy: 'cache-first',
    });

const storeCollections = (collections: DuskreaderCollection[]) => {
    getClient().writeQuery({ query: GET_DUSKREADER_COLLECTIONS, data: { duskreaderCollections: collections } });
};

const readCollections = (): DuskreaderCollection[] =>
    getClient().readQuery({ query: GET_DUSKREADER_COLLECTIONS })?.duskreaderCollections ?? [];

/** Adding to a collection can bookmark what is added; the series page and the Bookmarks page show that. */
const storeBookmarks = (saved: readonly SavedBookmarks[], chapterIds: readonly number[]) => {
    const client = getClient();
    saved.forEach(({ mangaId, bookmarks }) =>
        client.cache.updateQuery({ query: GET_DUSKREADER_SAVED, variables: { mangaId } }, (data) =>
            data ? { duskreaderSaved: { ...data.duskreaderSaved, bookmarks } } : data,
        ),
    );
    // only ever bookmarks, so Suwayomi's bookmark of these chapters is on now
    chapterIds.forEach((id) =>
        client.cache.modify({
            id: client.cache.identify({ __typename: 'ChapterType', id }),
            fields: { isBookmarked: () => true },
        }),
    );
    const isShown = [...client.getObservableQueries('active')].some(
        (query) => query.queryName === 'GET_DUSKREADER_SAVED_ENTRIES',
    );
    if (isShown) {
        client.refetchQueries({ include: [GET_DUSKREADER_SAVED_ENTRIES] });
    }
};

const toInput = ({ mangaId, chapterNumber, sceneId }: BookmarkTarget) => ({ mangaId, chapterNumber, sceneId });

export class CollectionRequests {
    /**
     * Creates a collection at the end, with [targets] in it when given; anything not bookmarked is bookmarked first.
     *
     * @param chapterIds the chapters with the numbers of chapter targets, whose Suwayomi bookmark follows
     */
    static async create(
        name: string,
        targets: BookmarkTarget[] = [],
        { chapterIds = [] }: { chapterIds?: readonly number[] } = {},
    ): Promise<CollectionNameResult> {
        const { data } = await getClient().mutate({
            mutation: CREATE_DUSKREADER_COLLECTION,
            variables: { name, targets: targets.map(toInput) },
        });
        if (!data) {
            throw new Error('CollectionRequests::create: no data');
        }
        const payload = data.createDuskreaderCollection;
        storeCollections(payload.collections);
        if (payload.result === 'DONE' && targets.length) {
            storeBookmarks(payload.saved, chapterIds);
        }
        return payload.result;
    }

    static async rename(id: number, name: string): Promise<CollectionNameResult> {
        const { data } = await getClient().mutate({ mutation: RENAME_DUSKREADER_COLLECTION, variables: { id, name } });
        if (!data) {
            throw new Error('CollectionRequests::rename: no data');
        }
        storeCollections(data.renameDuskreaderCollection.collections);
        return data.renameDuskreaderCollection.result;
    }

    static async delete(id: number): Promise<void> {
        const { data } = await getClient().mutate({ mutation: DELETE_DUSKREADER_COLLECTION, variables: { id } });
        if (data) {
            storeCollections(data.deleteDuskreaderCollection.collections);
        }
    }

    /** Puts all the collections in this order. The list shows it at once; a failure puts the old order back. */
    static async reorder(ids: number[]): Promise<void> {
        const before = readCollections();
        storeCollections(
            ids
                .map((id) => before.find((collection) => collection.id === id))
                .filter((collection): collection is DuskreaderCollection => !!collection),
        );
        try {
            const { data } = await getClient().mutate({ mutation: REORDER_DUSKREADER_COLLECTIONS, variables: { ids } });
            if (data) {
                storeCollections(data.reorderDuskreaderCollections.collections);
            }
        } catch (e) {
            storeCollections(before);
            throw e;
        }
    }

    /** @param chapterIds the chapters with the numbers of chapter targets, whose Suwayomi bookmark follows */
    static async add(
        id: number,
        targets: BookmarkTarget[],
        { chapterIds = [] }: { chapterIds?: readonly number[] } = {},
    ): Promise<void> {
        const { data } = await getClient().mutate({
            mutation: ADD_TO_DUSKREADER_COLLECTION,
            variables: { id, targets: targets.map(toInput) },
        });
        if (!data) {
            throw new Error('CollectionRequests::add: no data');
        }
        storeCollections(data.addToDuskreaderCollection.collections);
        storeBookmarks(data.addToDuskreaderCollection.saved, chapterIds);
    }

    static async remove(id: number, targets: BookmarkTarget[]): Promise<void> {
        const { data } = await getClient().mutate({
            mutation: REMOVE_FROM_DUSKREADER_COLLECTION,
            variables: { id, targets: targets.map(toInput) },
        });
        if (data) {
            storeCollections(data.removeFromDuskreaderCollection.collections);
        }
    }

    /** Puts all the items of a collection in this order. The list shows it at once; a failure puts the old order back. */
    static async reorderItems(id: number, targets: BookmarkTarget[]): Promise<void> {
        const before = readCollections();
        storeCollections(
            before.map((collection) => (collection.id === id ? { ...collection, items: targets } : collection)),
        );
        try {
            const { data } = await getClient().mutate({
                mutation: REORDER_DUSKREADER_COLLECTION_ITEMS,
                variables: { id, targets: targets.map(toInput) },
            });
            if (data) {
                storeCollections(data.reorderDuskreaderCollectionItems.collections);
            }
        } catch (e) {
            storeCollections(before);
            throw e;
        }
    }
}
