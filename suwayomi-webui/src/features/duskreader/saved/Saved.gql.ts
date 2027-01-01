/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Hand-written GraphQL documents for bookmarks, kept out of src/lib/graphql like those of src/features/pornhwadb.

import gql from 'graphql-tag';
import type { TypedDocumentNode } from '@apollo/client/core';
import type {
    BookmarkTarget,
    CreateBookmarkTypeResult,
    DuskreaderBookmarkType,
    DuskreaderBookmarkTypes,
    DuskreaderSavedData,
    DuskreaderSavedEntry,
} from '@/features/duskreader/saved/Saved.types.ts';

const SAVED_DATA_FIELDS = gql`
    fragment DUSKREADER_SAVED_DATA_FIELDS on DuskreaderSavedData {
        mangaId
        bookmarks {
            mangaId
            chapterNumber
            sceneId
            typeIds
        }
    }
`;

const BOOKMARK_TYPES_FIELDS = gql`
    fragment DUSKREADER_BOOKMARK_TYPES_FIELDS on DuskreaderBookmarkTypes {
        lastTypeId
        types {
            id
            name
            isFavorite
        }
    }
`;

export const GET_DUSKREADER_BOOKMARK_TYPES: TypedDocumentNode<
    { duskreaderBookmarkTypes: DuskreaderBookmarkTypes },
    Record<string, never>
> = gql`
    ${BOOKMARK_TYPES_FIELDS}

    query GET_DUSKREADER_BOOKMARK_TYPES {
        duskreaderBookmarkTypes {
            ...DUSKREADER_BOOKMARK_TYPES_FIELDS
        }
    }
`;

export const GET_DUSKREADER_SAVED: TypedDocumentNode<{ duskreaderSaved: DuskreaderSavedData }, { mangaId: number }> =
    gql`
        ${SAVED_DATA_FIELDS}

        query GET_DUSKREADER_SAVED($mangaId: Int!) {
            duskreaderSaved(mangaId: $mangaId) {
                ...DUSKREADER_SAVED_DATA_FIELDS
            }
        }
    `;

export const GET_DUSKREADER_SAVED_ENTRIES: TypedDocumentNode<
    { duskreaderSavedEntries: DuskreaderSavedEntry[] },
    Record<string, never>
> = gql`
    query GET_DUSKREADER_SAVED_ENTRIES {
        duskreaderSavedEntries {
            mangaId
            title
            thumbnailUrl
            chapters {
                id
                name
                chapterNumber
                sourceOrder
                isRead
                isBookmarked
                lastPageRead
                lastReadAt
            }
            bookmarks {
                mangaId
                chapterNumber
                sceneId
                typeIds
            }
            details {
                seriesId
                slug
                title
                url
                fetchedAt
                characters {
                    id
                    name
                    image
                    role
                    description
                }
                scenes {
                    id
                    chapterStart
                    chapterEnd
                    description
                    tags
                    characterIds
                }
            }
        }
    }
`;

type TargetInput = { mangaId: number; chapterNumber: number; sceneId: string };

export const SET_DUSKREADER_BOOKMARK: TypedDocumentNode<
    { setDuskreaderBookmark: { saved: DuskreaderSavedData; lastTypeId: number } },
    { target: TargetInput; typeIds: number[]; pickedTypeId?: number | null }
> = gql`
    ${SAVED_DATA_FIELDS}

    mutation SET_DUSKREADER_BOOKMARK($target: DuskreaderBookmarkTargetInput!, $typeIds: [Int!]!, $pickedTypeId: Int) {
        setDuskreaderBookmark(input: { target: $target, typeIds: $typeIds, pickedTypeId: $pickedTypeId }) {
            lastTypeId
            saved {
                ...DUSKREADER_SAVED_DATA_FIELDS
            }
        }
    }
`;

export const REMOVE_DUSKREADER_BOOKMARKS: TypedDocumentNode<
    { removeDuskreaderBookmarks: { saved: DuskreaderSavedData[] } },
    { targets: BookmarkTarget[] }
> = gql`
    ${SAVED_DATA_FIELDS}

    mutation REMOVE_DUSKREADER_BOOKMARKS($targets: [DuskreaderBookmarkTargetInput!]!) {
        removeDuskreaderBookmarks(input: { targets: $targets }) {
            saved {
                ...DUSKREADER_SAVED_DATA_FIELDS
            }
        }
    }
`;

export const CREATE_DUSKREADER_BOOKMARK_TYPE: TypedDocumentNode<
    {
        createDuskreaderBookmarkType: {
            result: CreateBookmarkTypeResult;
            type?: DuskreaderBookmarkType | null;
            types: DuskreaderBookmarkTypes;
        };
    },
    { name: string }
> = gql`
    ${BOOKMARK_TYPES_FIELDS}

    mutation CREATE_DUSKREADER_BOOKMARK_TYPE($name: String!) {
        createDuskreaderBookmarkType(input: { name: $name }) {
            result
            type {
                id
                name
                isFavorite
            }
            types {
                ...DUSKREADER_BOOKMARK_TYPES_FIELDS
            }
        }
    }
`;

export const DELETE_DUSKREADER_BOOKMARK_TYPE: TypedDocumentNode<
    { deleteDuskreaderBookmarkType: { deleted: boolean; types: DuskreaderBookmarkTypes } },
    { id: number }
> = gql`
    ${BOOKMARK_TYPES_FIELDS}

    mutation DELETE_DUSKREADER_BOOKMARK_TYPE($id: Int!) {
        deleteDuskreaderBookmarkType(input: { id: $id }) {
            deleted
            types {
                ...DUSKREADER_BOOKMARK_TYPES_FIELDS
            }
        }
    }
`;
