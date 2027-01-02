/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.sync

import io.github.oshai.kotlinlogging.KotlinLogging
import kotlinx.serialization.json.JsonObject
import org.jetbrains.exposed.v1.core.Op
import org.jetbrains.exposed.v1.core.ResultRow
import org.jetbrains.exposed.v1.core.SortOrder
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.greater
import org.jetbrains.exposed.v1.core.isNull
import org.jetbrains.exposed.v1.core.less
import org.jetbrains.exposed.v1.core.max
import org.jetbrains.exposed.v1.core.neq
import org.jetbrains.exposed.v1.core.or
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import org.jetbrains.exposed.v1.jdbc.update
import org.jetbrains.exposed.v1.jdbc.upsert
import suwayomi.tachidesk.duskreader.saved.DuskreaderChapterImageTable
import suwayomi.tachidesk.duskreader.saved.DuskreaderUserSettingTable
import suwayomi.tachidesk.duskreader.saved.ImageStore
import suwayomi.tachidesk.duskreader.saved.ImageTooLargeException
import suwayomi.tachidesk.duskreader.saved.ImageType
import suwayomi.tachidesk.duskreader.saved.NotAnImageException
import java.io.File
import java.time.ZoneId
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock

class SyncBackupFailedException : Exception("The backup before the first sync round failed")

/** What the PC last synced of a record. */
data class SyncRecordRow(
    val kind: SyncKind,
    val key: String,
    val identity: JsonObject,
    val mangaId: Int?,
    val hash: String,
    val updatedAt: Long,
    val deleted: Boolean,
    val change: Long,
    val device: Int?,
)

enum class SyncStoreFileResult {
    STORED,
    TOO_LARGE,
    WRONG_HASH,
    NOT_AN_IMAGE,

    /** No image waits for this file; the records go first. */
    NOT_EXPECTED,
}

/**
 * The PC side of phone sync (docs/SYNC.md): it finds what changed by comparing what each user has now with what was
 * last synced, numbers the changes, and applies what phones push by the rules of [SyncRules]. Everything that numbers
 * changes runs one at a time, so a pull never sees a number before the numbers below it.
 */
object DuskreaderSync {
    private val logger = KotlinLogging.logger {}
    private val lock = ReentrantLock()

    const val YEAR_MILLIS = 365L * 24 * 60 * 60 * 1000
    const val DEFAULT_PULL_LIMIT = 500
    const val MAX_PULL_LIMIT = 2000
    const val MAX_PUSH_CHANGES = 5000
    private const val PRUNED_THROUGH_KEY = "sync.prunedThrough"
    private const val LAST_CHANGE_KEY = "sync.lastChange"

    /** Set by tests. */
    var clock: () -> Long = System::currentTimeMillis
    var zone: ZoneId = ZoneId.systemDefault()

    private data class Override(
        val updatedAt: Long,
        val device: Int?,
    )

    /** Finds and numbers what changed for the user since the last time, as every pull and push does first. */
    fun recordChanges(userId: Int) {
        lock.withLock {
            transaction {
                applyPending(userId, null)
                record(userId, SyncScanner.scan(userId), emptyMap())
            }
        }
    }

    private fun records(userId: Int): Map<String, SyncRecordRow> =
        DuskreaderSyncRecordTable
            .selectAll()
            .where { DuskreaderSyncRecordTable.user eq userId }
            .mapNotNull { it.toRecord() }
            .associateBy { it.key }

    private fun ResultRow.toRecord(): SyncRecordRow? {
        val kind = SyncKind.ofWire(this[DuskreaderSyncRecordTable.kind]) ?: return null
        return SyncRecordRow(
            kind = kind,
            key = this[DuskreaderSyncRecordTable.key],
            identity =
                runCatching { syncJson.parseToJsonElement(this[DuskreaderSyncRecordTable.identity]) as JsonObject }.getOrNull()
                    ?: JsonObject(emptyMap()),
            mangaId = this[DuskreaderSyncRecordTable.manga],
            hash = this[DuskreaderSyncRecordTable.hash],
            updatedAt = this[DuskreaderSyncRecordTable.updatedAt],
            deleted = this[DuskreaderSyncRecordTable.deleted],
            change = this[DuskreaderSyncRecordTable.change],
            device = this[DuskreaderSyncRecordTable.device],
        )
    }

