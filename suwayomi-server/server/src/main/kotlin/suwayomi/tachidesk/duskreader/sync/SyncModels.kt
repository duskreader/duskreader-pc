/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.sync

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.longOrNull
import java.math.BigDecimal
import java.security.MessageDigest

/** What is synced. The wire names are the protocol's; the order is the order a push is applied in. */
enum class SyncKind(
    val wire: String,
) {
    BOOKMARK_TYPE("bookmarkType"),
    LIBRARY("library"),
    CATEGORY("category"),
    CATEGORY_ENTRY("categoryEntry"),
    PROGRESS("progress"),
    BOOKMARK("bookmark"),
    NOTE("note"),
    COLLECTION("collection"),
    COLLECTION_ITEM("collectionItem"),
    IMAGE("image"),
    MATCH("match"),
    ;

    /** Whether the record belongs to one entry, which then travels along as [SyncEntryRef]. */
    val hasEntry: Boolean
        get() = this != BOOKMARK_TYPE && this != CATEGORY && this != COLLECTION

    companion object {
        fun ofWire(name: String): SyncKind? = entries.firstOrNull { it.wire == name }
    }
}

/** An entry, told apart by source and url as in backups. The title only travels along for messages and new entries. */
@Serializable
data class SyncEntryRef(
    /** The source id, as a string, since it doesn't fit in a JavaScript number. */
    val source: String,
    val url: String,
    val title: String = "",
)

/** One record on the wire, in a pull's answer and in a push. */
@Serializable
data class SyncRecordDto(
    val kind: String,
    /** The PC's key for the record; the PC works it out from the rest, so a push may leave it out. */
    val key: String? = null,
    val entry: SyncEntryRef? = null,
    /** The fields that say which record this is, such as a chapter number; see API.md. */
    val id: JsonObject = JsonObject(emptyMap()),
    /** Null in a tombstone. */
    val value: JsonObject? = null,
    val deleted: Boolean = false,
    /** Milliseconds since the epoch, by the PC's clock in a pull and by the phone's in a push. */
    val updatedAt: Long = 0,
    /** The PC's change number, in a pull. */
    val change: Long? = null,
    /** In a push: the change number of the PC's version this one was made from, or 0. Used for notes. */
    val base: Long? = null,
    /** The stored PornhwaDB characters and scenes of a match, which travel along but don't count as a change. */
    val details: JsonElement? = null,
)

@Serializable
data class SyncPairRequest(
    val code: String,
    val name: String,
    val allowUnencrypted: Boolean = false,
)

@Serializable
data class SyncPairResponse(
    val deviceId: Int,
    val token: String,
    val serverTime: Long,
)

@Serializable
data class SyncPullRequest(
    val cursor: Long = 0,
    val clientTime: Long? = null,
    val limit: Int? = null,
)

@Serializable
data class SyncPullResponse(
    val records: List<SyncRecordDto>,
    val cursor: Long,
    val more: Boolean,
    /** The phone's cursor is older than the oldest tombstone kept, or newer than any change: it merges everything. */
    val full: Boolean,
    val serverTime: Long,
)

@Serializable
data class SyncPushRequest(
    val cursor: Long = 0,
    val clientTime: Long? = null,
    val changes: List<SyncRecordDto>,
)

@Serializable
data class SyncRefused(
    val index: Int,
    val reason: String,
)

@Serializable
data class SyncPushResponse(
    val cursor: Long,
    val serverTime: Long,
    val applied: Int,
    /** Records the PC merged differently from what the phone sent, as the PC has them now. */
    val merged: List<SyncRecordDto>,
    val refused: List<SyncRefused>,
    /** Image files the PC waits for, by SHA-256. */
    val needFiles: List<String>,
)

@Serializable
data class SyncMissingRequest(
    val hashes: List<String>,
)

@Serializable
data class SyncMissingResponse(
    val missing: List<String>,
)

@Serializable
data class SyncErrorResponse(
    val error: String,
    val message: String,
)

internal val syncJson =
    Json {
        ignoreUnknownKeys = true
        explicitNulls = false
        encodeDefaults = true
    }

/** The state one side has of a record, for the conflict rules. */
data class SyncState(
    val value: JsonObject?,
    val updatedAt: Long,
    val deleted: Boolean,
)

