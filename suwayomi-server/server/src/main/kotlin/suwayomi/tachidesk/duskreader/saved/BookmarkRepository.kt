/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.saved

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.data.saved.SavedRepositoryImpl and mihon.domain.saved.interactor.SetBookmark).
// A bookmark that loses its last type leaves every collection, as in the Android app.
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.inList
import org.jetbrains.exposed.v1.jdbc.batchUpsert
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import org.jetbrains.exposed.v1.jdbc.update
import suwayomi.tachidesk.duskreader.sync.SyncKind
import suwayomi.tachidesk.duskreader.sync.SyncTouches
import suwayomi.tachidesk.manga.model.table.ChapterTable
import suwayomi.tachidesk.manga.model.table.ChapterUserTable

enum class CreateBookmarkTypeResult {
    CREATED,
    EXISTS,
    INVALID,
}

object BookmarkRepository {
    private const val LAST_TYPE_KEY = "bookmark.lastTypeId"

    /** Creates the favourite type when it is missing. Runs at start-up. */
    fun ensureFavoriteType() {
        transaction {
            val exists =
                DuskreaderBookmarkTypeTable
                    .selectAll()
                    .where { DuskreaderBookmarkTypeTable.name eq DuskreaderBookmarkTypeTable.FAVORITE_NAME }
                    .any()
            if (!exists) {
                DuskreaderBookmarkTypeTable.insert { it[name] = DuskreaderBookmarkTypeTable.FAVORITE_NAME }
            }
        }
    }

    /** The types, the favourite first, then in the order they were created. */
    fun types(): List<BookmarkTypeData> =
        transaction {
            DuskreaderBookmarkTypeTable
                .selectAll()
                .map { BookmarkTypeData(it[DuskreaderBookmarkTypeTable.id].value, it[DuskreaderBookmarkTypeTable.name]) }
                .sortedWith(compareBy({ !it.isFavorite }, { it.id }))
        }

    fun favoriteTypeId(): Int = types().first { it.isFavorite }.id

    fun createType(name: String): Pair<CreateBookmarkTypeResult, BookmarkTypeData?> {
        val trimmed = name.trim()
        if (trimmed.isEmpty() || trimmed.length > DuskreaderBookmarkTypeTable.MAX_TYPE_NAME_LENGTH) {
            return CreateBookmarkTypeResult.INVALID to null
        }
        return transaction {
            val existing = types().find { it.name.equals(trimmed, ignoreCase = true) }
            if (existing != null) {
                CreateBookmarkTypeResult.EXISTS to existing
            } else {
                val id =
                    DuskreaderBookmarkTypeTable.insert { it[DuskreaderBookmarkTypeTable.name] = trimmed } get DuskreaderBookmarkTypeTable.id
                SyncTouches.touch(null, SyncKind.BOOKMARK_TYPE)
                CreateBookmarkTypeResult.CREATED to BookmarkTypeData(id.value, trimmed)
            }
        }
    }

    /**
     * Deletes a type, except the favourite. Bookmarks that only had it go too; Suwayomi's own bookmark flag of those
     * chapters stays, so they are still listed as bookmarked, like in the Android app. Scenes left without a bookmark
     * leave their collections; chapters stay in theirs.
     */
    fun deleteType(typeId: Int): Boolean =
        transaction {
            val type = types().find { it.id == typeId } ?: return@transaction false
            if (type.isFavorite) return@transaction false
            DuskreaderBookmarkTable.deleteWhere { DuskreaderBookmarkTable.type eq typeId }
            DuskreaderBookmarkTypeTable.deleteWhere { DuskreaderBookmarkTypeTable.id eq typeId }
            SyncTouches.touch(null, SyncKind.BOOKMARK_TYPE)
            DuskreaderUserSettingTable.deleteWhere {
                (DuskreaderUserSettingTable.key eq LAST_TYPE_KEY) and (DuskreaderUserSettingTable.value eq typeId.toString())
            }
            CollectionRepository.removeUnbookmarkedScenes()
            true
        }

    /** The type a click on a bookmark button toggles: the one the user picked last, or the favourite. */
    fun lastTypeId(userId: Int): Int =
        transaction {
            val stored =
                DuskreaderUserSettingTable
                    .selectAll()
                    .where { (DuskreaderUserSettingTable.user eq userId) and (DuskreaderUserSettingTable.key eq LAST_TYPE_KEY) }
                    .firstOrNull()
                    ?.get(DuskreaderUserSettingTable.value)
                    ?.toIntOrNull()
            val types = types()
            stored?.takeIf { id -> types.any { it.id == id } } ?: types.first { it.isFavorite }.id
        }

