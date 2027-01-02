/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.sync

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/** What a rule needs to know besides the two states. */
data class SyncMergeContext(
    /** For notes: the PC's version changed since the one the phone's was made from, by someone else than this phone. */
    val concurrent: Boolean = false,
    /** For categories: the latest time an entry was added to the category on the PC, and in the phone's push. */
    val pcLatestEntryAddedAt: Long? = null,
    val phoneLatestEntryAddedAt: Long? = null,
    /** For the label of the other version of a note. */
    val zone: ZoneId = ZoneId.systemDefault(),
)

/**
 * The conflict rules of docs/SYNC.md, the same on both sides: `merge(pc, phone)` is what both end up with. Ties go to
 * the PC, so both sides decide the same way. tests/sync/rule-cases.json lists the cases, for the Android tests too.
 */
object SyncRules {
    const val OTHER_VERSION_LABEL = "Other version"

    fun merge(
        kind: SyncKind,
        pc: SyncState?,
        phone: SyncState,
        context: SyncMergeContext = SyncMergeContext(),
    ): SyncState {
        if (pc == null) return phone
        return when (kind) {
            SyncKind.LIBRARY -> library(pc, phone)
            SyncKind.CATEGORY -> category(pc, phone, context)
            SyncKind.PROGRESS -> progress(pc, phone)
            SyncKind.NOTE -> note(pc, phone, context)
            SyncKind.IMAGE -> image(pc, phone)
            SyncKind.BOOKMARK_TYPE, SyncKind.CATEGORY_ENTRY, SyncKind.BOOKMARK, SyncKind.COLLECTION_ITEM -> pair(pc, phone)
            SyncKind.COLLECTION -> collection(pc, phone)
            SyncKind.MATCH -> newest(pc, phone)
        }
    }

    /** Newest change wins; a tie keeps the PC's. */
    private fun newest(
        pc: SyncState,
        phone: SyncState,
    ) = if (phone.updatedAt > pc.updatedAt) phone else pc

    /** In the library or not: newest wins. The date added is the earliest of the two. */
    private fun library(
        pc: SyncState,
        phone: SyncState,
    ): SyncState {
        val winner = newest(pc, phone)
        if (winner.deleted || pc.deleted || phone.deleted) return winner
        val addedAt = listOfNotNull(pc.value?.long("addedAt"), phone.value?.long("addedAt")).filter { it > 0 }.minOrNull()
        return winner.copy(value = JsonObject(mapOf("addedAt" to JsonPrimitive(addedAt ?: 0))))
    }

    /**
     * Something that is there or not (a bookmark type, a bookmark's type, an entry in a category, an item in a
     * collection): a removal wins only over an older add. So bookmark types are a union by name, and a deletion removes
     * a type unless it was made again later. (The favourite can't be deleted; the PC refuses that.)
     */
    private fun pair(
        pc: SyncState,
        phone: SyncState,
    ): SyncState =
        when {
            pc.deleted == phone.deleted -> pc
            phone.deleted -> if (phone.updatedAt > pc.updatedAt) phone else pc
            else -> if (pc.updatedAt > phone.updatedAt) pc else phone
        }

    /**
     * By name; the order: newest wins. A deletion wins over an older change, but a deleted category comes back if the
     * other side added an entry to it after the deletion.
     */
    private fun category(
        pc: SyncState,
        phone: SyncState,
        context: SyncMergeContext,
    ): SyncState =
        when {
            !pc.deleted && !phone.deleted -> {
                newest(pc, phone)
            }

            pc.deleted && phone.deleted -> {
                pc
            }

            phone.deleted -> {
                val addedLater = (context.pcLatestEntryAddedAt ?: 0) > phone.updatedAt
                if (phone.updatedAt > pc.updatedAt && !addedLater) phone else pc
            }

            else -> {
                val addedLater = (context.phoneLatestEntryAddedAt ?: 0) > pc.updatedAt
                if (pc.updatedAt > phone.updatedAt && !addedLater) pc else phone
            }
        }

