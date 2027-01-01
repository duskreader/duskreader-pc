/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.sync

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.insertAndGetId
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.update
import org.jetbrains.exposed.v1.jdbc.upsert
import suwayomi.tachidesk.duskreader.PornhwaDbDetails
import suwayomi.tachidesk.duskreader.PornhwaDbMatchRepository
import suwayomi.tachidesk.duskreader.saved.BookmarkRepository
import suwayomi.tachidesk.duskreader.saved.BookmarkTarget
import suwayomi.tachidesk.duskreader.saved.CollectionRepository
import suwayomi.tachidesk.duskreader.saved.CreateBookmarkTypeResult
import suwayomi.tachidesk.duskreader.saved.DuskreaderBookmarkTypeTable
import suwayomi.tachidesk.duskreader.saved.DuskreaderChapterImageTable
import suwayomi.tachidesk.duskreader.saved.ImageCrop
import suwayomi.tachidesk.duskreader.saved.ImageStore
import suwayomi.tachidesk.duskreader.saved.MemoryRepository
import suwayomi.tachidesk.duskreader.saved.normalizeChapterNumber
import suwayomi.tachidesk.manga.impl.Category
import suwayomi.tachidesk.manga.impl.CategoryManga
import suwayomi.tachidesk.manga.model.table.CategoryTable
import suwayomi.tachidesk.manga.model.table.ChapterTable
import suwayomi.tachidesk.manga.model.table.ChapterUserTable
import suwayomi.tachidesk.manga.model.table.MangaTable
import suwayomi.tachidesk.manga.model.table.MangaUserTable

/** A pushed record, checked. [updatedAt] is by the PC's clock. */
class SyncChange(
    val index: Int,
    val kind: SyncKind,
    val key: String,
    val entry: SyncEntryRef?,
    val id: JsonObject,
    val state: SyncState,
    val base: Long,
    val details: kotlinx.serialization.json.JsonElement?,
) {
    fun toRecord() =
        SyncRecordDto(
            kind = kind.wire,
            key = key,
            entry = entry,
            id = id,
            value = state.value,
            deleted = state.deleted,
            updatedAt = state.updatedAt,
            details = details,
        )
}

class SyncRefusedException(
    val reason: String,
) : Exception(reason)

enum class SyncApplyOutcome {
    DONE,

    /** Progress for a chapter the source hasn't listed (yet), kept until it is. */
    PENDING,

    /** An image whose file the PC doesn't have; kept until the phone sends it. */
    WAITING_FOR_FILE,
}

/** Writes a merged record into our tables and Suwayomi's. Runs inside the caller's transaction. */
object SyncApply {
    private val sha256Pattern = Regex("[0-9a-f]{64}")
    private const val MAX_CATEGORY_NAME = 64

    fun apply(
        userId: Int,
        change: SyncChange,
        result: SyncState,
    ): SyncApplyOutcome {
        val value = result.value ?: JsonObject(emptyMap())
        return when (change.kind) {
            SyncKind.LIBRARY -> library(userId, change, result, value)
            SyncKind.CATEGORY -> category(userId, change, result, value)
            SyncKind.CATEGORY_ENTRY -> categoryEntry(userId, change, result)
            SyncKind.PROGRESS -> progress(userId, change, result, value)
            SyncKind.BOOKMARK_TYPE -> bookmarkType(change, result)
            SyncKind.BOOKMARK -> bookmark(userId, change, result)
            SyncKind.NOTE -> note(userId, change, result, value)
            SyncKind.COLLECTION -> collection(userId, change, result, value)
            SyncKind.COLLECTION_ITEM -> collectionItem(userId, change, result)
            SyncKind.IMAGE -> image(userId, change, result, value)
            SyncKind.MATCH -> match(change, result, value)
        }
    }

    fun findEntry(entry: SyncEntryRef): Int? {
        val source = entry.source.toLongOrNull() ?: throw SyncRefusedException("bad-entry")
        return MangaTable
            .selectAll()
            .where { (MangaTable.sourceReference eq source) and (MangaTable.url eq entry.url) }
            .firstOrNull()
            ?.get(MangaTable.id)
            ?.value
    }

    /** Finds the entry, or adds it by source, url and title as a backup restore does, even without its source. */
    fun findOrCreateEntry(entry: SyncEntryRef): Int {
        findEntry(entry)?.let { return it }
        if (entry.url.isBlank() || entry.url.length > 2048) throw SyncRefusedException("bad-entry")
        return MangaTable
            .insertAndGetId {
                it[url] = entry.url
                it[title] = entry.title.ifBlank { entry.url }
                it[sourceReference] = entry.source.toLong()
                it[initialized] = false
                it[memo] = kotlinx.serialization.json.JsonObject(emptyMap())
            }.value
    }

