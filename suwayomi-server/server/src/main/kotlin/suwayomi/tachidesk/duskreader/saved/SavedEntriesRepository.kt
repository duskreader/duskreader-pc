/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.saved

import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.inList
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import suwayomi.tachidesk.duskreader.PornhwaDbDetails
import suwayomi.tachidesk.duskreader.PornhwaDbMatchRepository
import suwayomi.tachidesk.manga.impl.MangaList
import suwayomi.tachidesk.manga.model.table.ChapterTable
import suwayomi.tachidesk.manga.model.table.ChapterUserTable
import suwayomi.tachidesk.manga.model.table.MangaTable
import suwayomi.tachidesk.manga.model.table.getWithUserData

data class SavedChapterData(
    val id: Int,
    val name: String,
    val chapterNumber: Double,
    val sourceOrder: Int,
    val isRead: Boolean,
    val isBookmarked: Boolean,
    val lastPageRead: Int,
    /** Seconds since the epoch, or 0 when it was never opened. */
    val lastReadAt: Long,
)

/** An entry with anything saved: its chapters, what is saved on them and its PornhwaDB details. */
data class SavedEntryData(
    val mangaId: Int,
    val title: String,
    val thumbnailUrl: String?,
    val chapters: List<SavedChapterData>,
    val bookmarks: List<BookmarkData>,
    val notes: List<ChapterNoteData>,
    val images: List<ChapterImageData>,
    val details: PornhwaDbDetails?,
    val detailsFetchedAt: Long,
)

object SavedEntriesRepository {
    /**
     * The entries with a bookmark, a note, an image, or a chapter with Suwayomi's own bookmark, with all their chapters, since only the
     * chapters can tell which rows a bookmark by chapter number belongs to. Like the Android app's getSavedChapters.
     */
    fun entries(userId: Int): List<SavedEntryData> =
        transaction {
            val bookmarks = BookmarkRepository.bookmarks(userId).groupBy { it.target.mangaId }
            val notes = MemoryRepository.notes(userId).groupBy { it.mangaId }
            val images = MemoryRepository.images(userId).groupBy { it.mangaId }
            val flaggedMangaIds =
                ChapterTable
                    .getWithUserData(userId)
                    .select(ChapterTable.manga)
                    .where { (ChapterUserTable.user eq userId) and (ChapterUserTable.isBookmarked eq true) }
                    .map { it[ChapterTable.manga].value }
            val mangaIds = (bookmarks.keys + notes.keys + images.keys + flaggedMangaIds).distinct()
            if (mangaIds.isEmpty()) return@transaction emptyList()

            val chapters =
                ChapterTable
                    .getWithUserData(userId)
                    .selectAll()
                    .where { ChapterTable.manga inList mangaIds }
                    .groupBy({ it[ChapterTable.manga].value }) {
                        SavedChapterData(
                            id = it[ChapterTable.id].value,
                            name = it[ChapterTable.name],
                            chapterNumber = normalizeChapterNumber(it[ChapterTable.chapter_number].toDouble()),
                            sourceOrder = it[ChapterTable.sourceOrder],
                            isRead = it.getOrNull(ChapterUserTable.isRead) ?: false,
                            isBookmarked = it.getOrNull(ChapterUserTable.isBookmarked) ?: false,
                            lastPageRead = it.getOrNull(ChapterUserTable.lastPageRead) ?: 0,
                            lastReadAt = it.getOrNull(ChapterUserTable.lastReadAt) ?: 0,
                        )
                    }

            MangaTable
                .selectAll()
                .where { MangaTable.id inList mangaIds }
                .map { row ->
                    val mangaId = row[MangaTable.id].value
                    val match = PornhwaDbMatchRepository.get(mangaId)
                    SavedEntryData(
                        mangaId = mangaId,
                        title = row[MangaTable.title],
                        thumbnailUrl = row[MangaTable.thumbnail_url]?.let { MangaList.proxyThumbnailUrl(mangaId) },
                        chapters = chapters[mangaId].orEmpty().sortedBy { it.sourceOrder },
                        bookmarks = bookmarks[mangaId].orEmpty(),
                        notes = notes[mangaId].orEmpty(),
                        images = images[mangaId].orEmpty(),
                        details = match?.details,
                        detailsFetchedAt = match?.fetchedAt ?: 0,
                    )
                }.sortedBy { it.title.lowercase() }
        }
}