    private fun lastChange(): Long =
        DuskreaderSyncRecordTable
            .select(DuskreaderSyncRecordTable.change.max())
            .firstOrNull()
            ?.get(DuskreaderSyncRecordTable.change.max()) ?: 0

    /** The user's last change number; kept apart too, since the newest record may be a tombstone that was pruned. */
    private fun lastChange(userId: Int): Long {
        val stored =
            DuskreaderSyncRecordTable
                .select(DuskreaderSyncRecordTable.change.max())
                .where { DuskreaderSyncRecordTable.user eq userId }
                .firstOrNull()
                ?.get(DuskreaderSyncRecordTable.change.max()) ?: 0
        return maxOf(stored, userValue(userId, LAST_CHANGE_KEY)?.toLongOrNull() ?: 0)
    }

    /** A time from the data when it is newer than the last synced one, or else now. */
    private fun timeOf(
        hint: Long?,
        previous: Long?,
        now: Long,
    ): Long = if (hint != null && hint > (previous ?: 0)) minOf(hint, now) else now

    /** Writes a numbered record for each difference between [scan] and what was last synced. Under the lock. */
    private fun record(
        userId: Int,
        scan: SyncScan,
        overrides: Map<String, Override>,
    ) {
        val now = clock()
        val existing = records(userId)
        val first = lastChange()
        var change = first
        scan.items.values.forEach { item ->
            val previous = existing[item.key]
            if (previous != null && !previous.deleted && previous.hash == item.hash) return@forEach
            val override = overrides[item.key]
            val updatedAt = override?.updatedAt ?: timeOf(item.timeHint, previous?.updatedAt, now)
            change += 1
            DuskreaderSyncRecordTable.upsert(
                DuskreaderSyncRecordTable.user,
                DuskreaderSyncRecordTable.kind,
                DuskreaderSyncRecordTable.key,
            ) {
                it[user] = userId
                it[kind] = item.kind.wire
                it[key] = item.key
                it[identity] = item.identity().toString()
                it[manga] = item.mangaId
                it[hash] = item.hash
                it[this.updatedAt] = updatedAt
                it[deleted] = false
                it[this.change] = change
                it[device] = override?.device
            }
        }
        existing.values.forEach { previous ->
            // progress is never deleted: a chapter the source dropped keeps its record
            if (previous.deleted || previous.kind == SyncKind.PROGRESS || previous.key in scan.items) return@forEach
            val override = overrides[previous.key]
            val hint =
                scan.deletionHints[previous.key]
                    ?: scan.deletionHints["${previous.kind.wire}/${previous.mangaId}"]
                    ?: SyncTouches.touchedAt(userId, previous.kind, previous.mangaId)
            change += 1
            DuskreaderSyncRecordTable.update({
                (DuskreaderSyncRecordTable.user eq userId) and
                    (DuskreaderSyncRecordTable.kind eq previous.kind.wire) and
                    (DuskreaderSyncRecordTable.key eq previous.key)
            }) {
                it[hash] = ""
                it[deleted] = true
                it[updatedAt] = override?.updatedAt ?: timeOf(hint, previous.updatedAt, now)
                it[this.change] = change
                it[device] = override?.device
            }
        }
        if (change > first) setUserValue(userId, LAST_CHANGE_KEY, change.toString())
        prune(userId, now)
    }

