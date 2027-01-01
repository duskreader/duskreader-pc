/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.upload

// Feature 12. The settings follow Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.domain.pornhwadb.service.PornhwaDbPreferences syncReading, syncPrivately and uploadCategoriesExclude, and
// mihon.feature.librarysync.LibrarySyncViewModel categories).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import org.jetbrains.exposed.v1.core.ReferenceOption
import org.jetbrains.exposed.v1.core.SortOrder
import org.jetbrains.exposed.v1.core.Table
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.inList
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import org.jetbrains.exposed.v1.jdbc.update
import suwayomi.tachidesk.duskreader.saved.DuskreaderUserSettingTable
import suwayomi.tachidesk.duskreader.saved.normalizeChapterNumber
import suwayomi.tachidesk.global.model.table.UserAccountTable
import suwayomi.tachidesk.manga.impl.Category
import suwayomi.tachidesk.manga.impl.MangaList
import suwayomi.tachidesk.manga.model.table.CategoryMangaTable
import suwayomi.tachidesk.manga.model.table.CategoryTable
import suwayomi.tachidesk.manga.model.table.ChapterTable
import suwayomi.tachidesk.manga.model.table.ChapterUserTable
import suwayomi.tachidesk.manga.model.table.MangaTable
import suwayomi.tachidesk.manga.model.table.MangaUserTable
import suwayomi.tachidesk.manga.model.table.getWithUserData

/**
 * How the user's last upload ended, so the upload page can still say so after the server was restarted. What the user
 * chose while reviewing is only kept while the server runs, like the Android app keeps it while the app runs.
 */
object DuskreaderPornhwaDbUploadRunTable : Table("duskreader_pornhwadb_upload_run") {
    val user = reference("user_id", UserAccountTable, onDelete = ReferenceOption.CASCADE)

    /** A [PornhwaDbUploadPhase] name. */
    val phase = varchar("phase", 16)
    val total = integer("total").default(0)
    val uploadedCount = integer("uploaded_count").default(0)
    val failedCount = integer("failed_count").default(0)

    /** A PornhwaDbRequestStatus name when the upload failed. */
    val status = varchar("status", 32).nullable()
    val missingPermission = varchar("missing_permission", 64).nullable()

    /** Milliseconds since the epoch. */
    val updatedAt = long("updated_at")

    override val primaryKey = PrimaryKey(user)
}

/**
 * The user's upload settings.
 *
 * @param sendReadChapters whether the latest chapter read is sent to PornhwaDB after reading. Off by default.
 * @param keepNewEntriesPrivate whether series added to the PornhwaDB library from here are hidden from the public
 * profile. On by default, like the Android app.
 * @param excludedCategoryIds the user's categories whose entries aren't uploaded.
 */
data class PornhwaDbUploadSettings(
    val sendReadChapters: Boolean = false,
    val keepNewEntriesPrivate: Boolean = true,
    val excludedCategoryIds: Set<Int> = emptySet(),
)

/** A library entry the user started reading, with its categories (the default category when it has none). */
data class PornhwaDbUploadLibraryEntry(
    val entry: PornhwaDbUploadEntry,
    val categoryIds: List<Int>,
)

data class PornhwaDbUploadCategory(
    val id: Int,
    val name: String,
    val isDefault: Boolean,
    /** The started entries in it. */
    val count: Int,
    val isIncluded: Boolean,
)

/** What is stored of the last upload. */
data class PornhwaDbUploadRun(
    val phase: PornhwaDbUploadPhase,
    val total: Int,
    val uploadedCount: Int,
    val failedCount: Int,
    val status: String?,
    val missingPermission: String?,
)

object PornhwaDbUploadRepository {
    private const val SEND_READ_CHAPTERS = "pornhwadb.sendReadChapters"
    private const val KEEP_PRIVATE = "pornhwadb.keepNewEntriesPrivate"
    private const val EXCLUDED_CATEGORIES = "pornhwadb.uploadExcludedCategories"

    fun settings(userId: Int): PornhwaDbUploadSettings =
        transaction {
            val stored =
                DuskreaderUserSettingTable
                    .selectAll()
                    .where {
                        (DuskreaderUserSettingTable.user eq userId) and
                            (DuskreaderUserSettingTable.key inList listOf(SEND_READ_CHAPTERS, KEEP_PRIVATE, EXCLUDED_CATEGORIES))
                    }.associate { it[DuskreaderUserSettingTable.key] to it[DuskreaderUserSettingTable.value] }
            PornhwaDbUploadSettings(
                sendReadChapters = stored[SEND_READ_CHAPTERS]?.toBooleanStrictOrNull() ?: false,
                keepNewEntriesPrivate = stored[KEEP_PRIVATE]?.toBooleanStrictOrNull() ?: true,
                excludedCategoryIds =
                    stored[EXCLUDED_CATEGORIES]
                        ?.split(',')
                        ?.mapNotNull { it.trim().toIntOrNull() }
                        ?.toSet()
                        .orEmpty(),
            )
        }

