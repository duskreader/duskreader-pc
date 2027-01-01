/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.graphql

import com.expediagroup.graphql.generator.annotations.GraphQLDescription
import com.expediagroup.graphql.generator.annotations.GraphQLIgnore
import io.javalin.http.UploadedFile
import suwayomi.tachidesk.duskreader.DuskreaderServerSettings
import suwayomi.tachidesk.duskreader.SetImagesFolderResult
import suwayomi.tachidesk.duskreader.backup.DuskreaderBackupImport
import suwayomi.tachidesk.duskreader.backup.DuskreaderImportResult
import suwayomi.tachidesk.graphql.directives.RequireAuth
import suwayomi.tachidesk.graphql.directives.RequirePermissions
import suwayomi.tachidesk.server.JavalinSetup.future
import suwayomi.tachidesk.server.user.UserPermission
import java.util.concurrent.CompletableFuture

/** The import of an Android Duskreader backup, and the images folder it uses. */
class DuskreaderImportMutation {
    data class ImportDuskreaderBackupInput(
        val clientMutationId: String? = null,
        @GraphQLDescription("A backup made by Duskreader for Android (.tachibk), gzipped or not")
        val backup: UploadedFile,
        @GraphQLDescription(
            "Runs Suwayomi's own restore of the same file first (library, categories, chapters, tracking and history), " +
                "so series that aren't on the server yet are added and get their bookmarks too",
        )
        val restoreLibraryFirst: Boolean = true,
    )

    data class ImportDuskreaderBackupPayload(
        val clientMutationId: String?,
        val result: DuskreaderImportResult,
    )

    @RequireAuth
    @GraphQLDescription(
        "Imports the bookmark types, bookmarks, notes, collections, image details and PornhwaDB matches of an Android " +
            "Duskreader backup for the signed-in user. Only adds: importing the same file again adds nothing, and " +
            "nothing is deleted or overwritten.",
    )
    fun importDuskreaderBackup(
        @GraphQLIgnore userId: Int,
        input: ImportDuskreaderBackupInput,
    ): CompletableFuture<ImportDuskreaderBackupPayload> =
        future {
            val bytes = input.backup.content().use { it.readBytes() }
            val result = DuskreaderBackupImport.importBackup(userId, bytes, input.restoreLibraryFirst)
            ImportDuskreaderBackupPayload(input.clientMutationId, result)
        }

    data class SetDuskreaderImagesFolderInput(
        val clientMutationId: String? = null,
        @GraphQLDescription("An existing folder on the server's computer, or an empty string for the default one")
        val path: String,
    )

    data class SetDuskreaderImagesFolderPayload(
        val clientMutationId: String?,
        val result: SetImagesFolderResult,
        val folder: DuskreaderImagesFolder,
    )

    @RequireAuth
    @RequirePermissions(UserPermission.MANAGE_SETTINGS)
    @GraphQLDescription(
        "Chooses the folder on the server's computer for the images users keep for chapters. Images in it are used as " +
            "they are and new ones are added there; images in the default folder still show.",
    )
    fun setDuskreaderImagesFolder(input: SetDuskreaderImagesFolderInput): SetDuskreaderImagesFolderPayload {
        val result = DuskreaderServerSettings.setImagesFolder(input.path)
        return SetDuskreaderImagesFolderPayload(input.clientMutationId, result, DuskreaderImagesFolder.current(canChange = true))
    }
}