/** Keys and hashes, worked out the same way for every record so a pushed record finds the PC's. */
object SyncKeys {
    /** The fields of [SyncRecordDto.id] that make up each kind's identity, in order; names are compared ignoring case. */
    private val identityFields: Map<SyncKind, List<String>> =
        mapOf(
            SyncKind.LIBRARY to emptyList(),
            SyncKind.CATEGORY to listOf("name"),
            SyncKind.CATEGORY_ENTRY to listOf("category"),
            SyncKind.PROGRESS to listOf("chapterUrl"),
            SyncKind.BOOKMARK_TYPE to listOf("name"),
            SyncKind.BOOKMARK to listOf("chapterNumber", "sceneId", "type"),
            SyncKind.NOTE to listOf("chapterNumber"),
            SyncKind.COLLECTION to listOf("name"),
            SyncKind.COLLECTION_ITEM to listOf("collection", "chapterNumber", "sceneId"),
            SyncKind.IMAGE to listOf("syncId"),
            SyncKind.MATCH to emptyList(),
        )

    private val caseInsensitive = setOf("name", "category", "type", "collection")

    fun fields(kind: SyncKind): List<String> = identityFields.getValue(kind)

    /** Null when a field the kind needs is missing. */
    fun key(
        kind: SyncKind,
        entry: SyncEntryRef?,
        id: JsonObject,
    ): String? {
        if (kind.hasEntry && entry == null) return null
        val parts = mutableListOf(kind.wire)
        if (kind.hasEntry) parts += listOf(entry!!.source, entry.url)
        for (field in fields(kind)) {
            val primitive = id[field] as? JsonPrimitive ?: return null
            parts +=
                when (field) {
                    "chapterNumber" -> formatNumber(primitive.doubleOrNull ?: return null)
                    "sceneId" -> (primitive.longOrNull ?: primitive.contentOrNull?.toLongOrNull() ?: return null).toString()
                    in caseInsensitive -> (primitive.contentOrNull ?: return null).trim().lowercase()
                    else -> primitive.contentOrNull ?: return null
                }
        }
        return sha256(parts.joinToString("\u0000"))
    }

    /** A chapter number rounded to four decimals, without trailing zeros: 12, 12.5, 7.1. */
    fun formatNumber(number: Double): String =
        BigDecimal
            .valueOf(
                suwayomi.tachidesk.duskreader.saved
                    .normalizeChapterNumber(number),
            ).stripTrailingZeros()
            .toPlainString()
            .let { if (it == "-0") "0" else it }

    fun hash(value: JsonObject?): String = sha256(canonical(value))

    /** JSON with sorted keys and plain numbers, so the same value always has the same hash. */
    fun canonical(element: JsonElement?): String =
        when (element) {
            null -> {
                "null"
            }

            is JsonObject -> {
                element.entries
                    .sortedBy { it.key }
                    .joinToString(",", "{", "}") { (k, v) -> JsonPrimitive(k).toString() + ":" + canonical(v) }
            }

            is kotlinx.serialization.json.JsonArray -> {
                element.joinToString(",", "[", "]") { canonical(it) }
            }

            is JsonPrimitive -> {
                // numbers the same way on both sides: 2 and 2.0 are one value
                if (element.isString) {
                    element.toString()
                } else {
                    element.content
                        .toBigDecimalOrNull()
                        ?.stripTrailingZeros()
                        ?.toPlainString() ?: element.content
                }
            }

            else -> {
                element.toString()
            }
        }

    fun sha256(text: String): String = sha256(text.toByteArray(Charsets.UTF_8))

    fun sha256(bytes: ByteArray): String = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
}

internal fun JsonObject.string(name: String): String? = (this[name] as? JsonPrimitive)?.contentOrNull

internal fun JsonObject.long(name: String): Long? =
    (this[name] as? JsonPrimitive)?.let { it.longOrNull ?: it.doubleOrNull?.toLong() ?: it.contentOrNull?.toLongOrNull() }

internal fun JsonObject.double(name: String): Double? = (this[name] as? JsonPrimitive)?.doubleOrNull

internal fun JsonObject.bool(name: String): Boolean? = (this[name] as? JsonPrimitive)?.booleanOrNull