    /** Tombstones are kept a year; a phone away longer merges everything. */
    private fun prune(
        userId: Int,
        now: Long,
    ) {
        val old =
            DuskreaderSyncRecordTable
                .selectAll()
                .where {
                    (DuskreaderSyncRecordTable.user eq userId) and
                        (DuskreaderSyncRecordTable.deleted eq true) and
                        (DuskreaderSyncRecordTable.updatedAt less now - YEAR_MILLIS)
                }.map { it[DuskreaderSyncRecordTable.change] }
        if (old.isEmpty()) return
        DuskreaderSyncRecordTable.deleteWhere {
            (DuskreaderSyncRecordTable.user eq userId) and
                (DuskreaderSyncRecordTable.deleted eq true) and
                (DuskreaderSyncRecordTable.updatedAt less now - YEAR_MILLIS)
        }
        setUserValue(userId, PRUNED_THROUGH_KEY, maxOf(old.max(), prunedThrough(userId)).toString())
    }

    private fun prunedThrough(userId: Int): Long = userValue(userId, PRUNED_THROUGH_KEY)?.toLongOrNull() ?: 0

    private fun userValue(
        userId: Int,
        key: String,
    ): String? =
        DuskreaderUserSettingTable
            .selectAll()
            .where { (DuskreaderUserSettingTable.user eq userId) and (DuskreaderUserSettingTable.key eq key) }
            .firstOrNull()
            ?.get(DuskreaderUserSettingTable.value)

    private fun setUserValue(
        userId: Int,
        key: String,
        value: String,
    ) {
        DuskreaderUserSettingTable.upsert(DuskreaderUserSettingTable.user, DuskreaderUserSettingTable.key) {
            it[user] = userId
            it[this.key] = key
            it[this.value] = value
        }
    }

    private fun dto(
        record: SyncRecordRow,
        item: SyncItem?,
    ): SyncRecordDto {
        val entry =
            (record.identity["entry"] as? JsonObject)?.let {
                runCatching { syncJson.decodeFromJsonElement(SyncEntryRef.serializer(), it) }.getOrNull()
            }
        return SyncRecordDto(
            kind = record.kind.wire,
            key = record.key,
            entry = item?.entry ?: entry,
            id = record.identity["id"] as? JsonObject ?: JsonObject(emptyMap()),
            value = if (record.deleted) null else item?.value,
            deleted = record.deleted,
            updatedAt = record.updatedAt,
            change = record.change,
            details = if (record.deleted) null else item?.details,
        )
    }

    /** The changes after the phone's cursor, leaving out the ones the phone itself made. */
    fun pull(
        device: SyncDevice,
        request: SyncPullRequest,
        address: String?,
    ): SyncPullResponse =
        lock.withLock {
            transaction {
                val userId = device.userId
                applyPending(userId, null)
                val scan = SyncScanner.scan(userId)
                record(userId, scan, emptyMap())
                val last = lastChange(userId)
                val full = request.cursor > 0 && (request.cursor < prunedThrough(userId) || request.cursor > last)
                val from = if (full || request.cursor < 0) 0 else request.cursor
                // a first or full round only adds and updates, so it gets no tombstones
                val limit = (request.limit ?: DEFAULT_PULL_LIMIT).coerceIn(1, MAX_PULL_LIMIT)
                val rows =
                    DuskreaderSyncRecordTable
                        .selectAll()
                        .where {
                            (DuskreaderSyncRecordTable.user eq userId) and
                                (DuskreaderSyncRecordTable.change greater from) and
                                (DuskreaderSyncRecordTable.device.isNull() or (DuskreaderSyncRecordTable.device neq device.id)) and
                                (if (from == 0L) DuskreaderSyncRecordTable.deleted eq false else Op.TRUE)
                        }.orderBy(DuskreaderSyncRecordTable.change to SortOrder.ASC)
                        .limit(limit + 1)
                        .mapNotNull { it.toRecord() }
                val more = rows.size > limit
                val page = rows.take(limit)
                SyncDevices.seen(device.id, address, request.cursor.takeIf { !full })
                SyncPullResponse(
                    records = page.map { dto(it, scan.items[it.key]) },
                    cursor = if (more) page.last().change else last,
                    more = more,
                    full = full,
                    serverTime = clock(),
                )
            }
        }

