/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.sync

import kotlinx.serialization.builtins.ListSerializer
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import suwayomi.tachidesk.manga.impl.backup.BackupFlags
import suwayomi.tachidesk.manga.impl.backup.proto.ProtoBackupExport
import suwayomi.tachidesk.server.ApplicationDirs
import uy.kohesive.injekt.injectLazy
import java.io.File
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter

/**
 * Backups made before a phone's first sync round: Suwayomi's own backup of the user, and a copy of what sync reads of
 * our tables (which Suwayomi's backup doesn't include), as sync records. Kept in `duskreader/sync-backups` in the data
 * folder, the last [KEEP] of each kind per user.
 */
object SyncBackups {
    const val KEEP = 10
    private val applicationDirs: ApplicationDirs by injectLazy()
    private val stampFormat = DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss-SSS")

    /** Set by tests. */
    var directoryOverride: File? = null

    val directory: File
        get() = directoryOverride ?: File(applicationDirs.dataRoot, "duskreader/sync-backups")

    /** Writes both backups; throws when either fails, so the round doesn't go on without them. */
    fun beforeFirstRound(userId: Int): List<File> {
        val dir = directory.apply { mkdirs() }
        val stamp = LocalDateTime.now().format(stampFormat)
        val suwayomi = File(dir, "suwayomi-user$userId-$stamp.tachibk")
        val duskreader = File(dir, "duskreader-user$userId-$stamp.json")
        ProtoBackupExport.createBackup(userId, BackupFlags.fromServerConfig()).use { input ->
            suwayomi.outputStream().use { input.copyTo(it) }
        }
        val records =
            transaction {
                SyncScanner.scan(userId).items.values.map {
                    SyncRecordDto(kind = it.kind.wire, key = it.key, entry = it.entry, id = it.id, value = it.value, details = it.details)
                }
            }
        duskreader.writeText(syncJson.encodeToString(ListSerializer(SyncRecordDto.serializer()), records))
        listOf("suwayomi-user$userId-", "duskreader-user$userId-").forEach { prefix ->
            dir
                .listFiles { file -> file.name.startsWith(prefix) }
                ?.sortedByDescending { it.name }
                ?.drop(KEEP)
                ?.forEach { it.delete() }
        }
        return listOf(suwayomi, duskreader)
    }
}