    fun setLastTypeId(
        userId: Int,
        typeId: Int,
    ) {
        transaction {
            val updated =
                DuskreaderUserSettingTable.update({
                    (DuskreaderUserSettingTable.user eq userId) and (DuskreaderUserSettingTable.key eq LAST_TYPE_KEY)
                }) { it[value] = typeId.toString() }
            if (updated == 0) {
                DuskreaderUserSettingTable.insert {
                    it[user] = userId
                    it[key] = LAST_TYPE_KEY
                    it[value] = typeId.toString()
                }
            }
        }
    }

    /** The user's bookmarks, of one entry or of all. */
    fun bookmarks(
        userId: Int,
        mangaIds: Collection<Int>? = null,
    ): List<BookmarkData> =
        transaction {
            DuskreaderBookmarkTable
                .selectAll()
                .where {
                    val ofUser = DuskreaderBookmarkTable.user eq userId
                    if (mangaIds == null) ofUser else ofUser and (DuskreaderBookmarkTable.manga inList mangaIds)
                }.groupBy(
                    {
                        BookmarkTarget(
                            it[DuskreaderBookmarkTable.manga].value,
                            it[DuskreaderBookmarkTable.chapterNumber],
                            it[DuskreaderBookmarkTable.sceneId],
                        )
                    },
                    { it[DuskreaderBookmarkTable.type].value },
                ).map { (target, typeIds) -> BookmarkData(target, typeIds.toSet()) }
        }

    /**
     * Gives the bookmark exactly [typeIds]; none removes it, and takes it out of all the user's collections. A chapter's
     * Suwayomi bookmark flag follows, for every chapter of the entry with that number, so the rest of the app shows it
     * as bookmarked.
     */
    fun setBookmark(
        userId: Int,
        target: BookmarkTarget,
        typeIds: Set<Int>,
    ): BookmarkData {
        val normalized = target.copy(chapterNumber = normalizeChapterNumber(target.chapterNumber))
        transaction {
            val knownTypeIds = types().map { it.id }.toSet()
            val newTypeIds = typeIds.filter { it in knownTypeIds }
            DuskreaderBookmarkTable.deleteWhere { matches(userId, normalized) }
            newTypeIds.forEach { typeId ->
                DuskreaderBookmarkTable.insert {
                    it[user] = userId
                    it[manga] = normalized.mangaId
                    it[chapterNumber] = normalized.chapterNumber
                    it[sceneId] = normalized.sceneId
                    it[type] = typeId
                }
            }
            if (newTypeIds.isEmpty()) {
                CollectionRepository.removeFromAll(userId, normalized)
            }
            SyncTouches.touch(userId, SyncKind.BOOKMARK, normalized.mangaId)
            if (normalized.isChapter) {
                setChapterFlag(userId, normalized, isBookmarked = newTypeIds.isNotEmpty())
            }
        }
        return BookmarkData(normalized, typeIds.intersect(types().map { it.id }.toSet()))
    }

    fun remove(
        userId: Int,
        targets: List<BookmarkTarget>,
    ) {
        targets.forEach { setBookmark(userId, it, emptySet()) }
    }

    /** The ids of the entry's chapters with [chapterNumber]. */
    fun chapterIds(
        mangaId: Int,
        chapterNumber: Double,
    ): List<Int> =
        transaction {
            ChapterTable
                .select(ChapterTable.id, ChapterTable.chapter_number)
                .where { ChapterTable.manga eq mangaId }
                .filter { normalizeChapterNumber(it[ChapterTable.chapter_number].toDouble()) == normalizeChapterNumber(chapterNumber) }
                .map { it[ChapterTable.id].value }
        }

    private fun setChapterFlag(
        userId: Int,
        target: BookmarkTarget,
        isBookmarked: Boolean,
    ) {
        val ids = chapterIds(target.mangaId, target.chapterNumber)
        if (ids.isEmpty()) return
        ChapterUserTable.batchUpsert(ids, ChapterUserTable.chapter, ChapterUserTable.user) { chapterId ->
            this[ChapterUserTable.user] = userId
            this[ChapterUserTable.chapter] = chapterId
            this[ChapterUserTable.isBookmarked] = isBookmarked
        }
    }

    private fun matches(
        userId: Int,
        target: BookmarkTarget,
    ) = (DuskreaderBookmarkTable.user eq userId) and
        (DuskreaderBookmarkTable.manga eq target.mangaId) and
        (DuskreaderBookmarkTable.chapterNumber eq target.chapterNumber) and
        (DuskreaderBookmarkTable.sceneId eq target.sceneId)
}