    /** Checks a pushed record and works out its key. Null with the reason when it can't be used. */
    private fun check(
        index: Int,
        record: SyncRecordDto,
        offset: Long,
    ): Pair<SyncChange?, String?> {
        val kind = SyncKind.ofWire(record.kind) ?: return null to "unknown-kind"
        if (kind.hasEntry && record.entry == null) return null to "no-entry"
        if (record.entry != null && record.entry.source.toLongOrNull() == null) return null to "bad-entry"
        val key = SyncKeys.key(kind, if (kind.hasEntry) record.entry else null, record.id) ?: return null to "bad-id"
        if (!record.deleted && record.value == null) return null to "no-value"
        val now = clock()
        // the phone's time, by the PC's clock; never in the future
        val updatedAt = (record.updatedAt + offset).coerceIn(0, now)
        return SyncChange(
            index,
            kind,
            key,
            if (kind.hasEntry) record.entry else null,
            record.id,
            SyncState(if (record.deleted) null else record.value, updatedAt, record.deleted),
            record.base ?: 0,
            record.details,
        ) to null
    }

    private fun stateOf(
        record: SyncRecordRow?,
        item: SyncItem?,
    ): SyncState? =
        when {
            record == null && item == null -> null
            record == null -> SyncState(item!!.value, 0, false)
            record.deleted || item == null -> SyncState(null, record.updatedAt, true)
            else -> SyncState(item.value, record.updatedAt, false)
        }

    private fun sameState(
        a: SyncState,
        b: SyncState?,
    ) = b != null && a.deleted == b.deleted && (a.deleted || SyncKeys.hash(a.value) == SyncKeys.hash(b.value))

