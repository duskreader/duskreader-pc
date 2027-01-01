/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.sync

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.jetbrains.exposed.v1.core.SortOrder
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.greater
import org.jetbrains.exposed.v1.core.inList
import org.jetbrains.exposed.v1.core.or
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.selectAll
import suwayomi.tachidesk.duskreader.PornhwaDbMatchTable
import suwayomi.tachidesk.duskreader.saved.DuskreaderBookmarkTable
import suwayomi.tachidesk.duskreader.saved.DuskreaderBookmarkTypeTable
import suwayomi.tachidesk.duskreader.saved.DuskreaderChapterImageTable
import suwayomi.tachidesk.duskreader.saved.DuskreaderChapterNoteTable
import suwayomi.tachidesk.duskreader.saved.DuskreaderCollectionItemTable
import suwayomi.tachidesk.duskreader.saved.DuskreaderCollectionTable
import suwayomi.tachidesk.duskreader.saved.ImageStore
import suwayomi.tachidesk.duskreader.saved.normalizeChapterNumber
import suwayomi.tachidesk.manga.model.table.CategoryMangaTable
import suwayomi.tachidesk.manga.model.table.CategoryTable
import suwayomi.tachidesk.manga.model.table.ChapterTable
import suwayomi.tachidesk.manga.model.table.ChapterUserTable
import suwayomi.tachidesk.manga.model.table.MangaTable
import suwayomi.tachidesk.manga.model.table.MangaUserTable
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/** A record as the PC has it now. */
class SyncItem(
    val kind: SyncKind,
    val entry: SyncEntryRef?,
    val id: JsonObject,
    val value: JsonObject,
    val mangaId: Int?,
    /** When it changed, if the data says so (Suwayomi's last_modified_at, in milliseconds). */
    val timeHint: Long? = null,
    val details: JsonElement? = null,
) {
    val key: String = SyncKeys.key(kind, entry, id) ?: error("A scanned ${kind.wire} record has no key")
    val hash: String = SyncKeys.hash(value)

    fun identity(): JsonObject = identityOf(entry, id)

    companion object {
        fun identityOf(
            entry: SyncEntryRef?,
            id: JsonObject,
        ): JsonObject =
            JsonObject(
                buildMap {
                    if (entry != null) put("entry", syncJson.encodeToJsonElement(SyncEntryRef.serializer(), entry))
                    put("id", id)
                },
            )
    }
}

class SyncScan(
    val items: Map<String, SyncItem>,
    /** When a record that is gone went, where the data says so: an entry removed from the library, say. */
    val deletionHints: Map<String, Long>,
)

/**
 * Remembers when our repositories changed something, for each user, kind and entry, so the next scan stamps the
 * change with that time instead of the time of the scan. Kept in memory: after a restart the scan's time is used.
 */
object SyncTouches {
    private const val MAX_SIZE = 20_000
    private const val KEEP_MILLIS = 24L * 60 * 60 * 1000
    private val touches = ConcurrentHashMap<String, Long>()

    /** [userId] null is every user, for what all users share (bookmark types, PornhwaDB matches). */
    fun touch(
        userId: Int?,
        kind: SyncKind,
        mangaId: Int? = null,
    ) {
        val now = System.currentTimeMillis()
        touches["${userId ?: 0}/${kind.wire}/${mangaId ?: 0}"] = now
        if (touches.size > MAX_SIZE) touches.entries.removeIf { it.value < now - KEEP_MILLIS }
    }

    fun touchedAt(
        userId: Int,
        kind: SyncKind,
        mangaId: Int?,
    ): Long? =
        listOfNotNull(
            touches["$userId/${kind.wire}/${mangaId ?: 0}"],
            touches["0/${kind.wire}/${mangaId ?: 0}"],
        ).maxOrNull()
}

/** Reads what a user has now of every synced kind. Runs inside the caller's transaction. */
object SyncScanner {
    private const val SECOND = 1000L

