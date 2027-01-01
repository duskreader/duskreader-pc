/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Hand-written GraphQL documents for collections, kept out of src/lib/graphql like those of the bookmarks. Every
// change answers with all the user's collections, which replace the stored list.

import gql from 'graphql-tag';
import type { TypedDocumentNode } from '@apollo/client/core';
import type {
    CollectionNameResult,
    DuskreaderCollection,
} from '@/features/duskreader/collections/Collections.types.ts';
import type { BookmarkTarget, DuskreaderBookmark } from '@/features/duskreader/saved/Saved.types.ts';

const COLLECTION_FIELDS = gql`
    fragment DUSKREADER_COLLECTION_FIELDS on DuskreaderCollection {
        id
        name
        items {
            mangaId
            chapterNumber
            sceneId
        }
    }
`;

type Collections = { collections: DuskreaderCollection[] };

/** The bookmarks of an entry after targets were added, which may have bookmarked them. */
export type SavedBookmarks = { mangaId: number; bookmarks: DuskreaderBookmark[] };

export const GET_DUSKREADER_COLLECTIONS: TypedDocumentNode<
    { duskreaderCollections: DuskreaderCollection[] },
    Record<string, never>
> = gql`
    ${COLLECTION_FIELDS}

    query GET_DUSKREADER_COLLECTIONS {
        duskreaderCollections {
            ...DUSKREADER_COLLECTION_FIELDS
        }
    }
`;

export const CREATE_DUSKREADER_COLLECTION: TypedDocumentNode<
    {
        createDuskreaderCollection: Collections & {
            result: CollectionNameResult;
            collection?: DuskreaderCollection | null;
            saved: SavedBookmarks[];
        };
    },
    { name: string; targets?: BookmarkTarget[] }
> = gql`
    ${COLLECTION_FIELDS}

    mutation CREATE_DUSKREADER_COLLECTION($name: String!, $targets: [DuskreaderBookmarkTargetInput!]) {
        createDuskreaderCollection(input: { name: $name, targets: $targets }) {
            result
            collection {
                ...DUSKREADER_COLLECTION_FIELDS
            }
            collections {
                ...DUSKREADER_COLLECTION_FIELDS
            }
            saved {
                mangaId
                bookmarks {
                    mangaId
                    chapterNumber
                    sceneId
                    typeIds
                }
            }
        }
    }
`;

export const RENAME_DUSKREADER_COLLECTION: TypedDocumentNode<
    { renameDuskreaderCollection: Collections & { result: CollectionNameResult } },
    { id: number; name: string }
> = gql`
    ${COLLECTION_FIELDS}

    mutation RENAME_DUSKREADER_COLLECTION($id: Int!, $name: String!) {
        renameDuskreaderCollection(input: { id: $id, name: $name }) {
            result
            collections {
                ...DUSKREADER_COLLECTION_FIELDS
            }
        }
    }
`;

export const DELETE_DUSKREADER_COLLECTION: TypedDocumentNode<
    { deleteDuskreaderCollection: Collections & { deleted: boolean } },
    { id: number }
> = gql`
    ${COLLECTION_FIELDS}

    mutation DELETE_DUSKREADER_COLLECTION($id: Int!) {
        deleteDuskreaderCollection(input: { id: $id }) {
            deleted
            collections {
                ...DUSKREADER_COLLECTION_FIELDS
            }
        }
    }
`;

export const REORDER_DUSKREADER_COLLECTIONS: TypedDocumentNode<
    { reorderDuskreaderCollections: Collections },
    { ids: number[] }
> = gql`
    ${COLLECTION_FIELDS}

    mutation REORDER_DUSKREADER_COLLECTIONS($ids: [Int!]!) {
        reorderDuskreaderCollections(input: { ids: $ids }) {
            collections {
                ...DUSKREADER_COLLECTION_FIELDS
            }
        }
    }
`;

export const ADD_TO_DUSKREADER_COLLECTION: TypedDocumentNode<
    { addToDuskreaderCollection: Collections & { added: boolean; saved: SavedBookmarks[] } },
    { id: number; targets: BookmarkTarget[] }
> = gql`
    ${COLLECTION_FIELDS}

    mutation ADD_TO_DUSKREADER_COLLECTION($id: Int!, $targets: [DuskreaderBookmarkTargetInput!]!) {
        addToDuskreaderCollection(input: { id: $id, targets: $targets }) {
            added
            collections {
                ...DUSKREADER_COLLECTION_FIELDS
            }
            saved {
                mangaId
                bookmarks {
                    mangaId
                    chapterNumber
                    sceneId
                    typeIds
                }
            }
        }
    }
`;

export const REMOVE_FROM_DUSKREADER_COLLECTION: TypedDocumentNode<
    { removeFromDuskreaderCollection: Collections },
    { id: number; targets: BookmarkTarget[] }
> = gql`
    ${COLLECTION_FIELDS}

    mutation REMOVE_FROM_DUSKREADER_COLLECTION($id: Int!, $targets: [DuskreaderBookmarkTargetInput!]!) {
        removeFromDuskreaderCollection(input: { id: $id, targets: $targets }) {
            collections {
                ...DUSKREADER_COLLECTION_FIELDS
            }
        }
    }
`;

export const REORDER_DUSKREADER_COLLECTION_ITEMS: TypedDocumentNode<
    { reorderDuskreaderCollectionItems: Collections },
    { id: number; targets: BookmarkTarget[] }
> = gql`
    ${COLLECTION_FIELDS}

    mutation REORDER_DUSKREADER_COLLECTION_ITEMS($id: Int!, $targets: [DuskreaderBookmarkTargetInput!]!) {
        reorderDuskreaderCollectionItems(input: { id: $id, targets: $targets }) {
            collections {
                ...DUSKREADER_COLLECTION_FIELDS
            }
        }
    }
`;
