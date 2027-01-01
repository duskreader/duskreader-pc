/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.graphql

import com.expediagroup.graphql.generator.annotations.GraphQLDescription
import suwayomi.tachidesk.duskreader.saved.BookmarkData
import suwayomi.tachidesk.duskreader.saved.BookmarkRepository
import suwayomi.tachidesk.duskreader.saved.BookmarkTypeData
import suwayomi.tachidesk.duskreader.saved.SavedChapterData
import suwayomi.tachidesk.duskreader.saved.SavedEntryData

@GraphQLDescription("A kind of bookmark. The favourite has an empty name; the app names it.")
data class DuskreaderBookmarkType(
    val id: Int,
    val name: String,
    val isFavorite: Boolean,
) {
    companion object {
        fun of(type: BookmarkTypeData) = DuskreaderBookmarkType(type.id, type.name, type.isFavorite)
    }
}

data class DuskreaderBookmarkTypes(
    val types: List<DuskreaderBookmarkType>,
    @GraphQLDescription("The type a click on a bookmark button toggles: the one the user picked last, or the favourite")
    val lastTypeId: Int,
)

@GraphQLDescription("A bookmark on a chapter (sceneId 0) or on a PornhwaDB scene that starts in that chapter")
data class DuskreaderBookmark(
    val mangaId: Int,
    val chapterNumber: Double,
    val sceneId: Long,
    val typeIds: List<Int>,
) {
    companion object {
        fun of(bookmark: BookmarkData) =
            DuskreaderBookmark(
                bookmark.target.mangaId,
                bookmark.target.chapterNumber,
                bookmark.target.sceneId,
                bookmark.typeIds.sorted(),
            )
    }
}

@GraphQLDescription("What the user saved on the chapters and scenes of one entry")
data class DuskreaderSavedData(
    val mangaId: Int,
    val bookmarks: List<DuskreaderBookmark>,
) {
    companion object {
        fun of(
            userId: Int,
            mangaId: Int,
        ) = DuskreaderSavedData(
            mangaId = mangaId,
            bookmarks = BookmarkRepository.bookmarks(userId, listOf(mangaId)).map { DuskreaderBookmark.of(it) },
        )
    }
}

data class DuskreaderSavedChapter(
    val id: Int,
    val name: String,
    val chapterNumber: Double,
    val sourceOrder: Int,
    val isRead: Boolean,
    val isBookmarked: Boolean,
    val lastPageRead: Int,
    @GraphQLDescription("When it was last opened, in seconds since the epoch, or 0")
    val lastReadAt: Long,
) {
    companion object {
        fun of(chapter: SavedChapterData) =
            DuskreaderSavedChapter(
                chapter.id,
                chapter.name,
                chapter.chapterNumber,
                chapter.sourceOrder,
                chapter.isRead,
                chapter.isBookmarked,
                chapter.lastPageRead,
                chapter.lastReadAt,
            )
    }
}

@GraphQLDescription("An entry with anything saved, for the Bookmarks page")
data class DuskreaderSavedEntry(
    val mangaId: Int,
    val title: String,
    val thumbnailUrl: String?,
    val chapters: List<DuskreaderSavedChapter>,
    val bookmarks: List<DuskreaderBookmark>,
    @GraphQLDescription("The stored PornhwaDB details, for the scenes' descriptions and characters")
    val details: PornhwaDbSeriesDetails?,
) {
    companion object {
        fun of(entry: SavedEntryData) =
            DuskreaderSavedEntry(
                mangaId = entry.mangaId,
                title = entry.title,
                thumbnailUrl = entry.thumbnailUrl,
                chapters = entry.chapters.map { DuskreaderSavedChapter.of(it) },
                bookmarks = entry.bookmarks.map { DuskreaderBookmark.of(it) },
                details = entry.details?.let { PornhwaDbSeriesDetails.of(it, entry.detailsFetchedAt) },
            )
    }
}
