/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.backup

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (tachiyomi.data.backup.RestoreRepositoryImpl.restoreSaved and restoreSeriesDetails,
// eu.kanade.tachiyomi.data.backup.restore.restorers.SavedRestorer and BackupDecoder).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import io.github.oshai.kotlinlogging.KotlinLogging
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.SerializationException
import kotlinx.serialization.protobuf.ProtoBuf
import org.jetbrains.exposed.v1.core.inList
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import suwayomi.tachidesk.duskreader.PornhwaDbCharacterData
import suwayomi.tachidesk.duskreader.PornhwaDbDetails
import suwayomi.tachidesk.duskreader.PornhwaDbMatchRepository
import suwayomi.tachidesk.duskreader.PornhwaDbSceneData
import suwayomi.tachidesk.duskreader.saved.BookmarkRepository
import suwayomi.tachidesk.duskreader.saved.BookmarkTarget
import suwayomi.tachidesk.duskreader.saved.CollectionNameResult
import suwayomi.tachidesk.duskreader.saved.CollectionRepository
import suwayomi.tachidesk.duskreader.saved.CreateBookmarkTypeResult
import suwayomi.tachidesk.duskreader.saved.DuskreaderChapterImageTable
import suwayomi.tachidesk.duskreader.saved.ExistingImageStatus
import suwayomi.tachidesk.duskreader.saved.ImageCrop
import suwayomi.tachidesk.duskreader.saved.ImageStore
import suwayomi.tachidesk.duskreader.saved.MemoryRepository
import suwayomi.tachidesk.duskreader.saved.normalizeChapterNumber
import suwayomi.tachidesk.manga.impl.backup.BackupFlags
import suwayomi.tachidesk.manga.impl.backup.proto.ProtoBackupImport
import suwayomi.tachidesk.manga.model.table.MangaTable
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.util.UUID
import java.util.zip.GZIPInputStream
import java.util.zip.GZIPOutputStream

enum class LibraryRestoreResult {
    /** The user didn't ask for Suwayomi's restore. */
    NOT_ASKED,
    RESTORED,
    FAILED,
}

/** What an import did. Every count is of this import only; nothing that was there before is removed or changed. */
data class DuskreaderImportResult(
    val libraryRestore: LibraryRestoreResult,
    /** Entries of the backup with bookmarks, notes, images or a PornhwaDB match. */
    val entries: Int,
    val entriesMatched: Int,
    /** Entries with data whose series isn't on the server (same source and url), so nothing of theirs was imported. */
    val entriesSkipped: Int,
    /** At most [DuskreaderBackupImport.MAX_LISTED] of them. */
    val skippedTitles: List<String>,
    val bookmarkTypesAdded: Int,
    /** Types with a name Duskreader PC doesn't accept, such as one longer than 100 characters. */
    val bookmarkTypesSkipped: Int,
    /** Chapters and scenes that were bookmarked, or got more types. */
    val bookmarksAdded: Int,
    val bookmarksAlreadyThere: Int,
    /** Bookmarks with none of the backup's types left, because their types were skipped. */
    val bookmarksSkipped: Int,
    val notesAdded: Int,
    val notesAlreadyThere: Int,
    /** Chapters that already had another note, which is kept as it is. */
    val notesKept: Int,
    val imagesAdded: Int,
    val imagesAlreadyThere: Int,
    /** Images whose file isn't in the images folder; importing again after copying them in adds them. */
    val imagesMissing: Int,
    /** At most [DuskreaderBackupImport.MAX_LISTED] file names. */
    val missingImageNames: List<String>,
    /** Images whose name the store doesn't accept, or whose file isn't an image it shows or is too large. */
    val imagesRefused: Int,
    val collectionsAdded: Int,
    val collectionsSkipped: Int,
    val collectionItemsAdded: Int,
    val collectionItemsAlreadyThere: Int,
    /** Items whose series isn't on the server, or that aren't bookmarked after the import. */
    val collectionItemsSkipped: Int,
    val seriesMatchesAdded: Int,
    /** Entries already matched (or whose match the user removed) on the PC, which stay as they are. */
    val seriesMatchesKept: Int,
)

/**
 * Imports what an Android Duskreader backup holds beyond Suwayomi's own restore: bookmark types, bookmarks, chapter
 * notes, collections, the details of saved images and the PornhwaDB matches. Entries are found by source and url,
 * like Suwayomi's restore does. Like the Android app, it only adds: a second import of the same file adds nothing, and
 * nothing is ever deleted or overwritten.
 */
object DuskreaderBackupImport {
    const val MAX_LISTED = 100

    /** Far above a real backup, but a limit for a file that unpacks into far more than it is. */
    const val MAX_UNPACKED_BYTES = 512 * 1024 * 1024

    private val logger = KotlinLogging.logger {}
    private val parser = ProtoBuf
    private val mutex = Mutex()

    /** Suwayomi's restore of the library only; the Android backup has no Suwayomi settings or client data. */
    private val libraryFlags =
        BackupFlags(
            includeManga = true,
            includeCategories = true,
            includeChapters = true,
            includeTracking = true,
            includeHistory = true,
            includeClientData = false,
            includeServerSettings = false,
            includeUserSettings = false,
        )

    class NotABackupException(
        cause: Throwable? = null,
    ) : IllegalArgumentException("This file isn't a Tachiyomi, Mihon or Duskreader backup", cause)

    /**
     * @param bytes the backup file, gzipped like the Android app writes it, or not
     * @param restoreLibraryFirst runs Suwayomi's own restore of the same file first, so entries that aren't on the
     *   server yet are added and get their bookmarks too
     */
    suspend fun importBackup(
        userId: Int,
        bytes: ByteArray,
        restoreLibraryFirst: Boolean,
    ): DuskreaderImportResult =
        mutex.withLock {
            val unpacked = unpack(bytes)
            // decoded before Suwayomi's restore, so a file that isn't a backup changes nothing
            val backup = decode(unpacked)
            val libraryRestore =
                if (restoreLibraryFirst) {
                    restoreLibrary(userId, if (isGzip(bytes)) bytes else gzip(unpacked))
                } else {
                    LibraryRestoreResult.NOT_ASKED
                }
            importDecoded(userId, backup, libraryRestore)
        }

    fun decode(unpacked: ByteArray): DuskreaderBackup =
        try {
            parser.decodeFromByteArray(DuskreaderBackup.serializer(), unpacked)
        } catch (e: SerializationException) {
            throw NotABackupException(e)
        } catch (e: IllegalArgumentException) {
            throw NotABackupException(e)
        } catch (e: IndexOutOfBoundsException) {
            throw NotABackupException(e)
        }

    fun isGzip(bytes: ByteArray) = bytes.size >= 2 && bytes[0] == 0x1F.toByte() && bytes[1] == 0x8B.toByte()

    /** Unzips a gzipped backup, like the Android app's BackupDecoder, and leaves any other one as it is. */
    fun unpack(bytes: ByteArray): ByteArray {
        if (!isGzip(bytes)) return bytes
        return try {
            GZIPInputStream(bytes.inputStream()).use { input ->
                val output = ByteArrayOutputStream()
                val buffer = ByteArray(64 * 1024)
                var total = 0L
                while (true) {
                    val read = input.read(buffer)
                    if (read < 0) break
                    total += read
                    if (total > MAX_UNPACKED_BYTES) throw NotABackupException()
                    output.write(buffer, 0, read)
                }
                output.toByteArray()
            }
        } catch (e: IOException) {
            throw NotABackupException(e)
        }
    }

    fun gzip(bytes: ByteArray): ByteArray =
        ByteArrayOutputStream()
            .also { output -> GZIPOutputStream(output).use { it.write(bytes) } }
            .toByteArray()

    private suspend fun restoreLibrary(
        userId: Int,
        gzipped: ByteArray,
    ): LibraryRestoreResult {
        val restoreId = "duskreader-import-${UUID.randomUUID()}"
        ProtoBackupImport.restoreLegacy(userId, gzipped.inputStream(), restoreId, libraryFlags)
        val state = ProtoBackupImport.getRestoreState(restoreId)
        return if (state == ProtoBackupImport.BackupRestoreState.Success) {
            LibraryRestoreResult.RESTORED
        } else {
            logger.warn { "Suwayomi's restore before the Duskreader import ended with $state" }
            LibraryRestoreResult.FAILED
        }
    }

    /** The import itself, once the backup is decoded. */
    fun importDecoded(
        userId: Int,
        backup: DuskreaderBackup,
        libraryRestore: LibraryRestoreResult = LibraryRestoreResult.NOT_ASKED,
    ): DuskreaderImportResult {
        val counts = Counts()
        val withData = backup.backupManga.filter { it.hasData }
        val keys =
            withData.map { it.source to it.url } +
                backup.backupCollections.flatMap { collection -> collection.items.map { it.source to it.url } }
        val mangaIds = findEntries(keys.toSet())
        val typeIds = importTypes(backup.backupBookmarkTypes, counts)

        withData.forEach { entry ->
            val mangaId = mangaIds[entry.source to entry.url]
            if (mangaId == null) {
                counts.entriesSkipped += 1
                if (counts.skippedTitles.size < MAX_LISTED) counts.skippedTitles += entry.title.ifBlank { entry.url }
                return@forEach
            }
            counts.entriesMatched += 1
            transaction {
                entry.saved?.let { saved ->
                    importBookmarks(userId, mangaId, saved.bookmarks, typeIds, counts)
                    importNotes(userId, mangaId, saved.notes, counts)
                    importImages(userId, mangaId, saved.images, counts)
                }
                entry.seriesDetails?.let { importMatch(mangaId, it, counts) }
            }
        }
        importCollections(userId, backup.backupCollections, mangaIds, counts)

        return counts.toResult(libraryRestore, withData.size)
    }

    private val DuskreaderBackupManga.hasData: Boolean
        get() =
            seriesDetails != null ||
                saved?.let { it.bookmarks.isNotEmpty() || it.notes.isNotEmpty() || it.images.isNotEmpty() } == true

    /** The ids of the entries the server has, by source and url. */
    private fun findEntries(keys: Set<Pair<Long, String>>): Map<Pair<Long, String>, Int> =
        transaction {
            keys
                .map { it.second }
                .distinct()
                .chunked(500)
                .flatMap { urls ->
                    MangaTable
                        .select(MangaTable.id, MangaTable.sourceReference, MangaTable.url)
                        .where { MangaTable.url inList urls }
                        .map { (it[MangaTable.sourceReference] to it[MangaTable.url]) to it[MangaTable.id].value }
                }.filter { it.first in keys }
                .sortedBy { it.second }
                .distinctBy { it.first }
                .toMap()
        }

    /** Returns the ids the types have on the PC, by their id in the backup. Types are found by name, ignoring case. */
    private fun importTypes(
        types: List<DuskreaderBackupBookmarkType>,
        counts: Counts,
    ): Map<Long, Int> {
        val favoriteId = BookmarkRepository.favoriteTypeId()
        val ids = mutableMapOf(DuskreaderBackupBookmarkType.FAVORITE_ID to favoriteId)
        types.forEach { type ->
            if (type.isFavorite) {
                ids[type.id] = favoriteId
                return@forEach
            }
            val (result, created) = BookmarkRepository.createType(type.name)
            when (result) {
                CreateBookmarkTypeResult.CREATED -> counts.bookmarkTypesAdded += 1
                CreateBookmarkTypeResult.EXISTS -> Unit
                CreateBookmarkTypeResult.INVALID -> counts.bookmarkTypesSkipped += 1
            }
            created?.let { ids[type.id] = it.id }
        }
        return ids
    }

    /** Adds the backup's types to each bookmark; types it already has stay, and none is taken away. */
    private fun importBookmarks(
        userId: Int,
        mangaId: Int,
        bookmarks: List<DuskreaderBackupBookmark>,
        typeIds: Map<Long, Int>,
        counts: Counts,
    ) {
        val existing =
            BookmarkRepository
                .bookmarks(userId, listOf(mangaId))
                .associate { it.target to it.typeIds }
                .toMutableMap()
        bookmarks
            .groupBy({ BookmarkTarget(mangaId, normalizeChapterNumber(it.chapterNumber), it.sceneId) }, { it.typeIds })
            .forEach { (target, backupTypeIds) ->
                val wanted = backupTypeIds.flatten().mapNotNull(typeIds::get).toSet()
                if (wanted.isEmpty()) {
                    counts.bookmarksSkipped += 1
                    return@forEach
                }
                val have = existing[target].orEmpty()
                if (have.containsAll(wanted)) {
                    counts.bookmarksAlreadyThere += 1
                } else {
                    BookmarkRepository.setBookmark(userId, target, have + wanted)
                    existing[target] = have + wanted
                    counts.bookmarksAdded += 1
                }
            }
    }

    /** Adds notes for chapters without one, like the Android app's insertNoteIfMissing. */
    private fun importNotes(
        userId: Int,
        mangaId: Int,
        notes: List<DuskreaderBackupChapterNote>,
        counts: Counts,
    ) {
        val existing =
            MemoryRepository
                .notes(userId, listOf(mangaId))
                .associate { it.chapterNumber to it.text }
                .toMutableMap()
        notes.forEach { note ->
            val number = normalizeChapterNumber(note.chapterNumber)
            val text = note.text.trim().take(MemoryRepository.MAX_NOTE_LENGTH)
            if (text.isEmpty()) return@forEach
            when (existing[number]) {
                null -> {
                    MemoryRepository.setNote(userId, mangaId, number, text)
                    existing[number] = text
                    counts.notesAdded += 1
                }

                text -> {
                    counts.notesAlreadyThere += 1
                }

                else -> {
                    counts.notesKept += 1
                }
            }
        }
    }

    /**
     * Adds the images whose files are in the images folder, used there as they are. Like the Android app's
     * insertScreenshotIfMissing, an image is told apart by its entry and file name.
     */
    private fun importImages(
        userId: Int,
        mangaId: Int,
        images: List<DuskreaderBackupImage>,
        counts: Counts,
    ) {
        val existing = MemoryRepository.images(userId, listOf(mangaId)).mapTo(HashSet()) { it.fileName }
        images.forEach { image ->
            if (image.fileName in existing) {
                counts.imagesAlreadyThere += 1
                return@forEach
            }
            when (ImageStore.existingImageStatus(image.fileName)) {
                ExistingImageStatus.MISSING -> {
                    counts.imagesMissing += 1
                    if (counts.missingImageNames.size < MAX_LISTED) counts.missingImageNames += image.fileName
                }

                ExistingImageStatus.REFUSED -> {
                    counts.imagesRefused += 1
                }

                ExistingImageStatus.ACCEPTED -> {
                    insertImage(userId, mangaId, image)
                    existing += image.fileName
                    counts.imagesAdded += 1
                }
            }
        }
    }

    private fun insertImage(
        userId: Int,
        mangaId: Int,
        image: DuskreaderBackupImage,
    ) {
        val crop =
            ImageCrop(
                left = image.cropLeft.toDouble(),
                top = image.cropTop.toDouble(),
                right = image.cropRight.toDouble(),
                bottom = image.cropBottom.toDouble(),
            ).takeIf { it.isValid } ?: ImageCrop()
        val page = image.page?.takeIf { it >= 0 }
        val offset = page?.let { image.pageOffset.toDouble().takeIf { it.isFinite() } ?: 0.0 }
        DuskreaderChapterImageTable.insert {
            it[user] = userId
            it[manga] = mangaId
            it[chapterNumber] = normalizeChapterNumber(image.chapterNumber)
            it[fileName] = image.fileName
            it[this.page] = page
            it[pageOffset] = offset
            it[cropLeft] = crop.left
            it[cropTop] = crop.top
            it[cropRight] = crop.right
            it[cropBottom] = crop.bottom
            it[isFlipped] = image.isFlipped
            it[createdAt] = System.currentTimeMillis()
        }
    }

    /** Like the Android app: an entry matched on the PC since (or whose match was removed) keeps what it has. */
    private fun importMatch(
        mangaId: Int,
        details: DuskreaderBackupSeriesDetails,
        counts: Counts,
    ) {
        if (details.seriesId <= 0) return
        if (PornhwaDbMatchRepository.get(mangaId) != null) {
            counts.seriesMatchesKept += 1
            return
        }
        PornhwaDbMatchRepository.saveDetails(mangaId, details.toPornhwaDbDetails(), details.fetchedAt.coerceAtLeast(0))
        counts.seriesMatchesAdded += 1
    }

    private fun DuskreaderBackupSeriesDetails.toPornhwaDbDetails() =
        PornhwaDbDetails(
            seriesId = seriesId,
            slug = slug,
            title = title,
            characters = characters.map { PornhwaDbCharacterData(it.id, it.name, it.image, it.role, it.description) },
            scenes =
                scenes.map {
                    PornhwaDbSceneData(it.id, it.chapterStart, it.chapterEnd, it.description, it.tags, it.characterIds)
                },
        )

    /**
     * Collections are found by name, ignoring case, or created at the end of the user's list. Only items that are
     * bookmarked after the import are added, at the end, in the backup's order; items already in it stay where they are.
     */
    private fun importCollections(
        userId: Int,
        collections: List<DuskreaderBackupCollection>,
        mangaIds: Map<Pair<Long, String>, Int>,
        counts: Counts,
    ) {
        collections.forEach { backupCollection ->
            val name = backupCollection.name.trim()
            val existing = CollectionRepository.collections(userId).find { it.name.equals(name, ignoreCase = true) }
            val collectionId =
                existing?.id ?: run {
                    val (result, id) = CollectionRepository.create(userId, name)
                    if (result == CollectionNameResult.DONE) counts.collectionsAdded += 1 else counts.collectionsSkipped += 1
                    id
                }
            if (collectionId == null) return@forEach

            val targets =
                backupCollection.items
                    .mapNotNull { item ->
                        val mangaId = mangaIds[item.source to item.url]
                        if (mangaId == null) counts.collectionItemsSkipped += 1
                        mangaId?.let { BookmarkTarget(it, normalizeChapterNumber(item.chapterNumber), item.sceneId) }
                    }.distinct()
            val inCollection = existing?.targets.orEmpty().toSet()
            val bookmarked =
                BookmarkRepository
                    .bookmarks(userId, targets.map { it.mangaId }.distinct())
                    .filter { it.typeIds.isNotEmpty() }
                    .mapTo(HashSet()) { it.target }
            val (alreadyThere, others) = targets.partition { it in inCollection }
            val (toAdd, notBookmarked) = others.partition { it in bookmarked }
            counts.collectionItemsAlreadyThere += alreadyThere.size
            counts.collectionItemsSkipped += notBookmarked.size
            if (toAdd.isNotEmpty()) {
                CollectionRepository.add(userId, collectionId, toAdd)
                counts.collectionItemsAdded += toAdd.size
            }
        }
    }

    private class Counts {
        var entriesMatched = 0
        var entriesSkipped = 0
        val skippedTitles = mutableListOf<String>()
        var bookmarkTypesAdded = 0
        var bookmarkTypesSkipped = 0
        var bookmarksAdded = 0
        var bookmarksAlreadyThere = 0
        var bookmarksSkipped = 0
        var notesAdded = 0
        var notesAlreadyThere = 0
        var notesKept = 0
        var imagesAdded = 0
        var imagesAlreadyThere = 0
        var imagesMissing = 0
        val missingImageNames = mutableListOf<String>()
        var imagesRefused = 0
        var collectionsAdded = 0
        var collectionsSkipped = 0
        var collectionItemsAdded = 0
        var collectionItemsAlreadyThere = 0
        var collectionItemsSkipped = 0
        var seriesMatchesAdded = 0
        var seriesMatchesKept = 0

        fun toResult(
            libraryRestore: LibraryRestoreResult,
            entries: Int,
        ) = DuskreaderImportResult(
            libraryRestore = libraryRestore,
            entries = entries,
            entriesMatched = entriesMatched,
            entriesSkipped = entriesSkipped,
            skippedTitles = skippedTitles.toList(),
            bookmarkTypesAdded = bookmarkTypesAdded,
            bookmarkTypesSkipped = bookmarkTypesSkipped,
            bookmarksAdded = bookmarksAdded,
            bookmarksAlreadyThere = bookmarksAlreadyThere,
            bookmarksSkipped = bookmarksSkipped,
            notesAdded = notesAdded,
            notesAlreadyThere = notesAlreadyThere,
            notesKept = notesKept,
            imagesAdded = imagesAdded,
            imagesAlreadyThere = imagesAlreadyThere,
            imagesMissing = imagesMissing,
            missingImageNames = missingImageNames.toList(),
            imagesRefused = imagesRefused,
            collectionsAdded = collectionsAdded,
            collectionsSkipped = collectionsSkipped,
            collectionItemsAdded = collectionItemsAdded,
            collectionItemsAlreadyThere = collectionItemsAlreadyThere,
            collectionItemsSkipped = collectionItemsSkipped,
            seriesMatchesAdded = seriesMatchesAdded,
            seriesMatchesKept = seriesMatchesKept,
        )
    }
}
