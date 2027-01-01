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
import suwayomi.tachidesk.server.user.UserRole

class DuskreaderUpdateQuery {
    @RequireAuth
    @GraphQLDescription(
        "What is known about new versions of Duskreader for PC, from the last check. Asks nobody: use " +
            "checkDuskreaderUpdate to ask GitHub. Only admins see releases.",
    )
    fun duskreaderUpdate(
        @GraphQLIgnore role: List<UserRole>,
    ): DuskreaderUpdateStatus = DuskreaderUpdateStatus.of(DuskreaderUpdates.manager, role)
}