    /** Applies the phone's changes in one transaction, by the rules, and says what it merged differently. */
    fun push(
        device: SyncDevice,
        request: SyncPushRequest,
        address: String?,
    ): SyncPushResponse {
        require(request.changes.size <= MAX_PUSH_CHANGES) { "At most $MAX_PUSH_CHANGES changes in one push" }
        return lock.withLock {
            // before the phone's first round, a backup of the user's data; the first round only adds and updates
            val firstRound = device.firstPushAt == null
            if (firstRound) {
                try {
                    SyncBackups.beforeFirstRound(device.userId)
                } catch (e: Exception) {
                    logger.error(e) { "The backup before the first sync round failed" }
                    SyncEvents.add(
                        device.userId,
                        "backup-failed",
                        "The backup before the first sync failed; nothing was changed",
                        device.name,
                    )
                    throw SyncBackupFailedException()
                }
            }
            transaction {
                val userId = device.userId
                val now = clock()
                val offset = request.clientTime?.let { now - it } ?: 0
                applyPending(userId, device.id)
                val before = SyncScanner.scan(userId)
                record(userId, before, emptyMap())
                val records = records(userId)

                val refused = mutableListOf<SyncRefused>()
                val checked =
                    request.changes.mapIndexedNotNull { index, record ->
                        val (change, reason) = check(index, record, offset)
                        if (reason != null) refused += SyncRefused(index, reason)
                        if (firstRound && change != null && change.state.deleted) {
                            refused += SyncRefused(index, "first-round")
                            null
                        } else {
                            change
                        }
                    }
                // the same record twice: the newest counts
                val changes =
                    checked
                        .groupBy { it.key }
                        .values
                        .map { same -> same.maxBy { it.state.updatedAt } }
                        .sortedWith(compareBy({ it.kind.ordinal }, { it.index }))

                val phoneEntryAdds =
                    changes
                        .filter { it.kind == SyncKind.CATEGORY_ENTRY && !it.state.deleted }
                        .groupBy {
                            it.id
                                .string("category")
                                .orEmpty()
                                .trim()
                                .lowercase()
                        }.mapValues { (_, adds) -> adds.maxOf { it.state.updatedAt } }

                val overrides = mutableMapOf<String, Override>()
                val mergedKeys = mutableSetOf<String>()
                val needFiles = mutableSetOf<String>()
                val collectionOrders = mutableListOf<SyncChange>()
                var applied = 0
                changes.forEach { change ->
                    val record = records[change.key]
                    val pcState = stateOf(record, before.items[change.key])
                    val context =
                        SyncMergeContext(
                            concurrent = record != null && record.change > change.base && record.device != device.id,
                            pcLatestEntryAddedAt =
                                if (change.kind == SyncKind.CATEGORY) latestEntryAdd(records, change) else null,
                            phoneLatestEntryAddedAt =
                                phoneEntryAdds[
                                    change.id
                                        .string("name")
                                        .orEmpty()
                                        .trim()
                                        .lowercase(),
                                ],
                            zone = zone,
                        )
                    val result = SyncRules.merge(change.kind, pcState, change.state, context)
                    if (pcState == null && result.deleted) return@forEach
                    if (sameState(result, pcState)) {
                        if (!sameState(change.state, pcState)) mergedKeys += change.key
                        applied += 1
                        return@forEach
                    }
                    val outcome =
                        try {
                            transaction { SyncApply.apply(userId, change, result) }
                        } catch (e: SyncRefusedException) {
                            refused += SyncRefused(change.index, e.reason)
                            return@forEach
                        } catch (e: IllegalArgumentException) {
                            refused += SyncRefused(change.index, "bad-value")
                            return@forEach
                        } catch (e: Exception) {
                            logger.warn(e) { "A pushed ${change.kind.wire} record could not be applied" }
                            refused += SyncRefused(change.index, "failed")
                            return@forEach
                        }
                    applied += 1
                    val phoneWon = result == change.state
                    when (outcome) {
                        SyncApplyOutcome.DONE -> {
                            overrides[change.key] = Override(result.updatedAt, if (phoneWon) device.id else null)
                            if (!phoneWon) mergedKeys += change.key
                            if (change.kind == SyncKind.COLLECTION && !result.deleted) collectionOrders += change
                        }

                        SyncApplyOutcome.PENDING, SyncApplyOutcome.WAITING_FOR_FILE -> {
                            keepPending(userId, change, result)
                            if (outcome == SyncApplyOutcome.WAITING_FOR_FILE) {
                                result.value
                                    ?.string("sha256")
                                    ?.lowercase()
                                    ?.let { needFiles += it }
                            }
                        }
                    }
                }
                // a collection's items arrive after the collection, so their order is set at the end
                collectionOrders.forEach { change ->
                    runCatching {
                        transaction { SyncApply.orderCollectionItems(userId, change.id.string("name").orEmpty(), change.state.value!!) }
                    }
                }
                val after = SyncScanner.scan(userId)
                record(userId, after, overrides)

                val current = records(userId)
                val merged = mergedKeys.mapNotNull { key -> current[key]?.let { dto(it, after.items[key]) } }
                val last = lastChange(userId)
                // the cursor moves on only when nothing but this push happened since the phone's pull
                val othersSince =
                    current.values.any {
                        it.change > request.cursor && it.device != device.id && it.key !in mergedKeys
                    }
                val cursor = if (othersSince) request.cursor else last
                SyncDevices.seen(device.id, address)
                if (firstRound) SyncDevices.markFirstPush(device.id)
                if (changes.isNotEmpty()) {
                    SyncEvents.add(userId, "synced", "Received ${changes.size} changes", device.name)
                }
                SyncPushResponse(cursor, clock(), applied, merged, refused.sortedBy { it.index }, needFiles.sorted())
            }
        }
    }

