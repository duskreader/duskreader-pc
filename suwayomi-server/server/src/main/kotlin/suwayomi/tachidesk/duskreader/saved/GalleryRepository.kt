/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.saved

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.feature.images.ImagesViewModel, createState).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import org.jetbrains.exposed.v1.core.inList
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import suwayomi.tachidesk.manga.impl.MangaList
import suwayomi.tachidesk.manga.model.table.ChapterTable
import suwayomi.tachidesk.manga.model.table.ChapterUserTable
import suwayomi.tachidesk.manga.model.table.MangaTable
import suwayomi.tachidesk.manga.model.table.getWithUserData

/** A chapter that an image can open in the reader. */
data class GalleryChapterData(
    val id: Int,
    val chapterNumber: Double,
    val sourceOrder: Int,
    val isRead: Boolean,
)

/** An entry with images, for the gallery. */
data class GallerySeriesData(
    val mangaId: Int,
    val title: String,
    val thumbnailUrl: String?,
    /** Only the chapters with an image, by chapter number, then by their order in the source. */
    val chapters: List<GalleryChapterData>,
    /** Newest first. */
    val images: List<ChapterImageData>,
)

object GalleryRepository {
    /** The user's entries with images, the one with the newest image first, like the Android app's images screen. */
    fun series(userId: Int): List<GallerySeriesData> =
        transaction {
            val images = MemoryRepository.images(userId).groupBy { it.mangaId }
            if (images.isEmpty()) return@transaction emptyList()

            val chapters =
                ChapterTable
                    .getWithUserData(userId)
                    .selectAll()
                    .where { ChapterTable.manga inList images.keys }
                    .map {
                        it[ChapterTable.manga].value to
                            GalleryChapterData(
                                id = it[ChapterTable.id].value,
                                chapterNumber = normalizeChapterNumber(it[ChapterTable.chapter_number].toDouble()),
                                sourceOrder = it[ChapterTable.sourceOrder],
                                isRead = it.getOrNull(ChapterUserTable.isRead) ?: false,
                            )
                    }.groupBy({ it.first }, { it.second })

            MangaTable
                .selectAll()
                .where { MangaTable.id inList images.keys }
                .map { row ->
                    val mangaId = row[MangaTable.id].value
                    val entryImages = images[mangaId].orEmpty().sortedByDescending { it.id }
                    val numbers = entryImages.map { it.chapterNumber }.toSet()
                    GallerySeriesData(
                        mangaId = mangaId,
                        title = row[MangaTable.title],
                        thumbnailUrl = row[MangaTable.thumbnail_url]?.let { MangaList.proxyThumbnailUrl(mangaId) },
                        chapters =
                            chapters[mangaId]
                                .orEmpty()
                                .filter { it.chapterNumber in numbers }
                                .sortedWith(compareBy({ it.chapterNumber }, { it.sourceOrder })),
                        images = entryImages,
                    )
                }.sortedByDescending { it.images.first().id }
        }
}
