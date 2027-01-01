/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.graphql

import com.expediagroup.graphql.generator.annotations.GraphQLDescription
import com.expediagroup.graphql.generator.annotations.GraphQLIgnore
import suwayomi.tachidesk.duskreader.update.DuskreaderUpdates
import suwayomi.tachidesk.graphql.directives.RequireAuth
import suwayomi.tachidesk.server.JavalinSetup.future
import suwayomi.tachidesk.server.user.UserRole
import java.util.concurrent.CompletableFuture

/** Checking, downloading and installing new versions. Admins only; nothing happens without one of these calls. */
class DuskreaderUpdateMutation {
    data class DuskreaderUpdatePayload(
        val clientMutationId: String?,
        val update: DuskreaderUpdateStatus,
    )

    data class CheckDuskreaderUpdateInput(
        val clientMutationId: String? = null,
    )

    @RequireAuth
    @GraphQLDescription("Asks GitHub for new versions now. Within a minute of the last check it answers with that one.")
    fun checkDuskreaderUpdate(
        @GraphQLIgnore role: List<UserRole>,
        input: CheckDuskreaderUpdateInput,
    ): CompletableFuture<DuskreaderUpdatePayload> {
        requireAdmin(role)
        return future {
            DuskreaderUpdates.manager.checkForUpdates(manual = true)
            DuskreaderUpdatePayload(input.clientMutationId, DuskreaderUpdateStatus.of(DuskreaderUpdates.manager, role))
        }
    }

    data class SetDuskreaderUpdateSettingsInput(
        val clientMutationId: String? = null,
        val autoCheck: Boolean? = null,
        @GraphQLDescription("A version not to be told about again, or an empty string to be told about every version")
        val skippedVersion: String? = null,
    )

    @RequireAuth
    fun setDuskreaderUpdateSettings(
        @GraphQLIgnore role: List<UserRole>,
        input: SetDuskreaderUpdateSettingsInput,
    ): DuskreaderUpdatePayload {
        requireAdmin(role)
        DuskreaderUpdates.manager.setSettings(input.autoCheck, input.skippedVersion)
        return DuskreaderUpdatePayload(input.clientMutationId, DuskreaderUpdateStatus.of(DuskreaderUpdates.manager, role))
    }

    data class DuskreaderUpdateVersionInput(
        val clientMutationId: String? = null,
        @GraphQLDescription("The version the admin clicked, so a newer release found meanwhile isn't taken by mistake")
        val version: String,
    )

    @RequireAuth
    @GraphQLDescription(
        "Downloads the newest version to the update folder in the data folder and checks its SHA-256. Returns at once; " +
            "duskreaderUpdate shows the progress. Installs nothing.",
    )
    fun downloadDuskreaderUpdate(
        @GraphQLIgnore role: List<UserRole>,
        input: DuskreaderUpdateVersionInput,
    ): DuskreaderUpdatePayload {
        requireAdmin(role)
        DuskreaderUpdates.manager.startDownload(input.version)
        return DuskreaderUpdatePayload(input.clientMutationId, DuskreaderUpdateStatus.of(DuskreaderUpdates.manager, role))
    }

    data class DiscardDuskreaderUpdateInput(
        val clientMutationId: String? = null,
    )

    @RequireAuth
    @GraphQLDescription("Stops a download or deletes a downloaded version")
    fun discardDuskreaderUpdate(
        @GraphQLIgnore role: List<UserRole>,
        input: DiscardDuskreaderUpdateInput,
    ): DuskreaderUpdatePayload {
        requireAdmin(role)
        DuskreaderUpdates.manager.discard()
        return DuskreaderUpdatePayload(input.clientMutationId, DuskreaderUpdateStatus.of(DuskreaderUpdates.manager, role))
    }

    @RequireAuth
    @GraphQLDescription(
        "Installs the downloaded and checked version: hands it to the updater script, which waits for the server to " +
            "stop, replaces the app folder (never the data folder) and starts the app again. The server stops in a moment.",
    )
    fun installDuskreaderUpdate(
        @GraphQLIgnore role: List<UserRole>,
        input: DuskreaderUpdateVersionInput,
    ): DuskreaderUpdatePayload {
        requireAdmin(role)
        DuskreaderUpdates.manager.install(input.version)
        return DuskreaderUpdatePayload(input.clientMutationId, DuskreaderUpdateStatus.of(DuskreaderUpdates.manager, role))
    }
}
