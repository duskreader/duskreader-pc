/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Hand-written GraphQL document for the gallery, kept out of src/lib/graphql like those of src/features/pornhwadb.

import gql from 'graphql-tag';
import type { TypedDocumentNode } from '@apollo/client/core';
import { IMAGE_FIELDS } from '@/features/duskreader/saved/Saved.gql.ts';
import type { DuskreaderGallerySeries } from '@/features/duskreader/gallery/Gallery.types.ts';

export const GET_DUSKREADER_GALLERY: TypedDocumentNode<
    { duskreaderGallery: DuskreaderGallerySeries[] },
    Record<string, never>
> = gql`
    ${IMAGE_FIELDS}

    query GET_DUSKREADER_GALLERY {
        duskreaderGallery {
            mangaId
            title
            thumbnailUrl
            chapters {
                id
                chapterNumber
                sourceOrder
                isRead
            }
            images {
                ...DUSKREADER_CHAPTER_IMAGE_FIELDS
            }
        }
    }
`;