    private fun entryOf(change: SyncChange) = change.entry ?: throw SyncRefusedException("no-entry")

    private fun library(
        userId: Int,
        change: SyncChange,
        result: SyncState,
        value: JsonObject,
    ): SyncApplyOutcome {
        if (result.deleted) {
            val mangaId = findEntry(entryOf(change)) ?: return SyncApplyOutcome.DONE
            MangaUserTable.update({ (MangaUserTable.user eq userId) and (MangaUserTable.manga eq mangaId) }) {
                it[inLibrary] = false
            }
            return SyncApplyOutcome.DONE
        }
        val mangaId = findOrCreateEntry(entryOf(change))
        val addedAt = (value.long("addedAt") ?: 0).takeIf { it > 0 } ?: result.updatedAt
        MangaUserTable.upsert(MangaUserTable.user, MangaUserTable.manga) {
            it[MangaUserTable.user] = userId
            it[MangaUserTable.manga] = mangaId
            it[MangaUserTable.inLibrary] = true
            it[MangaUserTable.inLibraryAt] = addedAt / 1000
        }
        return SyncApplyOutcome.DONE
    }

    fun findCategory(
        userId: Int,
        name: String,
    ): Int? =
        CategoryTable
            .selectAll()
            .where { (CategoryTable.user eq userId) and (CategoryTable.isDefaultCategory eq false) }
            .firstOrNull { it[CategoryTable.name].equals(name.trim(), ignoreCase = true) }
            ?.get(CategoryTable.id)
            ?.value

    private fun createCategory(
        userId: Int,
        name: String,
    ): Int {
        val trimmed = name.trim()
        if (trimmed.isEmpty() || trimmed.length > MAX_CATEGORY_NAME || trimmed.equals(Category.DEFAULT_CATEGORY_NAME, true)) {
            throw SyncRefusedException("bad-name")
        }
        return Category.createCategory(userId, trimmed)
    }

    private fun category(
        userId: Int,
        change: SyncChange,
        result: SyncState,
        value: JsonObject,
    ): SyncApplyOutcome {
        val name = change.id.string("name") ?: throw SyncRefusedException("bad-id")
        val existing = findCategory(userId, name)
        if (result.deleted) {
            existing?.let { Category.removeCategory(userId, it) }
            return SyncApplyOutcome.DONE
        }
        val categoryId = existing ?: createCategory(userId, name)
        val order = value.long("order")?.toInt() ?: return SyncApplyOutcome.DONE
        if (order > 0) Category.moveCategoryToPosition(userId, categoryId, order)
        return SyncApplyOutcome.DONE
    }

    private fun categoryEntry(
        userId: Int,
        change: SyncChange,
        result: SyncState,
    ): SyncApplyOutcome {
        val name = change.id.string("category") ?: throw SyncRefusedException("bad-id")
        if (result.deleted) {
            val mangaId = findEntry(entryOf(change)) ?: return SyncApplyOutcome.DONE
            val categoryId = findCategory(userId, name) ?: return SyncApplyOutcome.DONE
            CategoryManga.removeMangaFromCategory(userId, mangaId, categoryId)
            return SyncApplyOutcome.DONE
        }
        val mangaId = findOrCreateEntry(entryOf(change))
        // the category comes back if it was deleted before this entry was added to it
        val categoryId = findCategory(userId, name) ?: createCategory(userId, name)
        CategoryManga.addMangaToCategory(userId, mangaId, categoryId)
        return SyncApplyOutcome.DONE
    }

    /** The entry's chapters with the url, or else with the chapter number; empty when the source has neither. */
    fun progressChapters(
        mangaId: Int,
        chapterUrl: String,
        chapterNumber: Double?,
    ): List<Int> {
        val chapters = ChapterTable.selectAll().where { ChapterTable.manga eq mangaId }.toList()
        val byUrl = chapters.filter { it[ChapterTable.url] == chapterUrl }
        if (byUrl.isNotEmpty()) return byUrl.map { it[ChapterTable.id].value }
        if (chapterNumber == null || chapterNumber < 0) return emptyList()
        val number = normalizeChapterNumber(chapterNumber)
        return chapters
            .filter { normalizeChapterNumber(it[ChapterTable.chapter_number].toDouble()) == number }
            .map { it[ChapterTable.id].value }
    }

