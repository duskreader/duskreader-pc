/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Hand-written GraphQL documents for bookmarks, notes and images, kept out of src/lib/graphql like those of src/features/pornhwadb.

import gql from 'graphql-tag';
import type { TypedDocumentNode } from '@apollo/client/core';
import type {
    BookmarkTarget,
    CreateBookmarkTypeResult,
    DuskreaderChapterImage,
    DuskreaderBookmarkType,
    DuskreaderBookmarkTypes,
    DuskreaderSavedData,
    DuskreaderSavedEntry,
} from '@/features/duskreader/saved/Saved.types.ts';

/** Also used by the gallery's query. */
export const IMAGE_FIELDS = gql`
    fragment DUSKREADER_CHAPTER_IMAGE_FIELDS on DuskreaderChapterImage {
        id
        mangaId
        chapterNumber
        url
        page
        pageOffset
        cropLeft
        cropTop
        cropRight
        cropBottom
        isFlipped
        createdAt
    }
`;

const SAVED_DATA_FIELDS = gql`
    ${IMAGE_FIELDS}

    fragment DUSKREADER_SAVED_DATA_FIELDS on DuskreaderSavedData {
        mangaId
        bookmarks {
            mangaId
            chapterNumber
            sceneId
            typeIds
        }
        notes {
            mangaId
            chapterNumber
            text
        }
        images {
            ...DUSKREADER_CHAPTER_IMAGE_FIELDS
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
    ${IMAGE_FIELDS}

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
            notes {
                mangaId
                chapterNumber
                text
            }
            images {
                ...DUSKREADER_CHAPTER_IMAGE_FIELDS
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

export const SET_DUSKREADER_CHAPTER_NOTE: TypedDocumentNode<
    { setDuskreaderChapterNote: { saved: DuskreaderSavedData } },
    { mangaId: number; chapterNumber: number; text: string }
> = gql`
    ${SAVED_DATA_FIELDS}

    mutation SET_DUSKREADER_CHAPTER_NOTE($mangaId: Int!, $chapterNumber: Float!, $text: String!) {
        setDuskreaderChapterNote(input: { mangaId: $mangaId, chapterNumber: $chapterNumber, text: $text }) {
            saved {
                ...DUSKREADER_SAVED_DATA_FIELDS
            }
        }
    }
`;

// The file has to be a variable of its own: Suwayomi's server only fills in uploads of top-level variables.
export const ADD_DUSKREADER_CHAPTER_IMAGE: TypedDocumentNode<
    { addDuskreaderChapterImage: { image: DuskreaderChapterImage; saved: DuskreaderSavedData } },
    { mangaId: number; chapterNumber: number; image: File; page?: number | null; pageOffset?: number | null }
> = gql`
    ${SAVED_DATA_FIELDS}

    mutation ADD_DUSKREADER_CHAPTER_IMAGE(
        $mangaId: Int!
        $chapterNumber: Float!
        $image: Upload!
        $page: Int
        $pageOffset: Float
    ) {
        addDuskreaderChapterImage(
            input: {
                mangaId: $mangaId
                chapterNumber: $chapterNumber
                image: $image
                page: $page
                pageOffset: $pageOffset
            }
        ) {
            image {
                ...DUSKREADER_CHAPTER_IMAGE_FIELDS
            }
            saved {
                ...DUSKREADER_SAVED_DATA_FIELDS
            }
        }
    }
`;

export const DELETE_DUSKREADER_CHAPTER_IMAGE: TypedDocumentNode<
    { deleteDuskreaderChapterImage: { saved: DuskreaderSavedData } },
    { id: number }
> = gql`
    ${SAVED_DATA_FIELDS}

    mutation DELETE_DUSKREADER_CHAPTER_IMAGE($id: Int!) {
        deleteDuskreaderChapterImage(input: { id: $id }) {
            saved {
                ...DUSKREADER_SAVED_DATA_FIELDS
            }
        }
    }
`;

export const SET_DUSKREADER_IMAGE_EDIT: TypedDocumentNode<
    { setDuskreaderImageEdit: { saved: DuskreaderSavedData } },
    {
        id: number;
        cropLeft: number;
        cropTop: number;
        cropRight: number;
        cropBottom: number;
        isFlipped: boolean;
    }
> = gql`
    ${SAVED_DATA_FIELDS}

    mutation SET_DUSKREADER_IMAGE_EDIT(
        $id: Int!
        $cropLeft: Float!
        $cropTop: Float!
        $cropRight: Float!
        $cropBottom: Float!
        $isFlipped: Boolean!
    ) {
        setDuskreaderImageEdit(
            input: {
                id: $id
                cropLeft: $cropLeft
                cropTop: $cropTop
                cropRight: $cropRight
                cropBottom: $cropBottom
                isFlipped: $isFlipped
            }
        ) {
            saved {
                ...DUSKREADER_SAVED_DATA_FIELDS
            }
        }
    }
`;