    fun scan(userId: Int): SyncScan {
        val items = mutableListOf<SyncItem>()
        val deletionHints = mutableMapOf<String, Long>()

        val mangaUser =
            MangaUserTable
                .selectAll()
                .where { MangaUserTable.user eq userId }
                .associate {
                    it[MangaUserTable.manga].value to
                        Triple(it[MangaUserTable.inLibrary], it[MangaUserTable.inLibraryAt], it[MangaUserTable.lastModifiedAt])
                }
        val libraryIds = mangaUser.filterValues { it.first }.keys

        val bookmarkRows = DuskreaderBookmarkTable.selectAll().where { DuskreaderBookmarkTable.user eq userId }.toList()
        val noteRows = DuskreaderChapterNoteTable.selectAll().where { DuskreaderChapterNoteTable.user eq userId }.toList()
        val imageRows = DuskreaderChapterImageTable.selectAll().where { DuskreaderChapterImageTable.user eq userId }.toList()
        val itemRows =
            DuskreaderCollectionItemTable
                .selectAll()
                .where { DuskreaderCollectionItemTable.user eq userId }
                .orderBy(DuskreaderCollectionItemTable.sort to SortOrder.ASC)
                .toList()
        val categoryEntryRows =
            (CategoryMangaTable innerJoin CategoryTable)
                .selectAll()
                .where { (CategoryMangaTable.user eq userId) and (CategoryTable.isDefaultCategory eq false) }
                .toList()

        val mangaIds =
            libraryIds + mangaUser.keys + bookmarkRows.map { it[DuskreaderBookmarkTable.manga].value } +
                noteRows.map { it[DuskreaderChapterNoteTable.manga].value } +
                imageRows.map { it[DuskreaderChapterImageTable.manga].value } +
                itemRows.map { it[DuskreaderCollectionItemTable.manga].value } +
                categoryEntryRows.map { it[CategoryMangaTable.manga].value }
        val entries = entryRefs(mangaIds.toSet())

        // library: an entry removed from it keeps its row, whose last_modified_at says when
        mangaUser.forEach { (mangaId, state) ->
            val entry = entries[mangaId] ?: return@forEach
            val (inLibrary, inLibraryAt, lastModifiedAt) = state
            if (inLibrary) {
                items +=
                    SyncItem(
                        SyncKind.LIBRARY,
                        entry,
                        JsonObject(emptyMap()),
                        JsonObject(mapOf("addedAt" to JsonPrimitive(inLibraryAt * SECOND))),
                        mangaId,
                        timeHint = lastModifiedAt.takeIf { it > 0 }?.times(SECOND),
                    )
            } else if (lastModifiedAt > 0) {
                SyncKeys.key(SyncKind.LIBRARY, entry, JsonObject(emptyMap()))?.let { deletionHints[it] = lastModifiedAt * SECOND }
            }
        }

        // categories, by name, with their place among the user's own categories
        val categories =
            CategoryTable
                .selectAll()
                .where { (CategoryTable.user eq userId) and (CategoryTable.isDefaultCategory eq false) }
                .orderBy(CategoryTable.order to SortOrder.ASC, CategoryTable.id to SortOrder.ASC)
                .toList()
        categories.forEachIndexed { index, row ->
            items +=
                SyncItem(
                    SyncKind.CATEGORY,
                    null,
                    JsonObject(mapOf("name" to JsonPrimitive(row[CategoryTable.name]))),
                    JsonObject(mapOf("order" to JsonPrimitive(index + 1))),
                    null,
                    timeHint = row[CategoryTable.lastModifiedAt].takeIf { it > 0 }?.times(SECOND),
                )
        }

        // entries in categories: Suwayomi bumps the entry's last_modified_at when they change
        categoryEntryRows.forEach { row ->
            val mangaId = row[CategoryMangaTable.manga].value
            val entry = entries[mangaId] ?: return@forEach
            items +=
                SyncItem(
                    SyncKind.CATEGORY_ENTRY,
                    entry,
                    JsonObject(mapOf("category" to JsonPrimitive(row[CategoryTable.name]))),
                    JsonObject(emptyMap()),
                    mangaId,
                    timeHint = mangaUser[mangaId]?.third?.takeIf { it > 0 }?.times(SECOND),
                )
        }
        mangaUser.forEach { (mangaId, state) ->
            if (state.third > 0) deletionHints["categoryEntry/$mangaId"] = state.third * SECOND
        }

        // progress of the chapters in the library that were opened or read
        if (libraryIds.isNotEmpty()) {
            (ChapterUserTable innerJoin ChapterTable)
                .selectAll()
                .where {
                    (ChapterUserTable.user eq userId) and
                        (ChapterTable.manga inList libraryIds) and
                        (
                            (ChapterUserTable.isRead eq true) or
                                (ChapterUserTable.lastPageRead greater 0) or
                                (ChapterUserTable.lastReadAt greater 0L)
                        )
                }.forEach { row ->
                    val mangaId = row[ChapterTable.manga].value
                    val entry = entries[mangaId] ?: return@forEach
                    val read = row[ChapterUserTable.isRead]
                    items +=
                        SyncItem(
                            SyncKind.PROGRESS,
                            entry,
                            JsonObject(mapOf("chapterUrl" to JsonPrimitive(row[ChapterTable.url]))),
                            progressValue(
                                normalizeChapterNumber(row[ChapterTable.chapter_number].toDouble()),
                                read,
                                if (read) 0 else row[ChapterUserTable.lastPageRead],
                                row[ChapterUserTable.lastReadAt] * SECOND,
                            ),
                            mangaId,
                            timeHint = row[ChapterUserTable.lastModifiedAt].takeIf { it > 0 }?.times(SECOND),
                        )
                }
        }

        // bookmark types, shared by all users
        val typeNames =
            DuskreaderBookmarkTypeTable.selectAll().associate {
                it[DuskreaderBookmarkTypeTable.id].value to it[DuskreaderBookmarkTypeTable.name]
            }
        typeNames.values.forEach { name ->
            items +=
                SyncItem(
                    SyncKind.BOOKMARK_TYPE,
                    null,
                    JsonObject(mapOf("name" to JsonPrimitive(name))),
                    JsonObject(emptyMap()),
                    null,
                    timeHint = SyncTouches.touchedAt(userId, SyncKind.BOOKMARK_TYPE, null),
                )
        }

        bookmarkRows.forEach { row ->
            val mangaId = row[DuskreaderBookmarkTable.manga].value
            val entry = entries[mangaId] ?: return@forEach
            val typeName = typeNames[row[DuskreaderBookmarkTable.type].value] ?: return@forEach
            items +=
                SyncItem(
                    SyncKind.BOOKMARK,
                    entry,
                    targetId(row[DuskreaderBookmarkTable.chapterNumber], row[DuskreaderBookmarkTable.sceneId], "type" to typeName),
                    JsonObject(emptyMap()),
                    mangaId,
                    timeHint = SyncTouches.touchedAt(userId, SyncKind.BOOKMARK, mangaId),
                )
        }

        noteRows.forEach { row ->
            val mangaId = row[DuskreaderChapterNoteTable.manga].value
            val entry = entries[mangaId] ?: return@forEach
            items +=
                SyncItem(
                    SyncKind.NOTE,
                    entry,
                    JsonObject(mapOf("chapterNumber" to JsonPrimitive(row[DuskreaderChapterNoteTable.chapterNumber]))),
                    JsonObject(mapOf("text" to JsonPrimitive(row[DuskreaderChapterNoteTable.text]))),
                    mangaId,
                    timeHint = SyncTouches.touchedAt(userId, SyncKind.NOTE, mangaId),
                )
        }

        // collections, with their place and the order of their items as one value
        val collections =
            DuskreaderCollectionTable
                .selectAll()
                .where { DuskreaderCollectionTable.user eq userId }
                .orderBy(DuskreaderCollectionTable.sort to SortOrder.ASC, DuskreaderCollectionTable.id to SortOrder.ASC)
                .toList()
        val collectionNames = collections.associate { it[DuskreaderCollectionTable.id].value to it[DuskreaderCollectionTable.name] }
        val itemsByCollection = itemRows.groupBy { it[DuskreaderCollectionItemTable.collection].value }
        collections.forEachIndexed { index, row ->
            val collectionId = row[DuskreaderCollectionTable.id].value
            val order =
                itemsByCollection[collectionId].orEmpty().mapNotNull { item ->
                    val entry = entries[item[DuskreaderCollectionItemTable.manga].value] ?: return@mapNotNull null
                    JsonObject(
                        mapOf(
                            "entry" to syncJson.encodeToJsonElement(SyncEntryRef.serializer(), entry.copy(title = "")),
                            "chapterNumber" to JsonPrimitive(item[DuskreaderCollectionItemTable.chapterNumber]),
                            "sceneId" to JsonPrimitive(item[DuskreaderCollectionItemTable.sceneId]),
                        ),
                    )
                }
            items +=
                SyncItem(
                    SyncKind.COLLECTION,
                    null,
                    JsonObject(mapOf("name" to JsonPrimitive(row[DuskreaderCollectionTable.name]))),
                    JsonObject(mapOf("order" to JsonPrimitive(index + 1), "items" to JsonArray(order))),
                    null,
                    timeHint = SyncTouches.touchedAt(userId, SyncKind.COLLECTION, null),
                )
        }
        itemRows.forEach { row ->
            val mangaId = row[DuskreaderCollectionItemTable.manga].value
            val entry = entries[mangaId] ?: return@forEach
            val collectionName = collectionNames[row[DuskreaderCollectionItemTable.collection].value] ?: return@forEach
            items +=
                SyncItem(
                    SyncKind.COLLECTION_ITEM,
                    entry,
                    targetId(
                        row[DuskreaderCollectionItemTable.chapterNumber],
                        row[DuskreaderCollectionItemTable.sceneId],
                        "collection" to collectionName,
                    ),
                    JsonObject(emptyMap()),
                    mangaId,
                    timeHint = SyncTouches.touchedAt(userId, SyncKind.COLLECTION_ITEM, mangaId),
                )
        }

        // images whose file is there; each gets a sync id and the hash of its file at its first sync
        val syncImages =
            DuskreaderSyncImageTable
                .selectAll()
                .where { DuskreaderSyncImageTable.image inList imageRows.map { it[DuskreaderChapterImageTable.id].value } }
                .associate {
                    it[DuskreaderSyncImageTable.image].value to
                        (it[DuskreaderSyncImageTable.syncId] to it[DuskreaderSyncImageTable.sha256])
                }
        imageRows.forEach { row ->
            val imageId = row[DuskreaderChapterImageTable.id].value
            val mangaId = row[DuskreaderChapterImageTable.manga].value
            val entry = entries[mangaId] ?: return@forEach
            val (syncId, sha256) = syncImages[imageId] ?: assignSyncId(imageId, row[DuskreaderChapterImageTable.fileName]) ?: return@forEach
            items +=
                SyncItem(
                    SyncKind.IMAGE,
                    entry,
                    JsonObject(mapOf("syncId" to JsonPrimitive(syncId))),
                    JsonObject(
                        mapOf(
                            "sha256" to JsonPrimitive(sha256),
                            "fileType" to JsonPrimitive(row[DuskreaderChapterImageTable.fileName].substringAfterLast('.').lowercase()),
                            "chapterNumber" to JsonPrimitive(row[DuskreaderChapterImageTable.chapterNumber]),
                            "page" to JsonPrimitive(row[DuskreaderChapterImageTable.page]),
                            "pageOffset" to JsonPrimitive(row[DuskreaderChapterImageTable.pageOffset]),
                            "crop" to
                                JsonObject(
                                    mapOf(
                                        "left" to JsonPrimitive(row[DuskreaderChapterImageTable.cropLeft]),
                                        "top" to JsonPrimitive(row[DuskreaderChapterImageTable.cropTop]),
                                        "right" to JsonPrimitive(row[DuskreaderChapterImageTable.cropRight]),
                                        "bottom" to JsonPrimitive(row[DuskreaderChapterImageTable.cropBottom]),
                                    ),
                                ),
                            "flipped" to JsonPrimitive(row[DuskreaderChapterImageTable.isFlipped]),
                            "createdAt" to JsonPrimitive(row[DuskreaderChapterImageTable.createdAt]),
                        ),
                    ),
                    mangaId,
                    timeHint = SyncTouches.touchedAt(userId, SyncKind.IMAGE, mangaId),
                )
        }

        // PornhwaDB matches of the entries in the library; the stored details travel along but aren't compared
        if (libraryIds.isNotEmpty()) {
            PornhwaDbMatchTable.selectAll().where { PornhwaDbMatchTable.manga inList libraryIds }.forEach { row ->
                val mangaId = row[PornhwaDbMatchTable.manga].value
                val entry = entries[mangaId] ?: return@forEach
                val details = row[PornhwaDbMatchTable.details]
                items +=
                    SyncItem(
                        SyncKind.MATCH,
                        entry,
                        JsonObject(emptyMap()),
                        JsonObject(
                            mapOf(
                                "seriesId" to (row[PornhwaDbMatchTable.seriesId]?.let(::JsonPrimitive) ?: JsonNull),
                                "hasDetails" to JsonPrimitive(details != null),
                            ),
                        ),
                        mangaId,
                        timeHint = SyncTouches.touchedAt(userId, SyncKind.MATCH, mangaId),
                        details = details?.let { runCatching { syncJson.parseToJsonElement(it) }.getOrNull() },
                    )
            }
        }

        return SyncScan(items.associateBy { it.key }, deletionHints)
    }

