/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.saved

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.data.saved.CollectionRepositoryImpl, collection.sq and mihon.domain.saved.interactor.EditCollections).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import org.jetbrains.exposed.v1.core.SortOrder
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.neq
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.insertAndGetId
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import org.jetbrains.exposed.v1.jdbc.update
import suwayomi.tachidesk.duskreader.sync.SyncKind
import suwayomi.tachidesk.duskreader.sync.SyncTouches

enum class CollectionNameResult {
    DONE,
    EXISTS,
    INVALID,
    NOT_FOUND,
}

/** A collection and what is in it, in the user's order. */
data class CollectionData(
    val id: Int,
    val name: String,
    val targets: List<BookmarkTarget>,
)

/**
 * The user's collections. Only bookmarks can be in one: adding something that isn't bookmarked bookmarks it first, and
 * [BookmarkRepository] takes a bookmark out of every collection when it loses its last type.
 */
object CollectionRepository {
    /** The collections of the user, in their order, each with its items in order. */
    fun collections(userId: Int): List<CollectionData> =
        transaction {
            val items =
                DuskreaderCollectionItemTable
                    .selectAll()
                    .where { DuskreaderCollectionItemTable.user eq userId }
                    .orderBy(DuskreaderCollectionItemTable.sort to SortOrder.ASC)
                    .groupBy({ it[DuskreaderCollectionItemTable.collection].value }) {
                        BookmarkTarget(
                            it[DuskreaderCollectionItemTable.manga].value,
                            it[DuskreaderCollectionItemTable.chapterNumber],
                            it[DuskreaderCollectionItemTable.sceneId],
                        )
                    }
            DuskreaderCollectionTable
                .selectAll()
                .where { DuskreaderCollectionTable.user eq userId }
                .orderBy(DuskreaderCollectionTable.sort to SortOrder.ASC, DuskreaderCollectionTable.id to SortOrder.ASC)
                .map {
                    val id = it[DuskreaderCollectionTable.id].value
                    CollectionData(id, it[DuskreaderCollectionTable.name], items[id].orEmpty())
                }
        }

    private fun isValidName(name: String) = name.isNotEmpty() && name.length <= DuskreaderCollectionTable.MAX_NAME_LENGTH

    private fun isNameTaken(
        userId: Int,
        name: String,
        exceptId: Int? = null,
    ) = collections(userId).any { it.id != exceptId && it.name.equals(name, ignoreCase = true) }

    private fun isOwn(
        userId: Int,
        collectionId: Int,
    ) = DuskreaderCollectionTable
        .selectAll()
        .where { (DuskreaderCollectionTable.id eq collectionId) and (DuskreaderCollectionTable.user eq userId) }
        .any()

    /** Creates a collection at the end of the list. Returns the new id, or null with the reason. */
    fun create(
        userId: Int,
        name: String,
    ): Pair<CollectionNameResult, Int?> {
        val trimmed = name.trim()
        if (!isValidName(trimmed)) return CollectionNameResult.INVALID to null
        touched(userId)
        return transaction {
            if (isNameTaken(userId, trimmed)) return@transaction CollectionNameResult.EXISTS to null
            val sort =
                DuskreaderCollectionTable
                    .selectAll()
                    .where { DuskreaderCollectionTable.user eq userId }
                    .maxOfOrNull { it[DuskreaderCollectionTable.sort] + 1 } ?: 0
            val id =
                DuskreaderCollectionTable.insertAndGetId {
                    it[DuskreaderCollectionTable.user] = userId
                    it[DuskreaderCollectionTable.name] = trimmed
                    it[DuskreaderCollectionTable.sort] = sort
                }
            CollectionNameResult.DONE to id.value
        }
    }

    /** Renames a collection; its own name in another case is fine. */
    fun rename(
        userId: Int,
        collectionId: Int,
        name: String,
    ): CollectionNameResult {
        val trimmed = name.trim()
        if (!isValidName(trimmed)) return CollectionNameResult.INVALID
        touched(userId)
        return transaction {
            when {
                !isOwn(userId, collectionId) -> {
                    CollectionNameResult.NOT_FOUND
                }

                isNameTaken(userId, trimmed, exceptId = collectionId) -> {
                    CollectionNameResult.EXISTS
                }

                else -> {
                    DuskreaderCollectionTable.update({ DuskreaderCollectionTable.id eq collectionId }) {
                        it[DuskreaderCollectionTable.name] = trimmed
                    }
                    CollectionNameResult.DONE
                }
            }
        }
    }

    /** Deletes a collection. What was in it stays bookmarked. */
    fun delete(
        userId: Int,
        collectionId: Int,
    ): Boolean =
        transaction {
            touched(userId)
            DuskreaderCollectionTable.deleteWhere {
                (DuskreaderCollectionTable.id eq collectionId) and (DuskreaderCollectionTable.user eq userId)
            } > 0
        }

    /**
     * Puts the collections in the order of [ids]. Collections that aren't listed, like one made in another window in the
     * meantime, keep their order after the listed ones.
     */
    fun reorder(
        userId: Int,
        ids: List<Int>,
    ) {
        touched(userId)
        transaction {
            val existing = collections(userId).map { it.id }
            val ordered = ids.distinct().filter { it in existing } + existing.filter { it !in ids }
            ordered.forEachIndexed { index, id ->
                DuskreaderCollectionTable.update({ DuskreaderCollectionTable.id eq id }) { it[sort] = index }
            }
        }
    }