    /** Union by name; the value (the collection's place and its items' order) newest wins, a deletion too. */
    private fun collection(
        pc: SyncState,
        phone: SyncState,
    ) = newest(pc, phone)

    /** Read wins; the last page is the highest, and cleared once the chapter is read; the last read time the latest. */
    private fun progress(
        pc: SyncState,
        phone: SyncState,
    ): SyncState {
        if (pc.deleted || pc.value == null) return phone
        if (phone.deleted || phone.value == null) return pc
        val read = pc.value.bool("read") == true || phone.value.bool("read") == true
        val lastPage = if (read) 0 else maxOf(pc.value.long("lastPageRead") ?: 0, phone.value.long("lastPageRead") ?: 0)
        val lastReadAt = maxOf(pc.value.long("lastReadAt") ?: 0, phone.value.long("lastReadAt") ?: 0)
        val chapterNumber = pc.value["chapterNumber"] ?: phone.value["chapterNumber"] ?: JsonPrimitive(-1.0)
        return SyncState(
            JsonObject(
                mapOf(
                    "chapterNumber" to chapterNumber,
                    "read" to JsonPrimitive(read),
                    "lastPageRead" to JsonPrimitive(lastPage),
                    "lastReadAt" to JsonPrimitive(lastReadAt),
                ),
            ),
            maxOf(pc.updatedAt, phone.updatedAt),
            false,
        )
    }

    /** Crop, flip and chapter: newest wins. A deletion wins over edits made before it (or at the same time). */
    private fun image(
        pc: SyncState,
        phone: SyncState,
    ): SyncState =
        when {
            pc.deleted && phone.deleted -> pc
            pc.deleted -> if (phone.updatedAt > pc.updatedAt) phone else pc
            phone.deleted -> if (phone.updatedAt >= pc.updatedAt) phone else pc
            else -> newest(pc, phone)
        }

    /**
     * Newest edit wins. If both sides changed the note and the texts differ, the older text is kept below the newer
     * under "Other version (Phone, 2 Jan 2027 21:14):". An empty note is a deletion. A text that already holds the
     * other one (a merge that was made before) isn't merged again.
     */
    private fun note(
        pc: SyncState,
        phone: SyncState,
        context: SyncMergeContext,
    ): SyncState {
        val pcText =
            if (pc.deleted) {
                ""
            } else {
                pc.value
                    ?.string("text")
                    .orEmpty()
                    .trim()
            }
        val phoneText =
            if (phone.deleted) {
                ""
            } else {
                phone.value
                    ?.string("text")
                    .orEmpty()
                    .trim()
            }
        if (pcText == phoneText) return pc
        if (context.concurrent && pcText.isNotEmpty() && phoneText.isNotEmpty()) {
            if (phoneText in pcText) return pc
            if (pcText in phoneText) return phone
            val phoneIsNewer = phone.updatedAt > pc.updatedAt
            val newer = if (phoneIsNewer) phoneText else pcText
            val older = if (phoneIsNewer) pcText else phoneText
            val olderSide = if (phoneIsNewer) "PC" else "Phone"
            val olderTime = if (phoneIsNewer) pc.updatedAt else phone.updatedAt
            val text = "$newer\n\n$OTHER_VERSION_LABEL ($olderSide, ${formatTime(olderTime, context.zone)}):\n$older"
            return SyncState(
                JsonObject(mapOf("text" to JsonPrimitive(text))),
                // newer than both, so the merged text wins over either of them later on
                maxOf(pc.updatedAt, phone.updatedAt) + 1,
                false,
            )
        }
        return newest(pc, phone)
    }

    private val timeFormat = DateTimeFormatter.ofPattern("d MMM yyyy HH:mm", Locale.ENGLISH)

    fun formatTime(
        millis: Long,
        zone: ZoneId,
    ): String = timeFormat.format(Instant.ofEpochMilli(millis).atZone(zone))
}