    fun progressValue(
        chapterNumber: Double,
        read: Boolean,
        lastPageRead: Int,
        lastReadAt: Long,
    ) = JsonObject(
        mapOf(
            "chapterNumber" to JsonPrimitive(chapterNumber),
            "read" to JsonPrimitive(read),
            "lastPageRead" to JsonPrimitive(lastPageRead),
            "lastReadAt" to JsonPrimitive(lastReadAt),
        ),
    )

    private fun targetId(
        chapterNumber: Double,
        sceneId: Long,
        name: Pair<String, String>,
    ) = JsonObject(
        mapOf(
            "chapterNumber" to JsonPrimitive(chapterNumber),
            "sceneId" to JsonPrimitive(sceneId),
            name.first to JsonPrimitive(name.second),
        ),
    )

    fun entryRefs(mangaIds: Set<Int>): Map<Int, SyncEntryRef> {
        if (mangaIds.isEmpty()) return emptyMap()
        return MangaTable
            .select(MangaTable.id, MangaTable.sourceReference, MangaTable.url, MangaTable.title)
            .where { MangaTable.id inList mangaIds }
            .associate {
                it[MangaTable.id].value to SyncEntryRef(it[MangaTable.sourceReference].toString(), it[MangaTable.url], it[MangaTable.title])
            }
    }

    /** Gives an image a sync id and notes the hash of its file, or null when the file is gone. */
    private fun assignSyncId(
        imageId: Int,
        fileName: String,
    ): Pair<String, String>? {
        val file = ImageStore.file(fileName) ?: return null
        val sha256 =
            try {
                SyncKeys.sha256(file.readBytes())
            } catch (e: Exception) {
                return null
            }
        val syncId = UUID.randomUUID().toString()
        DuskreaderSyncImageTable.insert {
            it[image] = imageId
            it[this.syncId] = syncId
            it[this.sha256] = sha256
        }
        return syncId to sha256
    }
}
