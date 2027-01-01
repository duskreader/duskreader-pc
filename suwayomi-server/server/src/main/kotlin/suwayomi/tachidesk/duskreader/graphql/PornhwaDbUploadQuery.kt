/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.graphql

// Feature 12, uploading the library and reading progress to PornhwaDB. Reading is allowed to every signed-in user, so
// the page can say why someone without the settings permission can't upload.

import com.expediagroup.graphql.generator.annotations.GraphQLDescription
import com.expediagroup.graphql.generator.annotations.GraphQLIgnore
import suwayomi.tachidesk.duskreader.PornhwaDbApiKeyStore
import suwayomi.tachidesk.duskreader.upload.PornhwaDbUploadRepository
import suwayomi.tachidesk.duskreader.upload.PornhwaDbUploads
import suwayomi.tachidesk.graphql.directives.RequireAuth
import suwayomi.tachidesk.server.user.UserPermission

class PornhwaDbUploadQuery {
    @RequireAuth
    @GraphQLDescription("The user's upload settings and the categories to choose from, with their entries that have read chapters")
    fun pornhwaDbUploadSettings(
        @GraphQLIgnore userId: Int,
        @GraphQLIgnore permissions: List<UserPermission>,
    ): PornhwaDbUploadSettingsPayload {
        val settings = PornhwaDbUploadRepository.settings(userId)
        val entries = PornhwaDbUploadRepository.startedEntries(userId)
        return PornhwaDbUploadSettingsPayload.of(
            canUpload = UserPermission.MANAGE_SETTINGS in permissions,
            hasApiKey = PornhwaDbApiKeyStore.hasKey(),
            settings = settings,
            entries = entries,
            categories = PornhwaDbUploadRepository.categories(userId, entries, settings.excludedCategoryIds),
        )
    }

    @RequireAuth
    @GraphQLDescription("Where the user's upload is. The page asks for it about once a second while it finds matches or uploads.")
    fun pornhwaDbUpload(
        @GraphQLIgnore userId: Int,
    ): PornhwaDbUploadStatePayload = PornhwaDbUploadStatePayload.of(PornhwaDbUploads.of(userId).state.value)
}
