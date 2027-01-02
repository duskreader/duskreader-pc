/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.graphql

import com.expediagroup.graphql.generator.annotations.GraphQLDescription
import graphql.schema.DataFetchingEnvironment
import io.javalin.http.Context
import suwayomi.tachidesk.duskreader.sync.DuskreaderSync
import suwayomi.tachidesk.duskreader.sync.DuskreaderSyncListener
import suwayomi.tachidesk.duskreader.sync.SyncCertificate
import suwayomi.tachidesk.duskreader.sync.SyncDevice
import suwayomi.tachidesk.duskreader.sync.SyncEvent
import suwayomi.tachidesk.duskreader.sync.SyncEvents
import suwayomi.tachidesk.duskreader.sync.SyncMissingSource
import suwayomi.tachidesk.duskreader.sync.SyncPairRefusal
import suwayomi.tachidesk.duskreader.sync.SyncSettings
import suwayomi.tachidesk.duskreader.sync.SyncStatus

/** Where a GraphQL request came from, to let only the PC itself pair a phone when there is no login. */
object DuskreaderSyncRequest {
    /** Tests put the address here, as they run GraphQL without Javalin. */
    const val ADDRESS_KEY = "duskreaderSyncRequestAddress"

    fun address(environment: DataFetchingEnvironment): String? {
        val context = environment.graphQlContext.get<Any>(Context::class) as? Context
        return context?.req()?.remoteAddr ?: environment.graphQlContext.get<Any>(ADDRESS_KEY) as? String
    }
}

@GraphQLDescription("A phone paired with the signed-in user")
data class DuskreaderSyncDevice(
    val id: Int,
    val name: String,
    @GraphQLDescription("Milliseconds since the epoch")
    val pairedAt: Long,
    @GraphQLDescription("When it last synced or paired, in milliseconds since the epoch")
    val lastSeenAt: Long,
    val lastAddress: String?,
    @GraphQLDescription("The phone allowed plain HTTP when it paired")
    val allowsUnencrypted: Boolean,
) {
    companion object {
        fun of(device: SyncDevice) =
            DuskreaderSyncDevice(device.id, device.name, device.pairedAt, device.lastSeenAt, device.lastAddress, device.unencryptedAllowed)
    }
}

data class DuskreaderSyncEvent(
    val at: Long,
    @GraphQLDescription("paired, unpaired, synced, image-refused or backup-failed")
    val type: String,
    val device: String?,
    val text: String,
) {
    companion object {
        fun of(event: SyncEvent) = DuskreaderSyncEvent(event.at, event.type, event.device, event.text)
    }
}

data class DuskreaderSyncMissingSource(
    @GraphQLDescription("The source id, as a string")
    val sourceId: String,
    val entries: Int,
    @GraphQLDescription("Up to three titles of its entries")
    val titles: List<String>,
) {
    companion object {
        fun of(source: SyncMissingSource) = DuskreaderSyncMissingSource(source.sourceId.toString(), source.entries, source.titles)
    }
}

@GraphQLDescription("Phone sync as the signed-in user sees it")
data class DuskreaderSyncStatus(
    @GraphQLDescription("Phone sync is on (off by default)")
    val enabled: Boolean,
    @GraphQLDescription("The HTTPS listener runs")
    val listening: Boolean,
    @GraphQLDescription("The port set for HTTPS")
    val httpsPort: Int,
    @GraphQLDescription("Why the HTTPS listener doesn't run although sync is on, such as a port in use")
    val listenerError: String?,
    val allowUnencrypted: Boolean,
    @GraphQLDescription("Whether the signed-in user may change these settings, which needs the permission to manage the settings")
    val canChangeSettings: Boolean,
    @GraphQLDescription("SHA-256 of the PC's certificate, once sync was turned on; the phone pins it")
    val certificateFingerprint: String?,
    @GraphQLDescription("The HTTPS addresses a phone can use, home network first")
    val addresses: List<String>,
    @GraphQLDescription("Plain HTTP addresses, only when unencrypted sync is allowed")
    val unencryptedAddresses: List<String>,
    @GraphQLDescription("The address the server listens on; 127.0.0.1 means only this computer, so no phone can reach it")
    val listenAddress: String,
    @GraphQLDescription("No login is set up, so anyone on the network can open the PC library")
    val loginOff: Boolean,
    @GraphQLDescription("Why a pairing code can't be made from here, or null")
    val pairRefusal: SyncPairRefusal?,
    @GraphQLDescription("Progress that waits for chapters the source hasn't listed, and images that wait for their file")
    val pending: Int,
    val sourcesToInstall: List<DuskreaderSyncMissingSource>,
    @GraphQLDescription("The last 50 events, newest first")
    val events: List<DuskreaderSyncEvent>,
) {
    companion object {
        fun of(
            userId: Int,
            canChangeSettings: Boolean,
            address: String?,
        ) = DuskreaderSyncStatus(
            enabled = SyncSettings.enabled,
            listening = DuskreaderSyncListener.port != null,
            httpsPort = SyncSettings.httpsPort,
            listenerError = DuskreaderSyncListener.error,
            allowUnencrypted = SyncSettings.allowUnencrypted,
            canChangeSettings = canChangeSettings,
            certificateFingerprint = if (SyncSettings.enabled) SyncCertificate.fingerprintIfMade() else null,
            addresses = if (SyncSettings.enabled) SyncStatus.httpsAddresses() else emptyList(),
            unencryptedAddresses = if (SyncSettings.enabled) SyncStatus.unencryptedAddresses() else emptyList(),
            listenAddress = SyncStatus.listenAddress(),
            loginOff = SyncStatus.isLoginOff(),
            pairRefusal = SyncStatus.pairRefusal(address),
            pending = DuskreaderSync.pendingCount(userId),
            sourcesToInstall = SyncStatus.missingSources(userId).map { DuskreaderSyncMissingSource.of(it) },
            events = SyncEvents.list(userId).map { DuskreaderSyncEvent.of(it) },
        )
    }
}
