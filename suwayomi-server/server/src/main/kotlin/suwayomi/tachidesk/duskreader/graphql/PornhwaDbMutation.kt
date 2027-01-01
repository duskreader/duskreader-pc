/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.graphql

import com.expediagroup.graphql.generator.annotations.GraphQLDescription
import suwayomi.tachidesk.duskreader.PornhwaDbService
import suwayomi.tachidesk.duskreader.SetPornhwaDbApiKeyResult
import suwayomi.tachidesk.graphql.directives.RequireAuth
import suwayomi.tachidesk.graphql.directives.RequirePermissions
import suwayomi.tachidesk.server.JavalinSetup.future
import suwayomi.tachidesk.server.user.UserPermission
import java.util.concurrent.CompletableFuture

class PornhwaDbMutation {
    private val service: PornhwaDbService
        get() = PornhwaDbService.instance

    data class SetPornhwaDbApiKeyInput(
        val clientMutationId: String? = null,
        @GraphQLDescription("The key, or an empty string to remove it")
        val apiKey: String,
    )

    data class SetPornhwaDbApiKeyPayload(
        val clientMutationId: String?,
        val result: SetPornhwaDbApiKeyResult,
        val hasApiKey: Boolean,
    )

    @RequireAuth
    @RequirePermissions(UserPermission.MANAGE_SETTINGS)
    @GraphQLDescription(
        "Checks and saves the PornhwaDB API key on the server. A rejected key isn't saved; a key that couldn't be " +
            "checked because PornhwaDB is unreachable is. An empty key removes it.",
    )
    fun setPornhwaDbApiKey(input: SetPornhwaDbApiKeyInput): CompletableFuture<SetPornhwaDbApiKeyPayload> =
        future {
            val result = service.setApiKey(input.apiKey)
            SetPornhwaDbApiKeyPayload(input.clientMutationId, result, service.hasApiKey())
        }

    data class LinkPornhwaDbSeriesInput(
        val clientMutationId: String? = null,
        val mangaId: Int,
        val seriesId: Long,
    )

    @RequireAuth
    @GraphQLDescription("Matches a library entry with the PornhwaDB series the user picked and fetches its details")
    fun linkPornhwaDbSeries(input: LinkPornhwaDbSeriesInput): CompletableFuture<PornhwaDbSeriesPayload> =
        future {
            PornhwaDbSeriesPayload.of(service.link(input.mangaId, input.seriesId))
        }

    data class RemovePornhwaDbMatchInput(
        val clientMutationId: String? = null,
        val mangaId: Int,
    )

    @RequireAuth
    @GraphQLDescription(
        "Removes the match of a library entry, so it isn't matched by title again until the user picks a series",
    )
    fun removePornhwaDbMatch(input: RemovePornhwaDbMatchInput): PornhwaDbSeriesPayload =
        PornhwaDbSeriesPayload.of(service.removeMatch(input.mangaId))
}
