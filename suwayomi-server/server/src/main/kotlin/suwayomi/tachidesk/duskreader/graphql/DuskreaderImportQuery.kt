/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.graphql

import com.expediagroup.graphql.generator.annotations.GraphQLDescription
import com.expediagroup.graphql.generator.annotations.GraphQLIgnore
import suwayomi.tachidesk.graphql.directives.RequireAuth
import suwayomi.tachidesk.server.user.UserPermission

/** What the import of an Android Duskreader backup needs to know before it starts. */
class DuskreaderImportQuery {
    @RequireAuth
    @GraphQLDescription("The folder on the server's computer where the images users keep for chapters are")
    fun duskreaderImagesFolder(
        @GraphQLIgnore permissions: List<UserPermission>,
    ): DuskreaderImagesFolder = DuskreaderImagesFolder.current(canChange = UserPermission.MANAGE_SETTINGS in permissions)
}
