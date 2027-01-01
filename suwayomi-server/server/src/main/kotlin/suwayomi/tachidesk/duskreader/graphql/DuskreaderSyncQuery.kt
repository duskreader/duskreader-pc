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
import suwayomi.tachidesk.duskreader.sync.SyncDevices
import suwayomi.tachidesk.graphql.directives.RequireAuth
import suwayomi.tachidesk.server.user.UserPermission

/** Phone sync for Settings → Phone sync. Everything is the signed-in user's own. */
class DuskreaderSyncQuery {
    @RequireAuth
    @GraphQLDescription("Whether phone sync is on, the PC's addresses, who may pair, and the last events")
    fun duskreaderSyncStatus(
        @GraphQLIgnore userId: Int,
        @GraphQLIgnore permissions: List<UserPermission>,
        dataFetchingEnvironment: DataFetchingEnvironment,
    ): DuskreaderSyncStatus =
        DuskreaderSyncStatus.of(
            userId,
            UserPermission.MANAGE_SETTINGS in permissions,
            DuskreaderSyncRequest.address(dataFetchingEnvironment),
        )

    @RequireAuth
    @GraphQLDescription("The phones paired with the signed-in user, the one paired last first")
    fun duskreaderSyncDevices(
        @GraphQLIgnore userId: Int,
    ): List<DuskreaderSyncDevice> = SyncDevices.devices(userId).map { DuskreaderSyncDevice.of(it) }
}