    fun saveSettings(
        userId: Int,
        settings: PornhwaDbUploadSettings,
    ) {
        transaction {
            setValue(userId, SEND_READ_CHAPTERS, settings.sendReadChapters.toString())
            setValue(userId, KEEP_PRIVATE, settings.keepNewEntriesPrivate.toString())
            setValue(userId, EXCLUDED_CATEGORIES, settings.excludedCategoryIds.sorted().joinToString(","))
        }
    }

    private fun setValue(
        userId: Int,
        key: String,
        value: String,
    ) {
        val updated =
            DuskreaderUserSettingTable.update({
                (DuskreaderUserSettingTable.user eq userId) and (DuskreaderUserSettingTable.key eq key)
            }) { it[DuskreaderUserSettingTable.value] = value }
        if (updated == 0) {
            DuskreaderUserSettingTable.insert {
                it[DuskreaderUserSettingTable.user] = userId
                it[DuskreaderUserSettingTable.key] = key
                it[DuskreaderUserSettingTable.value] = value
            }
        }
    }

    /** The default category's id, or 0 when the user has no such row yet (Suwayomi's old default category id). */
    private fun defaultCategoryId(userId: Int): Int = Category.getDefaultCategoryId(userId) ?: 0

    /** The entries in the user's library with at least one chapter read, like the Android app's hasStarted. */
    fun startedEntries(userId: Int): List<PornhwaDbUploadLibraryEntry> =
        transaction {
            val started =
                ChapterTable
                    .getWithUserData(userId)
                    .select(ChapterTable.manga)
                    .where { (ChapterUserTable.user eq userId) and (ChapterUserTable.isRead eq true) }
                    .withDistinct()
                    .map { it[ChapterTable.manga].value }
                    .toSet()
            if (started.isEmpty()) return@transaction emptyList()

            val inLibrary =
                MangaTable
                    .getWithUserData(userId)
                    .selectAll()
                    .where { (MangaUserTable.inLibrary eq true) and (MangaTable.id inList started) }
                    .orderBy(MangaTable.title to SortOrder.ASC)
                    .map { row ->
                        val mangaId = row[MangaTable.id].value
                        PornhwaDbUploadEntry(
                            mangaId = mangaId,
                            title = row[MangaTable.title],
                            thumbnailUrl = row[MangaTable.thumbnail_url]?.let { MangaList.proxyThumbnailUrl(mangaId) },
                        )
                    }
            if (inLibrary.isEmpty()) return@transaction emptyList()

            val categories =
                CategoryMangaTable
                    .select(CategoryMangaTable.manga, CategoryMangaTable.category)
                    .where { (CategoryMangaTable.user eq userId) and (CategoryMangaTable.manga inList inLibrary.map { it.mangaId }) }
                    .groupBy({ it[CategoryMangaTable.manga].value }) { it[CategoryMangaTable.category].value }
            val defaultId = defaultCategoryId(userId)
            inLibrary.map { entry ->
                PornhwaDbUploadLibraryEntry(entry, categories[entry.mangaId]?.distinct() ?: listOf(defaultId))
            }
        }

    /**
     * The user's categories with started entries, with how many each holds, in the user's order, like the Android app's
     * category list. An entry in several categories counts in each.
     */
    fun categories(
        userId: Int,
        entries: List<PornhwaDbUploadLibraryEntry> = startedEntries(userId),
        excludedCategoryIds: Set<Int> = settings(userId).excludedCategoryIds,
    ): List<PornhwaDbUploadCategory> =
        transaction {
            val counts = entries.flatMap { it.categoryIds }.groupingBy { it }.eachCount()
            val defaultId = defaultCategoryId(userId)
            val rows =
                CategoryTable
                    .selectAll()
                    .where { CategoryTable.user eq userId }
                    .orderBy(CategoryTable.order to SortOrder.ASC)
                    .map { Triple(it[CategoryTable.id].value, it[CategoryTable.name], it[CategoryTable.isDefaultCategory]) }
                    .toMutableList()
            if (rows.none { it.first == defaultId } && (counts[defaultId] ?: 0) > 0) {
                rows.add(0, Triple(defaultId, Category.DEFAULT_CATEGORY_NAME, true))
            }
            rows
                .map { (id, name, isDefault) ->
                    PornhwaDbUploadCategory(
                        id = id,
                        name = name,
                        isDefault = isDefault || id == defaultId,
                        count = counts[id] ?: 0,
                        isIncluded = id !in excludedCategoryIds,
                    )
                }.filter { it.count > 0 }
        }