    private fun progress(
        userId: Int,
        change: SyncChange,
        result: SyncState,
        value: JsonObject,
    ): SyncApplyOutcome {
        if (result.deleted) return SyncApplyOutcome.DONE
        val chapterUrl = change.id.string("chapterUrl") ?: throw SyncRefusedException("bad-id")
        val mangaId = findOrCreateEntry(entryOf(change))
        val chapterIds = progressChapters(mangaId, chapterUrl, value.double("chapterNumber"))
        if (chapterIds.isEmpty()) return SyncApplyOutcome.PENDING
        applyProgress(userId, chapterIds, result)
        return SyncApplyOutcome.DONE
    }

    /** Merges the progress into each chapter by the rules, as the chapters found by number may differ from each other. */
    fun applyProgress(
        userId: Int,
        chapterIds: List<Int>,
        result: SyncState,
    ) {
        val current =
            ChapterUserTable
                .selectAll()
                .where { ChapterUserTable.user eq userId }
                .filter { it[ChapterUserTable.chapter].value in chapterIds }
                .associateBy { it[ChapterUserTable.chapter].value }
        chapterIds.forEach { chapterId ->
            val row = current[chapterId]
            val pcState =
                row?.let {
                    SyncState(
                        SyncScanner.progressValue(
                            -1.0,
                            it[ChapterUserTable.isRead],
                            it[ChapterUserTable.lastPageRead],
                            it[ChapterUserTable.lastReadAt] * 1000,
                        ),
                        0,
                        false,
                    )
                }
            val merged = SyncRules.merge(SyncKind.PROGRESS, pcState, result).value ?: return@forEach
            val read = merged.bool("read") == true
            ChapterUserTable.upsert(ChapterUserTable.user, ChapterUserTable.chapter) {
                it[ChapterUserTable.user] = userId
                it[ChapterUserTable.chapter] = chapterId
                it[ChapterUserTable.isRead] = read
                // a read chapter keeps Suwayomi's last page; the sync just shows it as 0
                if (!read) it[ChapterUserTable.lastPageRead] = (merged.long("lastPageRead") ?: 0).toInt()
                it[ChapterUserTable.lastReadAt] = (merged.long("lastReadAt") ?: 0) / 1000
            }
        }
    }

    fun findType(name: String): Int? =
        DuskreaderBookmarkTypeTable
            .selectAll()
            .firstOrNull { it[DuskreaderBookmarkTypeTable.name].equals(name.trim(), ignoreCase = true) }
            ?.get(DuskreaderBookmarkTypeTable.id)
            ?.value

    private fun bookmarkType(
        change: SyncChange,
        result: SyncState,
    ): SyncApplyOutcome {
        val name = change.id.string("name") ?: throw SyncRefusedException("bad-id")
        if (result.deleted) {
            if (name.isEmpty()) throw SyncRefusedException("favorite")
            findType(name)?.let { BookmarkRepository.deleteType(it) }
            return SyncApplyOutcome.DONE
        }
        if (name.isEmpty()) return SyncApplyOutcome.DONE
        val (created, _) = BookmarkRepository.createType(name)
        if (created == CreateBookmarkTypeResult.INVALID) throw SyncRefusedException("bad-name")
        return SyncApplyOutcome.DONE
    }

    private fun target(
        mangaId: Int,
        id: JsonObject,
    ): BookmarkTarget {
        val chapterNumber = id.double("chapterNumber") ?: throw SyncRefusedException("bad-id")
        val sceneId = id.long("sceneId") ?: BookmarkTarget.CHAPTER
        return BookmarkTarget(mangaId, normalizeChapterNumber(chapterNumber), sceneId)
    }

    private fun bookmark(
        userId: Int,
        change: SyncChange,
        result: SyncState,
    ): SyncApplyOutcome {
        val typeName = change.id.string("type") ?: throw SyncRefusedException("bad-id")
        val mangaId =
            if (result.deleted) findEntry(entryOf(change)) ?: return SyncApplyOutcome.DONE else findOrCreateEntry(entryOf(change))
        val target = target(mangaId, change.id)
        val current =
            BookmarkRepository
                .bookmarks(userId, listOf(mangaId))
                .find { it.target == target }
                ?.typeIds
                .orEmpty()
        val typeId =
            findType(typeName)
                ?: if (result.deleted) {
                    return SyncApplyOutcome.DONE
                } else {
                    BookmarkRepository.createType(typeName).second?.id ?: throw SyncRefusedException("bad-name")
                }
        val types = if (result.deleted) current - typeId else current + typeId
        if (types != current) BookmarkRepository.setBookmark(userId, target, types)
        return SyncApplyOutcome.DONE
    }

