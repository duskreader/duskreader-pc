/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.stats

import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.inList
import org.jetbrains.exposed.v1.core.innerJoin
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import suwayomi.tachidesk.duskreader.PornhwaDbDetails
import suwayomi.tachidesk.duskreader.PornhwaDbMatchRepository
import suwayomi.tachidesk.manga.model.table.ChapterTable
import suwayomi.tachidesk.manga.model.table.ChapterUserTable
import suwayomi.tachidesk.manga.model.table.MangaTable

/**
 * Reads what [ReadingStatistics] needs for one user: their read chapters with Suwayomi's last read time
 * (`ChapterUserTable`), what the sources say about those entries (genres, author, artist) and the stored PornhwaDB
 * details. Like the Android app's getReadChapters and getReadManga, every entry with a read chapter counts, in the
 * library or not.
 */
object ReadingStatisticsRepository {
    fun highlights(
        userId: Int,
        monthStart: Long,
        yearStart: Long,
    ): Map<ReadingPeriod, ReadingHighlightsData> =
        transaction {
            val chapters =
                ChapterTable
                    .innerJoin(
                        ChapterUserTable,
                        onColumn = { ChapterTable.id },
                        otherColumn = { ChapterUserTable.chapter },
                    ).select(ChapterTable.id, ChapterTable.manga, ChapterTable.chapter_number, ChapterUserTable.lastReadAt)
                    .where { (ChapterUserTable.user eq userId) and (ChapterUserTable.isRead eq true) }
                    .map {
                        ReadChapterData(
                            mangaId = it[ChapterTable.manga].value,
                            chapterId = it[ChapterTable.id].value,
                            chapterNumber = it[ChapterTable.chapter_number].toDouble(),
                            readAt = it[ChapterUserTable.lastReadAt],
                        )
                    }
            val mangaIds = chapters.map { it.mangaId }.distinct()
            val manga =
                if (mangaIds.isEmpty()) {
                    emptyList()
                } else {
                    MangaTable
                        .select(MangaTable.id, MangaTable.title, MangaTable.genre, MangaTable.author, MangaTable.artist)
                        .where { MangaTable.id inList mangaIds }
                        .map {
                            ReadMangaData(
                                id = it[MangaTable.id].value,
                                title = it[MangaTable.title],
                                genre = it[MangaTable.genre].splitGenres(),
                                author = it[MangaTable.author],
                                artist = it[MangaTable.artist],
                            )
                        }
                }
            // Only stored details: statistics never ask PornhwaDB, so they work offline and cost no requests
            val details: Map<Int, PornhwaDbDetails> =
                mangaIds
                    .mapNotNull { mangaId -> PornhwaDbMatchRepository.get(mangaId)?.details?.let { mangaId to it } }
                    .toMap()

            ReadingStatistics.compute(chapters, manga, details, monthStart, yearStart)
        }

    /** Suwayomi stores the genres as one text separated by commas. */
    private fun String?.splitGenres(): List<String> = orEmpty().split(',').map { it.trim() }.filter { it.isNotEmpty() }
}
