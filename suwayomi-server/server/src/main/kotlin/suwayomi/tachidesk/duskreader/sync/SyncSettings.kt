/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.sync

import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import org.jetbrains.exposed.v1.jdbc.update
import suwayomi.tachidesk.duskreader.DuskreaderServerSettings
import suwayomi.tachidesk.duskreader.saved.DuskreaderUserSettingTable

/**
 * The server settings of phone sync, in our own preference store (`duskreader_server`), like the images folder. Sync is
 * off until a user who may change the server settings turns it on.
 */
object SyncSettings {
    const val DEFAULT_HTTPS_PORT = 4591
    private const val ENABLED_KEY = "sync.enabled"
    private const val HTTPS_PORT_KEY = "sync.httpsPort"
    private const val ALLOW_UNENCRYPTED_KEY = "sync.allowUnencrypted"
    const val KEYSTORE_PASSWORD_KEY = "sync.keystorePassword"

    private val store get() = DuskreaderServerSettings.store

    var enabled: Boolean
        get() = store.get(ENABLED_KEY) == "true"
        set(value) = store.set(ENABLED_KEY, value.toString())

    var httpsPort: Int
        get() = store.get(HTTPS_PORT_KEY)?.toIntOrNull()?.takeIf { it in 1..65535 } ?: DEFAULT_HTTPS_PORT
        set(value) = store.set(HTTPS_PORT_KEY, value.toString())

    /** Plain HTTP on the server's own port, from private network addresses and phones that allow it too. */
    var allowUnencrypted: Boolean
        get() = store.get(ALLOW_UNENCRYPTED_KEY) == "true"
        set(value) = store.set(ALLOW_UNENCRYPTED_KEY, value.toString())
}

@Serializable
data class SyncEvent(
    val at: Long,
    /** paired, unpaired, synced, image-refused or backup-failed. */
    val type: String,
    val device: String? = null,
    val text: String,
)

/** The last 50 things that happened with a user's sync, for the settings page. Kept in our per-user settings table. */
object SyncEvents {
    private const val KEY = "sync.events"
    const val MAX_EVENTS = 50
    private val serializer = ListSerializer(SyncEvent.serializer())

    fun list(userId: Int): List<SyncEvent> =
        transaction {
            DuskreaderUserSettingTable
                .selectAll()
                .where { (DuskreaderUserSettingTable.user eq userId) and (DuskreaderUserSettingTable.key eq KEY) }
                .firstOrNull()
                ?.get(DuskreaderUserSettingTable.value)
                ?.let { runCatching { syncJson.decodeFromString(serializer, it) }.getOrNull() }
                .orEmpty()
        }

    fun add(
        userId: Int,
        type: String,
        text: String,
        device: String? = null,
    ) {
        transaction {
            val events = (listOf(SyncEvent(System.currentTimeMillis(), type, device, text)) + list(userId)).take(MAX_EVENTS)
            val encoded = syncJson.encodeToString(serializer, events)
            val updated =
                DuskreaderUserSettingTable.update({
                    (DuskreaderUserSettingTable.user eq userId) and (DuskreaderUserSettingTable.key eq KEY)
                }) { it[value] = encoded }
            if (updated == 0) {
                DuskreaderUserSettingTable.insert {
                    it[user] = userId
                    it[key] = KEY
                    it[value] = encoded
                }
            }
        }
    }
}