    private fun note(
        userId: Int,
        change: SyncChange,
        result: SyncState,
        value: JsonObject,
    ): SyncApplyOutcome {
        val chapterNumber = change.id.double("chapterNumber") ?: throw SyncRefusedException("bad-id")
        val text = if (result.deleted) "" else value.string("text").orEmpty()
        if (text.trim().length > MemoryRepository.MAX_NOTE_LENGTH) throw SyncRefusedException("too-long")
        val mangaId = if (text.isBlank()) findEntry(entryOf(change)) ?: return SyncApplyOutcome.DONE else findOrCreateEntry(entryOf(change))
        MemoryRepository.setNote(userId, mangaId, chapterNumber, text)
        return SyncApplyOutcome.DONE
    }

    fun findCollection(
        userId: Int,
        name: String,
    ): Int? = CollectionRepository.collections(userId).firstOrNull { it.name.equals(name.trim(), ignoreCase = true) }?.id

    private fun findOrCreateCollection(
        userId: Int,
        name: String,
    ): Int =
        findCollection(userId, name)
            ?: CollectionRepository.create(userId, name).second
            ?: throw SyncRefusedException("bad-name")

    private fun collection(
        userId: Int,
        change: SyncChange,
        result: SyncState,
        value: JsonObject,
    ): SyncApplyOutcome {
        val name = change.id.string("name") ?: throw SyncRefusedException("bad-id")
        if (result.deleted) {
            findCollection(userId, name)?.let { CollectionRepository.delete(userId, it) }
            return SyncApplyOutcome.DONE
        }
        val collectionId = findOrCreateCollection(userId, name)
        val order = value.long("order")?.toInt()
        if (order != null && order > 0) {
            val ids =
                CollectionRepository
                    .collections(userId)
                    .map { it.id }
                    .filter { it != collectionId }
                    .toMutableList()
            ids.add((order - 1).coerceAtMost(ids.size), collectionId)
            CollectionRepository.reorder(userId, ids)
        }
        return SyncApplyOutcome.DONE
    }

    /** Puts a collection's items in the order of its value, once its items are there. */
    fun orderCollectionItems(
        userId: Int,
        name: String,
        value: JsonObject,
    ) {
        val collectionId = findCollection(userId, name) ?: return
        val items = value["items"] as? JsonArray ?: return
        val targets =
            items.mapNotNull { element ->
                val item = element as? JsonObject ?: return@mapNotNull null
                val entry =
                    (item["entry"] as? JsonObject)?.let {
                        runCatching { syncJson.decodeFromJsonElement(SyncEntryRef.serializer(), it) }.getOrNull()
                    } ?: return@mapNotNull null
                val mangaId = runCatching { findEntry(entry) }.getOrNull() ?: return@mapNotNull null
                runCatching { target(mangaId, item) }.getOrNull()
            }
        CollectionRepository.reorderItems(userId, collectionId, targets)
    }

    private fun collectionItem(
        userId: Int,
        change: SyncChange,
        result: SyncState,
    ): SyncApplyOutcome {
        val name = change.id.string("collection") ?: throw SyncRefusedException("bad-id")
        if (result.deleted) {
            val mangaId = findEntry(entryOf(change)) ?: return SyncApplyOutcome.DONE
            val collectionId = findCollection(userId, name) ?: return SyncApplyOutcome.DONE
            CollectionRepository.remove(userId, collectionId, listOf(target(mangaId, change.id)))
            return SyncApplyOutcome.DONE
        }
        val mangaId = findOrCreateEntry(entryOf(change))
        val collectionId = findOrCreateCollection(userId, name)
        // the bookmarks came first; anything still without one is bookmarked with the type used last, as in the app
        CollectionRepository.add(userId, collectionId, listOf(target(mangaId, change.id)))
        return SyncApplyOutcome.DONE
    }

    /** The user's image with this sync id. */
    fun imageBySyncId(
        userId: Int,
        syncId: String,
    ): Int? =
        (DuskreaderSyncImageTable innerJoin DuskreaderChapterImageTable)
            .selectAll()
            .where { (DuskreaderSyncImageTable.syncId eq syncId) and (DuskreaderChapterImageTable.user eq userId) }
            .firstOrNull()
            ?.get(DuskreaderChapterImageTable.id)
            ?.value

