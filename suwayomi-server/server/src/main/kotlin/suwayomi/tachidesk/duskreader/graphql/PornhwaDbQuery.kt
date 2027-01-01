/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.graphql

import com.expediagroup.graphql.generator.annotations.GraphQLDescription
import suwayomi.tachidesk.duskreader.PornhwaDbSearchResult
import suwayomi.tachidesk.duskreader.PornhwaDbService
import suwayomi.tachidesk.graphql.directives.RequireAuth
import suwayomi.tachidesk.server.JavalinSetup.future
import java.util.concurrent.CompletableFuture

class PornhwaDbQuery {
    private val service: PornhwaDbService
        get() = PornhwaDbService.instance

    @RequireAuth
    fun pornhwaDbSettings(): PornhwaDbSettings = PornhwaDbSettings(hasApiKey = service.hasApiKey())

    @RequireAuth
    @GraphQLDescription(
        "The PornhwaDB characters and scenes of a library entry, matching it by title if it isn't matched yet. " +
            "Stored details are used for 7 days unless refresh is true.",
    )
    fun pornhwaDbSeries(
        mangaId: Int,
        refresh: Boolean? = false,
    ): CompletableFuture<PornhwaDbSeriesPayload> =
        future {
            PornhwaDbSeriesPayload.of(service.series(mangaId, refresh == true))
        }

    @RequireAuth
    @GraphQLDescription(
        "Searches PornhwaDB for \"Find series\". Fails with the message NO_API_KEY, KEY_REJECTED, " +
            "RATE_LIMITED or OFFLINE when the search can't be made.",
    )
    fun searchPornhwaDbSeries(query: String): CompletableFuture<List<PornhwaDbSearchResult>> =
        future {
            service.search(query)
        }
}
