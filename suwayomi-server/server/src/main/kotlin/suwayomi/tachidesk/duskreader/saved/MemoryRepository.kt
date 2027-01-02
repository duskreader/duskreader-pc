/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.saved

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.data.saved.SavedRepositoryImpl and mihon.domain.saved.interactor.EditChapterMemory).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import org.jetbrains.exposed.v1.core.ResultRow
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.inList
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.insertAndGetId
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import org.jetbrains.exposed.v1.jdbc.update
import suwayomi.tachidesk.duskreader.sync.SyncKind
import suwayomi.tachidesk.duskreader.sync.SyncTouches
import suwayomi.tachidesk.manga.model.table.MangaTable

/** The notes and images users keep for chapters. Both are told apart by chapter number, like bookmarks. */
object MemoryRepository {
    const val MAX_NOTE_LENGTH = 100_000

    fun notes(
        userId: Int,
        mangaIds: List<Int>? = null,
    ): List<ChapterNoteData> =
        transaction {
            DuskreaderChapterNoteTable
                .selectAll()
                .where {
                    val byUser = DuskreaderChapterNoteTable.user eq userId
                    if (mangaIds == null) byUser else byUser and (DuskreaderChapterNoteTable.manga inList mangaIds)
                }.map {
                    ChapterNoteData(
                        it[DuskreaderChapterNoteTable.manga].value,
                        it[DuskreaderChapterNoteTable.chapterNumber],
                        it[DuskreaderChapterNoteTable.text],
                    )
                }.sortedWith(compareBy({ it.mangaId }, { it.chapterNumber }))
        }

    /** Saves the note without spaces around it; an empty one deletes it. */
    fun setNote(
        userId: Int,
        mangaId: Int,
        chapterNumber: Double,
        text: String,
    ) {
        val trimmed = text.trim()
        require(trimmed.length <= MAX_NOTE_LENGTH) { "The note is longer than $MAX_NOTE_LENGTH characters" }
        val number = normalizeChapterNumber(chapterNumber)
        transaction {
            requireManga(mangaId)
            DuskreaderChapterNoteTable.deleteWhere {
                (DuskreaderChapterNoteTable.user eq userId) and
                    (DuskreaderChapterNoteTable.manga eq mangaId) and
                    (DuskreaderChapterNoteTable.chapterNumber eq number)
            }
            SyncTouches.touch(userId, SyncKind.NOTE, mangaId)
            if (trimmed.isNotEmpty()) {
                DuskreaderChapterNoteTable.insert {
                    it[user] = userId
                    it[manga] = mangaId
                    it[this.chapterNumber] = number
                    it[this.text] = trimmed
                }
            }
        }
    }

    fun images(
        userId: Int,
        mangaIds: List<Int>? = null,
    ): List<ChapterImageData> =
        transaction {
            DuskreaderChapterImageTable
                .selectAll()
                .where {
                    val byUser = DuskreaderChapterImageTable.user eq userId
                    if (mangaIds == null) byUser else byUser and (DuskreaderChapterImageTable.manga inList mangaIds)
                }.map { it.toImage() }
                .sortedBy { it.id }
        }

    fun image(
        userId: Int,
        imageId: Int,
    ): ChapterImageData? =
        transaction {
            DuskreaderChapterImageTable
                .selectAll()
                .where { (DuskreaderChapterImageTable.id eq imageId) and (DuskreaderChapterImageTable.user eq userId) }
                .firstOrNull()
                ?.toImage()
        }

    /** Checks and stores the image, then adds it to the chapter. */
    fun addImage(
        userId: Int,
        mangaId: Int,
        chapterNumber: Double,
        bytes: ByteArray,
        page: Int? = null,
        pageOffset: Double? = null,
    ): ChapterImageData {
        transaction { requireManga(mangaId) }
        val fileName = ImageStore.add(bytes)
        return try {
            transaction {
                val id =
                    DuskreaderChapterImageTable.insertAndGetId {
                        it[user] = userId
                        it[manga] = mangaId
                        it[this.chapterNumber] = normalizeChapterNumber(chapterNumber)
                        it[this.fileName] = fileName
                        it[this.page] = page
                        it[this.pageOffset] = pageOffset
                        it[createdAt] = System.currentTimeMillis()
                    }
                SyncTouches.touch(userId, SyncKind.IMAGE, mangaId)
                DuskreaderChapterImageTable
                    .selectAll()
                    .where { DuskreaderChapterImageTable.id eq id }
                    .first()
                    .toImage()
            }
        } catch (e: Exception) {
            ImageStore.delete(fileName)
            throw e
        }
    }

    /** The file stays as it is, so the whole crop brings back the whole image. */
    fun setImageEdit(
        userId: Int,
        imageId: Int,
        crop: ImageCrop,
        isFlipped: Boolean,
    ): ChapterImageData? {
        require(crop.isValid) { "The crop is outside the image" }
        return transaction {
            val changed =
                DuskreaderChapterImageTable.update({
                    (DuskreaderChapterImageTable.id eq imageId) and (DuskreaderChapterImageTable.user eq userId)
                }) {
                    it[cropLeft] = crop.left
                    it[cropTop] = crop.top
                    it[cropRight] = crop.right
                    it[cropBottom] = crop.bottom
                    it[this.isFlipped] = isFlipped
                }
            if (changed == 0) null else image(userId, imageId)?.also { SyncTouches.touch(userId, SyncKind.IMAGE, it.mangaId) }
        }
    }

    /** Deletes the image, and its file once no other image uses it. Returns the entry it was on. */
    fun deleteImage(
        userId: Int,
        imageId: Int,
    ): Int? {
        val image = image(userId, imageId) ?: return null
        val isFileUsed =
            transaction {
                DuskreaderChapterImageTable.deleteWhere { DuskreaderChapterImageTable.id eq imageId }
                DuskreaderChapterImageTable
                    .selectAll()
                    .where { DuskreaderChapterImageTable.fileName eq image.fileName }
                    .any()
            }
        if (!isFileUsed) ImageStore.delete(image.fileName)
        SyncTouches.touch(userId, SyncKind.IMAGE, image.mangaId)
        return image.mangaId
    }

    private fun requireManga(mangaId: Int) {
        require(MangaTable.selectAll().where { MangaTable.id eq mangaId }.any()) { "There is no entry $mangaId" }
    }

    private fun ResultRow.toImage() =
        ChapterImageData(
            id = this[DuskreaderChapterImageTable.id].value,
            mangaId = this[DuskreaderChapterImageTable.manga].value,
            chapterNumber = this[DuskreaderChapterImageTable.chapterNumber],
            fileName = this[DuskreaderChapterImageTable.fileName],
            page = this[DuskreaderChapterImageTable.page],
            pageOffset = this[DuskreaderChapterImageTable.pageOffset],
            crop =
                ImageCrop(
                    this[DuskreaderChapterImageTable.cropLeft],
                    this[DuskreaderChapterImageTable.cropTop],
                    this[DuskreaderChapterImageTable.cropRight],
                    this[DuskreaderChapterImageTable.cropBottom],
                ),
            isFlipped = this[DuskreaderChapterImageTable.isFlipped],
            createdAt = this[DuskreaderChapterImageTable.createdAt],
        )
}