    /** The latest time an entry was added to the category on the PC. */
    private fun latestEntryAdd(
        records: Map<String, SyncRecordRow>,
        change: SyncChange,
    ): Long? {
        val name =
            change.id
                .string("name")
                .orEmpty()
                .trim()
                .lowercase()
        return records.values
            .filter {
                it.kind == SyncKind.CATEGORY_ENTRY &&
                    !it.deleted &&
                    (it.identity["id"] as? JsonObject)?.string("category")?.trim()?.lowercase() == name
            }.maxOfOrNull { it.updatedAt }
    }

    private fun keepPending(
        userId: Int,
        change: SyncChange,
        result: SyncState,
    ) {
        val mangaId = SyncApply.findOrCreateEntry(change.entry ?: return)
        val record = change.toRecord().copy(value = result.value, updatedAt = result.updatedAt)
        DuskreaderSyncPendingTable.upsert(
            DuskreaderSyncPendingTable.user,
            DuskreaderSyncPendingTable.kind,
            DuskreaderSyncPendingTable.key,
        ) {
            it[user] = userId
            it[kind] = change.kind.wire
            it[key] = change.key
            it[manga] = mangaId
            it[this.record] = syncJson.encodeToString(SyncRecordDto.serializer(), record)
            it[sha256] = if (change.kind == SyncKind.IMAGE) result.value?.string("sha256")?.lowercase() else null
            it[updatedAt] = result.updatedAt
            it[createdAt] = clock()
        }
    }

    /** Progress that waited for its chapter, now that the source may list it. Under the lock. */
    private fun applyPending(
        userId: Int,
        deviceId: Int?,
    ) {
        val now = clock()
        DuskreaderSyncPendingTable.deleteWhere {
            (DuskreaderSyncPendingTable.user eq userId) and (DuskreaderSyncPendingTable.createdAt less now - YEAR_MILLIS)
        }
        DuskreaderSyncPendingTable
            .selectAll()
            .where { (DuskreaderSyncPendingTable.user eq userId) and (DuskreaderSyncPendingTable.kind eq SyncKind.PROGRESS.wire) }
            .toList()
            .forEach { row ->
                val record =
                    runCatching {
                        syncJson.decodeFromString(
                            SyncRecordDto.serializer(),
                            row[DuskreaderSyncPendingTable.record],
                        )
                    }.getOrNull()
                val chapterUrl = record?.id?.string("chapterUrl")
                val value = record?.value
                if (record == null || chapterUrl == null || value == null) {
                    deletePending(userId, row[DuskreaderSyncPendingTable.kind], row[DuskreaderSyncPendingTable.key])
                    return@forEach
                }
                val chapterIds =
                    SyncApply.progressChapters(
                        row[DuskreaderSyncPendingTable.manga].value,
                        chapterUrl,
                        value.double("chapterNumber"),
                    )
                if (chapterIds.isEmpty()) return@forEach
                SyncApply.applyProgress(userId, chapterIds, SyncState(value, record.updatedAt, false))
                deletePending(userId, row[DuskreaderSyncPendingTable.kind], row[DuskreaderSyncPendingTable.key])
            }
    }

    private fun deletePending(
        userId: Int,
        kind: String,
        key: String,
    ) {
        DuskreaderSyncPendingTable.deleteWhere {
            (DuskreaderSyncPendingTable.user eq userId) and (DuskreaderSyncPendingTable.kind eq kind) and
                (DuskreaderSyncPendingTable.key eq key)
        }
    }

    fun pendingCount(userId: Int): Int =
        transaction {
            DuskreaderSyncPendingTable
                .selectAll()
                .where { DuskreaderSyncPendingTable.user eq userId }
                .count()
                .toInt()
        }

    private val sha256Pattern = Regex("[0-9a-f]{64}")

    /** Of the hashes the phone has, those whose file the PC lacks. */
    fun missingFiles(
        userId: Int,
        hashes: List<String>,
    ): List<String> =
        transaction {
            hashes
                .map { it.lowercase() }
                .filter { sha256Pattern.matches(it) }
                .distinct()
                .filter { SyncApply.fileWithHash(userId, it) == null }
        }

