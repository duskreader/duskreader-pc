/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.graphql

import com.expediagroup.graphql.generator.annotations.GraphQLDescription
import suwayomi.tachidesk.duskreader.DuskreaderServerSettings
import suwayomi.tachidesk.duskreader.saved.ImageStore

@GraphQLDescription("The folder on the server's computer that holds the images users keep for chapters")
data class DuskreaderImagesFolder(
    @GraphQLDescription("The folder in use, as a path on the server's computer")
    val path: String,
    @GraphQLDescription("The folder in the server's data folder, used when no other one is chosen")
    val defaultPath: String,
    val isDefault: Boolean,
    val exists: Boolean,
    @GraphQLDescription("False when new images can't be added there, for example in a read-only folder")
    val isWritable: Boolean,
    @GraphQLDescription("Whether the signed-in user may choose another folder, which needs the permission to manage the settings")
    val canChange: Boolean,
) {
    companion object {
        fun current(canChange: Boolean): DuskreaderImagesFolder {
            val folder = ImageStore.directory
            val exists = folder.isDirectory
            return DuskreaderImagesFolder(
                path = folder.absolutePath,
                defaultPath = ImageStore.defaultDirectory.absolutePath,
                isDefault = DuskreaderServerSettings.imagesFolder() == null,
                exists = exists,
                // the default folder is created with the first image
                isWritable = if (exists) folder.canWrite() else folder.absoluteFile.parentFile?.canWrite() != false,
                canChange = canChange,
            )
        }
    }
}
