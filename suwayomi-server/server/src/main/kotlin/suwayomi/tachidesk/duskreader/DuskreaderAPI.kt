/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

import io.javalin.apibuilder.ApiBuilder.get
import io.javalin.apibuilder.ApiBuilder.path
import io.javalin.http.Context
import io.javalin.http.NotFoundResponse
import suwayomi.tachidesk.duskreader.saved.ImageStore
import suwayomi.tachidesk.duskreader.saved.ImageType
import suwayomi.tachidesk.duskreader.saved.MemoryRepository
import suwayomi.tachidesk.duskreader.sync.DuskreaderSyncApi
import suwayomi.tachidesk.server.JavalinSetup.Attribute
import suwayomi.tachidesk.server.JavalinSetup.getAttribute
import suwayomi.tachidesk.server.user.requireUser

/** Our REST endpoints, for what GraphQL can't carry: the files of the images users keep, and phone sync. */
object DuskreaderAPI {
    fun defineEndpoints() {
        path("duskreader") {
            get("images/{imageId}", ::image)
            // feature 15: the phone sync API over plain HTTP, refused unless "Allow unencrypted sync" is on
            path("sync") { DuskreaderSyncApi.routes(secure = false) }
        }
    }

    /** An image of the signed-in user only; anyone else's answers "not found", like a missing one. */
    private fun image(ctx: Context) {
        val userId = ctx.getAttribute(Attribute.TachideskUser).requireUser()
        val imageId = ctx.pathParam("imageId").toIntOrNull() ?: throw NotFoundResponse()
        val image = MemoryRepository.image(userId, imageId) ?: throw NotFoundResponse()
        val file = ImageStore.file(image.fileName) ?: throw NotFoundResponse()
        val type = ImageType.ofFileName(file.name) ?: throw NotFoundResponse()
        ctx.header("content-type", type.mimeType)
        ctx.header("cache-control", "private, max-age=86400")
        ctx.header("x-content-type-options", "nosniff")
        ctx.result(file.inputStream())
    }
}