    /**
     * Adds [targets] at the end of the collection. Anything without a type is bookmarked first with the type used last,
     * like a click on its bookmark button. Targets already in the collection stay where they are.
     *
     * @return false when the collection isn't the user's
     */
    fun add(
        userId: Int,
        collectionId: Int,
        targets: List<BookmarkTarget>,
    ): Boolean =
        transaction {
            if (!isOwn(userId, collectionId)) return@transaction false
            val normalized = targets.map { it.normalized() }.distinct()
            touched(userId, normalized)
            val bookmarks = BookmarkRepository.bookmarks(userId, normalized.map { it.mangaId }.distinct())
            val lastTypeId = BookmarkRepository.lastTypeId(userId)
            val items = itemsOf(collectionId)
            var sort = (items.maxOfOrNull { it.second } ?: -1) + 1
            normalized.forEach { target ->
                if (bookmarks.none { it.target == target && it.typeIds.isNotEmpty() }) {
                    BookmarkRepository.setBookmark(userId, target, setOf(lastTypeId))
                }
                if (items.none { it.first == target }) {
                    DuskreaderCollectionItemTable.insert {
                        it[collection] = collectionId
                        it[user] = userId
                        it[manga] = target.mangaId
                        it[chapterNumber] = target.chapterNumber
                        it[sceneId] = target.sceneId
                        it[DuskreaderCollectionItemTable.sort] = sort
                    }
                    sort += 1
                }
            }
            true
        }

    /** Takes [targets] out of the collection; they stay bookmarked. */
    fun remove(
        userId: Int,
        collectionId: Int,
        targets: List<BookmarkTarget>,
    ) {
        touched(userId, targets)
        transaction {
            targets.map { it.normalized() }.forEach { target ->
                DuskreaderCollectionItemTable.deleteWhere {
                    (DuskreaderCollectionItemTable.collection eq collectionId) and
                        (DuskreaderCollectionItemTable.user eq userId) and
                        matches(target)
                }
            }
        }
    }

    /** Puts the items in the order of [targets]; items that aren't listed keep their order after them. */
    fun reorderItems(
        userId: Int,
        collectionId: Int,
        targets: List<BookmarkTarget>,
    ) {
        transaction {
            if (!isOwn(userId, collectionId)) return@transaction
            touched(userId)
            val existing = itemsOf(collectionId).map { it.first }
            val listed = targets.map { it.normalized() }.distinct().filter { it in existing }
            (listed + existing.filter { it !in listed }).forEachIndexed { index, target ->
                DuskreaderCollectionItemTable.update({
                    (DuskreaderCollectionItemTable.collection eq collectionId) and matches(target)
                }) { it[sort] = index }
            }
        }
    }

    /** Takes a bookmark out of all of the user's collections, when it lost its last type. */
    fun removeFromAll(
        userId: Int,
        target: BookmarkTarget,
    ) {
        val normalized = target.normalized()
        touched(userId, listOf(normalized))
        transaction {
            DuskreaderCollectionItemTable.deleteWhere {
                (DuskreaderCollectionItemTable.user eq userId) and matches(normalized)
            }
        }
    }

    /**
     * Takes scenes that are no longer bookmarked out of every collection, of every user, after a bookmark type was
     * deleted. Chapters stay, because they keep Suwayomi's own bookmark, like in the Android app.
     */
    fun removeUnbookmarkedScenes() {
        transaction {
            val bookmarked =
                DuskreaderBookmarkTable
                    .selectAll()
                    .where { DuskreaderBookmarkTable.sceneId neq BookmarkTarget.CHAPTER }
                    .map {
                        it[DuskreaderBookmarkTable.user].value to
                            BookmarkTarget(
                                it[DuskreaderBookmarkTable.manga].value,
                                it[DuskreaderBookmarkTable.chapterNumber],
                                it[DuskreaderBookmarkTable.sceneId],
                            )
                    }.toSet()
            DuskreaderCollectionItemTable
                .selectAll()
                .where { DuskreaderCollectionItemTable.sceneId neq BookmarkTarget.CHAPTER }
                .map {
                    it[DuskreaderCollectionItemTable.user].value to
                        BookmarkTarget(
                            it[DuskreaderCollectionItemTable.manga].value,
                            it[DuskreaderCollectionItemTable.chapterNumber],
                            it[DuskreaderCollectionItemTable.sceneId],
                        )
                }.filter { it !in bookmarked }
                .distinct()
                .forEach { (userId, target) -> removeFromAll(userId, target) }
        }
    }

    /** The items of a collection with their place. */
    private fun itemsOf(collectionId: Int): List<Pair<BookmarkTarget, Int>> =
        DuskreaderCollectionItemTable
            .selectAll()
            .where { DuskreaderCollectionItemTable.collection eq collectionId }
            .orderBy(DuskreaderCollectionItemTable.sort to SortOrder.ASC)
            .map {
                BookmarkTarget(
                    it[DuskreaderCollectionItemTable.manga].value,
                    it[DuskreaderCollectionItemTable.chapterNumber],
                    it[DuskreaderCollectionItemTable.sceneId],
                ) to it[DuskreaderCollectionItemTable.sort]
            }

    /** Tells phone sync when the collections, and the items of these entries, changed. */
    private fun touched(
        userId: Int,
        targets: List<BookmarkTarget> = emptyList(),
    ) {
        SyncTouches.touch(userId, SyncKind.COLLECTION)
        targets.map { it.mangaId }.distinct().forEach { SyncTouches.touch(userId, SyncKind.COLLECTION_ITEM, it) }
    }

    private fun BookmarkTarget.normalized() = copy(chapterNumber = normalizeChapterNumber(chapterNumber))

    private fun matches(target: BookmarkTarget) =
        (DuskreaderCollectionItemTable.manga eq target.mangaId) and
            (DuskreaderCollectionItemTable.chapterNumber eq target.chapterNumber) and
            (DuskreaderCollectionItemTable.sceneId eq target.sceneId)
}
