/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.graphql

import com.expediagroup.graphql.generator.annotations.GraphQLDescription
import com.expediagroup.graphql.generator.annotations.GraphQLIgnore
import suwayomi.tachidesk.duskreader.saved.BookmarkRepository
import suwayomi.tachidesk.duskreader.saved.GalleryRepository
import suwayomi.tachidesk.duskreader.saved.SavedEntriesRepository
import suwayomi.tachidesk.graphql.directives.RequireAuth

/** Bookmarks, notes and images, and later collections, of the signed-in user. */
class DuskreaderSavedQuery {
    @RequireAuth
    fun duskreaderBookmarkTypes(
        @GraphQLIgnore userId: Int,
    ): DuskreaderBookmarkTypes =
        DuskreaderBookmarkTypes(
            types = BookmarkRepository.types().map { DuskreaderBookmarkType.of(it) },
            lastTypeId = BookmarkRepository.lastTypeId(userId),
        )

    @RequireAuth
    @GraphQLDescription("What the user saved on the chapters and scenes of one entry")
    fun duskreaderSaved(
        @GraphQLIgnore userId: Int,
        mangaId: Int,
    ): DuskreaderSavedData = DuskreaderSavedData.of(userId, mangaId)

    @RequireAuth
    @GraphQLDescription("The entries with anything saved, with their chapters, for the Bookmarks page")
    fun duskreaderSavedEntries(
        @GraphQLIgnore userId: Int,
    ): List<DuskreaderSavedEntry> = SavedEntriesRepository.entries(userId).map { DuskreaderSavedEntry.of(it) }

    @RequireAuth
    @GraphQLDescription("The entries with images, the one with the newest image first, for the gallery")
    fun duskreaderGallery(
        @GraphQLIgnore userId: Int,
    ): List<DuskreaderGallerySeries> = GalleryRepository.series(userId).map { DuskreaderGallerySeries.of(it) }
}
