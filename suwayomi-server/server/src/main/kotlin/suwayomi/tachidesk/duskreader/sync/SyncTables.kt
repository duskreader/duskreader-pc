/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.sync

import org.jetbrains.exposed.v1.core.ReferenceOption
import org.jetbrains.exposed.v1.core.Table
import org.jetbrains.exposed.v1.core.dao.id.IntIdTable
import suwayomi.tachidesk.duskreader.saved.DuskreaderChapterImageTable
import suwayomi.tachidesk.global.model.table.UserAccountTable
import suwayomi.tachidesk.manga.model.table.MangaTable

/** A phone paired with a PC user. Only a hash of its token is kept, so the token can't be read back. */
object DuskreaderSyncDeviceTable : IntIdTable("duskreader_sync_device") {
    val user = reference("user_id", UserAccountTable, onDelete = ReferenceOption.CASCADE)
    val name = varchar("name", MAX_NAME_LENGTH)

    /** SHA-256 of the token, in hex. */
    val tokenHash = varchar("token_hash", 64).uniqueIndex("duskreader_sync_device_token")

    /** Milliseconds since the epoch, as are all times in these tables. */
    val pairedAt = long("paired_at")
    val lastSeenAt = long("last_seen_at").default(0)
    val lastAddress = varchar("last_address", 64).nullable()

    /** The last cursor the phone said it has stored. */
    val cursor = long("cursor").default(0)

    /** The phone ticked "Allow unencrypted sync" when it paired, so plain HTTP is accepted from it when the PC allows it too. */
    val unencryptedAllowed = bool("unencrypted_allowed").default(false)

    /** When its first push was applied; the first round only adds and updates. */
    val firstPushAt = long("first_push_at").nullable()

    /** When the device was unpaired; its token is refused from then on. */
    val revokedAt = long("revoked_at").nullable()

    const val MAX_NAME_LENGTH = 100
}

/** A one-time pairing code, stored only as a bcrypt hash like Suwayomi's own one-time codes. */
object DuskreaderSyncPairCodeTable : IntIdTable("duskreader_sync_pair_code") {
    val user = reference("user_id", UserAccountTable, onDelete = ReferenceOption.CASCADE)
    val codeHash = varchar("code_hash", 90)
    val createdAt = long("created_at")
    val expiresAt = long("expires_at")
    val usedAt = long("used_at").nullable()
}

/**
 * What the PC last synced of each record of a user, numbered by change. It is both the change log (a pull asks for the
 * rows after its cursor) and the store of tombstones, so our other tables and Suwayomi's get no new columns.
 */
object DuskreaderSyncRecordTable : Table("duskreader_sync_record") {
    val user = reference("user_id", UserAccountTable, onDelete = ReferenceOption.CASCADE)
    val kind = varchar("kind", 32)

    /** SHA-256 of the record's identity (see [SyncKeys]), in hex. */
    val key = varchar("key", 64)

    /** The record's identity as JSON (entry and id), so a tombstone still says what was deleted. */
    val identity = text("identity_json")

    /** The entry the record belongs to, if it is still on the server; not a reference, so tombstones outlive it. */
    val manga = integer("manga_id").nullable()

    /** Hash of the value last synced, to find changes that didn't come through our repositories. */
    val hash = varchar("hash", 64)
    val updatedAt = long("updated_at")
    val deleted = bool("deleted").default(false)

    /** Numbers every change of every user, from 1; never reused. */
    val change = long("change_number")

    /** The device whose push made the last change, or null when it was made on the PC or merged there. */
    val device = integer("device_id").nullable()

    override val primaryKey = PrimaryKey(user, kind, key)

    init {
        index("duskreader_sync_record_change", false, user, change)
    }
}

/** The sync id (made at first sync) and the SHA-256 of the file of each saved image. */
object DuskreaderSyncImageTable : Table("duskreader_sync_image") {
    val image = reference("image_id", DuskreaderChapterImageTable, onDelete = ReferenceOption.CASCADE)
    val syncId = varchar("sync_id", 36)
    val sha256 = varchar("sha256", 64)

    override val primaryKey = PrimaryKey(image)

    init {
        uniqueIndex("duskreader_sync_image_sync_id", syncId)
        index("duskreader_sync_image_sha256", false, sha256)
    }
}

/**
 * Pushed records that wait for something: progress for chapters the source hasn't listed yet, and images whose file
 * hasn't arrived. Dropped after a year.
 */
object DuskreaderSyncPendingTable : Table("duskreader_sync_pending") {
    val user = reference("user_id", UserAccountTable, onDelete = ReferenceOption.CASCADE)
    val kind = varchar("kind", 32)
    val key = varchar("key", 64)
    val manga = reference("manga_id", MangaTable, onDelete = ReferenceOption.CASCADE)

    /** The pushed record as JSON. */
    val record = text("record_json")

    /** The image file it waits for, for images. */
    val sha256 = varchar("sha256", 64).nullable()
    val updatedAt = long("updated_at")
    val createdAt = long("created_at")

    override val primaryKey = PrimaryKey(user, kind, key)
}