    /** The file of one of the user's images with this hash. */
    fun imageFile(
        userId: Int,
        sha256: String,
    ): File? {
        val hash = sha256.lowercase().takeIf { sha256Pattern.matches(it) } ?: return null
        return transaction { SyncApplyFiles.file(userId, hash) }
    }

    /**
     * Stores an image file the phone sent, once it checked that it is what the records wait for: the same hash, at most
     * 30 MB, and the bytes of a JPEG, PNG, WebP, GIF or AVIF image. Anything else is dropped and reported.
     */
    fun storeFile(
        device: SyncDevice,
        sha256: String,
        bytes: ByteArray,
    ): SyncStoreFileResult {
        val userId = device.userId
        val hash = sha256.lowercase()
        val result =
            when {
                bytes.size > ImageStore.MAX_BYTES -> SyncStoreFileResult.TOO_LARGE
                !sha256Pattern.matches(hash) || SyncKeys.sha256(bytes) != hash -> SyncStoreFileResult.WRONG_HASH
                ImageType.of(bytes) == null -> SyncStoreFileResult.NOT_AN_IMAGE
                else -> null
            }
        if (result != null) {
            SyncEvents.add(userId, "image-refused", "An image file was refused: ${result.name.lowercase().replace('_', ' ')}", device.name)
            return result
        }
        return lock.withLock {
            transaction {
                val waiting =
                    DuskreaderSyncPendingTable
                        .selectAll()
                        .where {
                            (DuskreaderSyncPendingTable.user eq userId) and
                                (DuskreaderSyncPendingTable.kind eq SyncKind.IMAGE.wire) and
                                (DuskreaderSyncPendingTable.sha256 eq hash)
                        }.toList()
                if (waiting.isEmpty()) return@transaction SyncStoreFileResult.NOT_EXPECTED
                val fileName =
                    try {
                        SyncApply.fileWithHash(userId, hash) ?: ImageStore.add(bytes)
                    } catch (e: ImageTooLargeException) {
                        return@transaction SyncStoreFileResult.TOO_LARGE
                    } catch (e: NotAnImageException) {
                        return@transaction SyncStoreFileResult.NOT_AN_IMAGE
                    }
                val overrides = mutableMapOf<String, Override>()
                waiting.forEach { row ->
                    val record =
                        runCatching { syncJson.decodeFromString(SyncRecordDto.serializer(), row[DuskreaderSyncPendingTable.record]) }
                            .getOrNull()
                    val syncId = record?.id?.string("syncId")
                    val value = record?.value
                    if (record != null && syncId != null && value != null && SyncApply.imageBySyncId(userId, syncId) == null) {
                        try {
                            transaction {
                                SyncApply.insertImage(userId, row[DuskreaderSyncPendingTable.manga].value, syncId, hash, fileName, value)
                            }
                            overrides[row[DuskreaderSyncPendingTable.key]] = Override(record.updatedAt, device.id)
                        } catch (e: Exception) {
                            logger.warn(e) { "A synced image could not be added" }
                        }
                    }
                    deletePending(userId, SyncKind.IMAGE.wire, row[DuskreaderSyncPendingTable.key])
                }
                record(userId, SyncScanner.scan(userId), overrides)
                SyncStoreFileResult.STORED
            }
        }
    }
}

/** Reading image files for the sync API. */
internal object SyncApplyFiles {
    fun file(
        userId: Int,
        sha256: String,
    ): File? =
        (DuskreaderSyncImageTable innerJoin DuskreaderChapterImageTable)
            .selectAll()
            .where { (DuskreaderSyncImageTable.sha256 eq sha256) and (DuskreaderChapterImageTable.user eq userId) }
            .firstNotNullOfOrNull { ImageStore.file(it[DuskreaderChapterImageTable.fileName]) }
}
