/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.sync

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.neq
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import suwayomi.tachidesk.graphql.types.AuthMode
import suwayomi.tachidesk.manga.model.table.MangaTable
import suwayomi.tachidesk.manga.model.table.MangaUserTable
import suwayomi.tachidesk.manga.model.table.SourceTable
import suwayomi.tachidesk.server.JavalinSetup
import suwayomi.tachidesk.server.serverConfig
import java.net.InetAddress
import java.net.NetworkInterface

enum class SyncPairRefusal {
    /** Phone sync is turned off. */
    SYNC_OFF,

    /** No login is set up, so only the PC itself may pair a phone, and this request came from another computer. */
    NOT_FROM_THIS_PC,
}

/** A source of entries in the user's library that isn't installed, so their chapters (and waiting progress) can't load. */
data class SyncMissingSource(
    val sourceId: Long,
    val entries: Int,
    val titles: List<String>,
)

/** What the settings page needs to know, and who may pair. */
object SyncStatus {
    /** Whether Suwayomi's login is off, where every visitor counts as the admin. */
    fun isLoginOff(): Boolean = serverConfig.authMode.value == AuthMode.NONE

    /**
     * Why the user may not make a pairing code now, or null. With no login anyone on the network is the admin, so a
     * code can only be made from the PC itself.
     */
    fun pairRefusal(address: String?): SyncPairRefusal? =
        when {
            !SyncSettings.enabled -> SyncPairRefusal.SYNC_OFF
            isLoginOff() && !isThisComputer(address) -> SyncPairRefusal.NOT_FROM_THIS_PC
            else -> null
        }

    fun isThisComputer(address: String?): Boolean {
        if (address.isNullOrBlank() || !address.all { it.isLetterOrDigit() || it == '.' || it == ':' || it == '%' }) return false
        return try {
            val inet = InetAddress.getByName(address.substringBefore('%'))
            inet.isLoopbackAddress || NetworkInterface.getByInetAddress(inet) != null
        } catch (e: Exception) {
            false
        }
    }

    /** The address the server (and so the sync listener) listens on, like 0.0.0.0 for all of them. */
    fun listenAddress(): String = runCatching { serverConfig.ip.value }.getOrDefault("0.0.0.0")

    /**
     * The PC's addresses on the home network, then its VPN ones (Tailscale's 100.64.0.0/10). None when the server
     * listens only on this computer (127.0.0.1), as a phone couldn't reach it.
     */
    fun networkAddresses(): List<String> {
        val listen = listenAddress()
        val all =
            try {
                if (listen == "0.0.0.0" || listen == "::") JavalinSetup.getIPv4Addresses() else listOf(listen)
            } catch (e: Exception) {
                emptyList()
            }
        val usable = all.filter { DuskreaderSyncApi.isPrivateAddress(it) && !it.startsWith("127.") }.distinct()
        return usable.filterNot { it.startsWith("100.") } + usable.filter { it.startsWith("100.") }
    }

    fun httpsAddresses(): List<String> {
        val port = DuskreaderSyncListener.port ?: SyncSettings.httpsPort
        return networkAddresses().map { "https://$it:$port" }
    }

    fun unencryptedAddresses(): List<String> {
        if (!SyncSettings.allowUnencrypted) return emptyList()
        val port = runCatching { serverConfig.port.value }.getOrDefault(4567)
        return networkAddresses().map { "http://$it:$port" }
    }

    /** What the pairing QR code holds: the code, the PC's addresses and its certificate's fingerprint. */
    fun qrText(code: String): String =
        JsonObject(
            buildMap {
                put("duskreaderSync", JsonPrimitive(1))
                put("code", JsonPrimitive(code))
                put("addresses", JsonArray(httpsAddresses().map(::JsonPrimitive)))
                unencryptedAddresses().takeIf { it.isNotEmpty() }?.let { put("unencryptedAddresses", JsonArray(it.map(::JsonPrimitive))) }
                SyncCertificate.fingerprintIfMade()?.let { put("fingerprint", JsonPrimitive(it)) }
            },
        ).toString()

    fun missingSources(userId: Int): List<SyncMissingSource> =
        transaction {
            val installed = SourceTable.selectAll().map { it[SourceTable.id].value }.toSet()
            (MangaTable innerJoin MangaUserTable)
                .selectAll()
                .where { (MangaUserTable.user eq userId) and (MangaUserTable.inLibrary eq true) and (MangaTable.sourceReference neq 0L) }
                .filter { it[MangaTable.sourceReference] !in installed }
                .groupBy({ it[MangaTable.sourceReference] }, { it[MangaTable.title] })
                .map { (source, titles) -> SyncMissingSource(source, titles.size, titles.sorted().take(3)) }
                .sortedByDescending { it.entries }
        }
}