    /** The chapters of the entries, as the user read them. */
    fun chapters(
        userId: Int,
        mangaIds: Collection<Int>,
    ): List<PornhwaDbUploadChapter> =
        transaction {
            if (mangaIds.isEmpty()) return@transaction emptyList()
            ChapterTable
                .getWithUserData(userId)
                .selectAll()
                .where { ChapterTable.manga inList mangaIds }
                .map {
                    PornhwaDbUploadChapter(
                        number = normalizeChapterNumber(it[ChapterTable.chapter_number].toDouble()),
                        isRead = it.getOrNull(ChapterUserTable.isRead) ?: false,
                    )
                }
        }

    /** Of the chapters [chapterIds], by entry, the highest number the user has read; chapters without a number are left out. */
    fun latestReadNumbers(
        userId: Int,
        chapterIds: Collection<Int>,
    ): Map<Int, Double> =
        transaction {
            if (chapterIds.isEmpty()) return@transaction emptyMap()
            ChapterTable
                .getWithUserData(userId)
                .selectAll()
                .where { (ChapterTable.id inList chapterIds) and (ChapterUserTable.isRead eq true) }
                .map { it[ChapterTable.manga].value to normalizeChapterNumber(it[ChapterTable.chapter_number].toDouble()) }
                .filter { it.second >= 0 }
                .groupBy({ it.first }, { it.second })
                .mapValues { (_, numbers) -> numbers.max() }
        }

    fun saveRun(
        userId: Int,
        run: PornhwaDbUploadRun,
        now: Long = System.currentTimeMillis(),
    ) {
        transaction {
            val updated =
                DuskreaderPornhwaDbUploadRunTable.update({ DuskreaderPornhwaDbUploadRunTable.user eq userId }) {
                    it[phase] = run.phase.name
                    it[total] = run.total
                    it[uploadedCount] = run.uploadedCount
                    it[failedCount] = run.failedCount
                    it[status] = run.status
                    it[missingPermission] = run.missingPermission
                    it[updatedAt] = now
                }
            if (updated == 0) {
                DuskreaderPornhwaDbUploadRunTable.insert {
                    it[user] = userId
                    it[phase] = run.phase.name
                    it[total] = run.total
                    it[uploadedCount] = run.uploadedCount
                    it[failedCount] = run.failedCount
                    it[status] = run.status
                    it[missingPermission] = run.missingPermission
                    it[updatedAt] = now
                }
            }
        }
    }

    fun loadRun(userId: Int): PornhwaDbUploadRun? =
        transaction {
            DuskreaderPornhwaDbUploadRunTable
                .selectAll()
                .where { DuskreaderPornhwaDbUploadRunTable.user eq userId }
                .firstOrNull()
                ?.let { row ->
                    PornhwaDbUploadRun(
                        phase =
                            PornhwaDbUploadPhase.entries.find { it.name == row[DuskreaderPornhwaDbUploadRunTable.phase] }
                                ?: PornhwaDbUploadPhase.IDLE,
                        total = row[DuskreaderPornhwaDbUploadRunTable.total],
                        uploadedCount = row[DuskreaderPornhwaDbUploadRunTable.uploadedCount],
                        failedCount = row[DuskreaderPornhwaDbUploadRunTable.failedCount],
                        status = row[DuskreaderPornhwaDbUploadRunTable.status],
                        missingPermission = row[DuskreaderPornhwaDbUploadRunTable.missingPermission],
                    )
                }
        }

    /**
     * At start-up, an upload that was running or waiting for the user's choices was stopped with the server, like the
     * Android app's "The upload stopped because the app was closed".
     */
    fun markInterrupted() {
        transaction {
            val interrupted =
                listOf(PornhwaDbUploadPhase.FINDING, PornhwaDbUploadPhase.REVIEW, PornhwaDbUploadPhase.UPLOADING).map { it.name }
            DuskreaderPornhwaDbUploadRunTable.update({ DuskreaderPornhwaDbUploadRunTable.phase inList interrupted }) {
                it[phase] = PornhwaDbUploadPhase.STOPPED.name
            }
        }
    }
}