    /** The name of a file the user already has with this hash, for a new image of the same file. */
    fun fileWithHash(
        userId: Int,
        sha256: String,
    ): String? =
        (DuskreaderSyncImageTable innerJoin DuskreaderChapterImageTable)
            .selectAll()
            .where { (DuskreaderSyncImageTable.sha256 eq sha256) and (DuskreaderChapterImageTable.user eq userId) }
            .map { it[DuskreaderChapterImageTable.fileName] }
            .firstOrNull { ImageStore.file(it) != null }

    private fun crop(value: JsonObject): ImageCrop {
        val crop = value["crop"] as? JsonObject ?: return ImageCrop()
        return ImageCrop(
            crop.double("left") ?: 0.0,
            crop.double("top") ?: 0.0,
            crop.double("right") ?: 1.0,
            crop.double("bottom") ?: 1.0,
        ).also { if (!it.isValid) throw SyncRefusedException("bad-crop") }
    }

    private fun image(
        userId: Int,
        change: SyncChange,
        result: SyncState,
        value: JsonObject,
    ): SyncApplyOutcome {
        val syncId = change.id.string("syncId")?.takeIf { it.length in 1..36 } ?: throw SyncRefusedException("bad-id")
        val existing = imageBySyncId(userId, syncId)
        if (result.deleted) {
            existing?.let { MemoryRepository.deleteImage(userId, it) }
            return SyncApplyOutcome.DONE
        }
        val chapterNumber = normalizeChapterNumber(value.double("chapterNumber") ?: throw SyncRefusedException("bad-value"))
        val crop = crop(value)
        if (existing != null) {
            DuskreaderChapterImageTable.update({ DuskreaderChapterImageTable.id eq existing }) {
                it[this.chapterNumber] = chapterNumber
                it[page] = value.long("page")?.toInt()
                it[pageOffset] = value.double("pageOffset")
                it[cropLeft] = crop.left
                it[cropTop] = crop.top
                it[cropRight] = crop.right
                it[cropBottom] = crop.bottom
                it[isFlipped] = value.bool("flipped") == true
            }
            return SyncApplyOutcome.DONE
        }
        val sha256 = value.string("sha256")?.lowercase()?.takeIf { sha256Pattern.matches(it) } ?: throw SyncRefusedException("bad-value")
        val fileName = fileWithHash(userId, sha256) ?: return SyncApplyOutcome.WAITING_FOR_FILE
        insertImage(userId, findOrCreateEntry(entryOf(change)), syncId, sha256, fileName, value, crop)
        return SyncApplyOutcome.DONE
    }

    fun insertImage(
        userId: Int,
        mangaId: Int,
        syncId: String,
        sha256: String,
        fileName: String,
        value: JsonObject,
        crop: ImageCrop = crop(value),
    ) {
        val imageId =
            DuskreaderChapterImageTable.insertAndGetId {
                it[user] = userId
                it[manga] = mangaId
                it[chapterNumber] = normalizeChapterNumber(value.double("chapterNumber") ?: 0.0)
                it[this.fileName] = fileName
                it[page] = value.long("page")?.toInt()
                it[pageOffset] = value.double("pageOffset")
                it[cropLeft] = crop.left
                it[cropTop] = crop.top
                it[cropRight] = crop.right
                it[cropBottom] = crop.bottom
                it[isFlipped] = value.bool("flipped") == true
                it[createdAt] = value.long("createdAt")?.takeIf { time -> time > 0 } ?: System.currentTimeMillis()
            }
        DuskreaderSyncImageTable.insert {
            it[image] = imageId
            it[this.syncId] = syncId
            it[this.sha256] = sha256
        }
    }

    private fun match(
        change: SyncChange,
        result: SyncState,
        value: JsonObject,
    ): SyncApplyOutcome {
        if (result.deleted) return SyncApplyOutcome.DONE
        val mangaId = findOrCreateEntry(entryOf(change))
        val seriesId = value.long("seriesId")
        if (seriesId == null) {
            PornhwaDbMatchRepository.removeMatch(mangaId)
            return SyncApplyOutcome.DONE
        }
        PornhwaDbMatchRepository.link(mangaId, seriesId)
        // characters and scenes are stored only where there are none, so no PornhwaDB requests are added
        val details =
            change.details?.let { runCatching { syncJson.decodeFromJsonElement(PornhwaDbDetails.serializer(), it) }.getOrNull() }
        if (details != null && details.seriesId == seriesId && PornhwaDbMatchRepository.get(mangaId)?.details == null) {
            PornhwaDbMatchRepository.saveDetails(mangaId, details, System.currentTimeMillis())
        }
        return SyncApplyOutcome.DONE
    }
}
