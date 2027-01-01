/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.graphql

import com.expediagroup.graphql.generator.annotations.GraphQLDescription
import com.expediagroup.graphql.generator.annotations.GraphQLIgnore
import graphql.schema.DataFetchingEnvironment
import suwayomi.tachidesk.duskreader.sync.DuskreaderSyncListener
import suwayomi.tachidesk.duskreader.sync.SyncCertificate
import suwayomi.tachidesk.duskreader.sync.SyncDevices
import suwayomi.tachidesk.duskreader.sync.SyncEvents
import suwayomi.tachidesk.duskreader.sync.SyncPairRefusal
import suwayomi.tachidesk.duskreader.sync.SyncSettings
import suwayomi.tachidesk.duskreader.sync.SyncStatus
import suwayomi.tachidesk.graphql.directives.RequireAuth
import suwayomi.tachidesk.graphql.directives.RequirePermissions
import suwayomi.tachidesk.server.serverConfig
import suwayomi.tachidesk.server.user.UserPermission

enum class DuskreaderPairingCodeResult {
    DONE,
    SYNC_OFF,
    NOT_FROM_THIS_PC,
}

enum class DuskreaderSyncDeviceResult {
    DONE,
    NOT_FOUND,
    INVALID_NAME,
}

enum class DuskreaderSyncSettingsResult {
    DONE,

    /** Not 1 to 65535, or the port of the server itself. */
    INVALID_PORT,
}

@GraphQLDescription("A one-time code for pairing a phone, valid for 10 minutes")
data class DuskreaderPairingCode(
    @GraphQLDescription("Like K7QM-4XPD")
    val code: String,
    @GraphQLDescription("Milliseconds since the epoch")
    val expiresAt: Long,
    @GraphQLDescription("The text of the QR code: JSON with the code, the PC's addresses and its certificate's fingerprint")
    val qrText: String,
    val addresses: List<String>,
    val certificateFingerprint: String?,
)

class DuskreaderSyncMutation {
    data class CreateDuskreaderPairingCodeInput(
        val clientMutationId: String? = null,
    )

    data class CreateDuskreaderPairingCodePayload(
        val clientMutationId: String?,
        val result: DuskreaderPairingCodeResult,
        @GraphQLDescription("Only when the result is DONE. Earlier unused codes of the user stop working.")
        val pairingCode: DuskreaderPairingCode?,
    )

    @RequireAuth
    @GraphQLDescription(
        "Makes a one-time pairing code for the signed-in user's phone. With no login set up, only from the PC itself.",
    )
    fun createDuskreaderPairingCode(
        @GraphQLIgnore userId: Int,
        input: CreateDuskreaderPairingCodeInput,
        dataFetchingEnvironment: DataFetchingEnvironment,
    ): CreateDuskreaderPairingCodePayload {
        when (SyncStatus.pairRefusal(DuskreaderSyncRequest.address(dataFetchingEnvironment))) {
            SyncPairRefusal.SYNC_OFF -> {
                return CreateDuskreaderPairingCodePayload(input.clientMutationId, DuskreaderPairingCodeResult.SYNC_OFF, null)
            }

            SyncPairRefusal.NOT_FROM_THIS_PC -> {
                return CreateDuskreaderPairingCodePayload(input.clientMutationId, DuskreaderPairingCodeResult.NOT_FROM_THIS_PC, null)
            }

            null -> {}
        }
        val code = SyncDevices.createCode(userId)
        val fingerprint = runCatching { SyncCertificate.loadOrCreate().fingerprint }.getOrNull()
        return CreateDuskreaderPairingCodePayload(
            input.clientMutationId,
            DuskreaderPairingCodeResult.DONE,
            DuskreaderPairingCode(code.code, code.expiresAt, SyncStatus.qrText(code.code), SyncStatus.httpsAddresses(), fingerprint),
        )
    }

    data class RenameDuskreaderDeviceInput(
        val clientMutationId: String? = null,
        val id: Int,
        val name: String,
    )

    data class DuskreaderSyncDevicesPayload(
        val clientMutationId: String?,
        val result: DuskreaderSyncDeviceResult,
        val devices: List<DuskreaderSyncDevice>,
    )

    @RequireAuth
    fun renameDuskreaderDevice(
        @GraphQLIgnore userId: Int,
        input: RenameDuskreaderDeviceInput,
    ): DuskreaderSyncDevicesPayload {
        val result =
            when {
                input.name.trim().let { it.isEmpty() || it.length > 100 } -> DuskreaderSyncDeviceResult.INVALID_NAME
                SyncDevices.rename(userId, input.id, input.name) -> DuskreaderSyncDeviceResult.DONE
                else -> DuskreaderSyncDeviceResult.NOT_FOUND
            }
        return DuskreaderSyncDevicesPayload(input.clientMutationId, result, devices(userId))
    }

    data class UnpairDuskreaderDeviceInput(
        val clientMutationId: String? = null,
        val id: Int,
    )

    @RequireAuth
    @GraphQLDescription("Stops the phone's token at once, for a lost phone too. Nothing it synced is deleted.")
    fun unpairDuskreaderDevice(
        @GraphQLIgnore userId: Int,
        input: UnpairDuskreaderDeviceInput,
    ): DuskreaderSyncDevicesPayload {
        val device = SyncDevices.unpair(userId, input.id)
        device?.let { SyncEvents.add(userId, "unpaired", "Unpaired on the PC", it.name) }
        val result = if (device != null) DuskreaderSyncDeviceResult.DONE else DuskreaderSyncDeviceResult.NOT_FOUND
        return DuskreaderSyncDevicesPayload(input.clientMutationId, result, devices(userId))
    }

    private fun devices(userId: Int) = SyncDevices.devices(userId).map { DuskreaderSyncDevice.of(it) }

    data class SetDuskreaderSyncSettingsInput(
        val clientMutationId: String? = null,
        val enabled: Boolean? = null,
        val httpsPort: Int? = null,
        val allowUnencrypted: Boolean? = null,
    )

    data class SetDuskreaderSyncSettingsPayload(
        val clientMutationId: String?,
        val result: DuskreaderSyncSettingsResult,
        val status: DuskreaderSyncStatus,
    )

    @RequireAuth
    @RequirePermissions(UserPermission.MANAGE_SETTINGS)
    @GraphQLDescription(
        "Turns phone sync on or off (the HTTPS listener starts or stops), sets its port and whether plain HTTP is " +
            "allowed from private network addresses. Settings of the server, not of one user.",
    )
    fun setDuskreaderSyncSettings(
        @GraphQLIgnore userId: Int,
        input: SetDuskreaderSyncSettingsInput,
        dataFetchingEnvironment: DataFetchingEnvironment,
    ): SetDuskreaderSyncSettingsPayload {
        val serverPort = runCatching { serverConfig.port.value }.getOrNull()
        val result =
            if (input.httpsPort != null && (input.httpsPort !in 1..65535 || input.httpsPort == serverPort)) {
                DuskreaderSyncSettingsResult.INVALID_PORT
            } else {
                input.httpsPort?.let { SyncSettings.httpsPort = it }
                input.allowUnencrypted?.let { SyncSettings.allowUnencrypted = it }
                input.enabled?.let { SyncSettings.enabled = it }
                if (input.enabled != null || input.httpsPort != null) DuskreaderSyncListener.apply()
                DuskreaderSyncSettingsResult.DONE
            }
        return SetDuskreaderSyncSettingsPayload(
            input.clientMutationId,
            result,
            DuskreaderSyncStatus.of(userId, canChangeSettings = true, DuskreaderSyncRequest.address(dataFetchingEnvironment)),
        )
    }
}
