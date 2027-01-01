/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.graphql

// Feature 8, similar series.

import com.expediagroup.graphql.generator.annotations.GraphQLDescription
import com.expediagroup.graphql.generator.annotations.GraphQLIgnore
import suwayomi.tachidesk.duskreader.PornhwaDbRequestStatus
import suwayomi.tachidesk.duskreader.PornhwaDbSimilarItem
import suwayomi.tachidesk.duskreader.PornhwaDbSimilarService
import suwayomi.tachidesk.duskreader.PornhwaDbSimilarState
import suwayomi.tachidesk.graphql.directives.RequireAuth
import suwayomi.tachidesk.server.JavalinSetup.future
import java.util.concurrent.CompletableFuture

class PornhwaDbSimilarQuery {
    @RequireAuth
    @GraphQLDescription(
        "Series similar to the one a library entry is matched with, the one with the most in common first, each " +
            "with its entry in the user's library if it has one",
    )
    fun pornhwaDbSimilarSeries(
        @GraphQLIgnore userId: Int,
        mangaId: Int,
    ): CompletableFuture<PornhwaDbSimilarSeriesPayload> =
        future {
            PornhwaDbSimilarSeriesPayload.of(PornhwaDbSimilarService.instance.similar(userId, mangaId))
        }
}

data class PornhwaDbSimilarSeriesPayload(
    val status: PornhwaDbRequestStatus,
    @GraphQLDescription("Empty unless status is OK")
    val series: List<PornhwaDbSimilarSeries>,
) {
    companion object {
        fun of(state: PornhwaDbSimilarState) =
            PornhwaDbSimilarSeriesPayload(state.status, state.series.map { PornhwaDbSimilarSeries.of(it) })
    }
}

data class PornhwaDbSimilarSeries(
    val id: Long,
    val title: String,
    val coverUrl: String?,
    @GraphQLDescription("Authors, then artists, each once")
    val creators: List<String>,
    @GraphQLDescription("How many tags the series shares with the other one")
    val sharedTags: Int,
    val hasSharedAuthor: Boolean,
    val hasSharedArtist: Boolean,
    @GraphQLDescription(
        "The entry of the series in the user's library, found by its PornhwaDB match or, for entries not matched " +
            "yet, by its title; null when it isn't in the library",
    )
    val libraryMangaId: Int?,
) {
    companion object {
        fun of(item: PornhwaDbSimilarItem) =
            PornhwaDbSimilarSeries(
                id = item.series.id,
                title = item.series.title,
                coverUrl = item.series.coverUrl,
                creators = item.series.creators,
                sharedTags = item.series.sharedTags,
                hasSharedAuthor = item.series.hasSharedAuthor,
                hasSharedArtist = item.series.hasSharedArtist,
                libraryMangaId = item.libraryMangaId,
            )
    }
}
