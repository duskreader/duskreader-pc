/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.graphql

// Feature 9, ratings and reviews. The changes go to the account of the server's API key, so they need the permission
// to manage the settings, like setting the key (see PornhwaDbOpinionQuery.canChangeOpinion).

import com.expediagroup.graphql.generator.annotations.GraphQLDescription
import suwayomi.tachidesk.duskreader.PornhwaDbLibraryStatus
import suwayomi.tachidesk.duskreader.PornhwaDbOpinionService
import suwayomi.tachidesk.duskreader.PornhwaDbRequestStatus
import suwayomi.tachidesk.graphql.directives.RequireAuth
import suwayomi.tachidesk.graphql.directives.RequirePermissions
import suwayomi.tachidesk.server.JavalinSetup.future
import suwayomi.tachidesk.server.user.UserPermission
import java.util.concurrent.CompletableFuture

class PornhwaDbOpinionMutation {
    private val service: PornhwaDbOpinionService
        get() = PornhwaDbOpinionService.instance

    data class RatePornhwaDbSeriesInput(
        val clientMutationId: String? = null,
        val mangaId: Int,
        @GraphQLDescription("From 0.5 to 5 in steps of 0.5, or null to remove the rating")
        val rating: Double? = null,
    )

    data class RatePornhwaDbSeriesPayload(
        val clientMutationId: String?,
        val status: PornhwaDbRequestStatus,
        val missingPermission: String?,
        @GraphQLDescription("The rating PornhwaDB holds now, when status is OK")
        val rating: Double?,
        val isRatingPending: Boolean,
    )

    @RequireAuth
    @RequirePermissions(UserPermission.MANAGE_SETTINGS)
    @GraphQLDescription("Rates the series a library entry is matched with on PornhwaDB, or removes the rating")
    fun ratePornhwaDbSeries(input: RatePornhwaDbSeriesInput): CompletableFuture<RatePornhwaDbSeriesPayload> =
        future {
            val change = service.rate(input.mangaId, input.rating)
            RatePornhwaDbSeriesPayload(
                clientMutationId = input.clientMutationId,
                status = change.problem.status,
                missingPermission = change.problem.missingPermission,
                rating = change.value?.value,
                isRatingPending = change.value?.isPending ?: false,
            )
        }

    data class SetPornhwaDbSeriesFavoriteInput(
        val clientMutationId: String? = null,
        val mangaId: Int,
        val isFavorite: Boolean,
    )

    data class SetPornhwaDbSeriesFavoritePayload(
        val clientMutationId: String?,
        val status: PornhwaDbRequestStatus,
        val missingPermission: String?,
        @GraphQLDescription("Whether it is a favourite now, when status is OK")
        val isFavorite: Boolean?,
    )

    @RequireAuth
    @RequirePermissions(UserPermission.MANAGE_SETTINGS)
    @GraphQLDescription("Makes the series a library entry is matched with a favourite on PornhwaDB, or not")
    fun setPornhwaDbSeriesFavorite(input: SetPornhwaDbSeriesFavoriteInput): CompletableFuture<SetPornhwaDbSeriesFavoritePayload> =
        future {
            val change = service.setFavorite(input.mangaId, input.isFavorite)
            SetPornhwaDbSeriesFavoritePayload(
                clientMutationId = input.clientMutationId,
                status = change.problem.status,
                missingPermission = change.problem.missingPermission,
                isFavorite = change.value,
            )
        }

    data class AddPornhwaDbSeriesToLibraryInput(
        val clientMutationId: String? = null,
        val mangaId: Int,
        @GraphQLDescription("READING, COMPLETED or PLAN_TO_READ are offered in the app")
        val status: PornhwaDbLibraryStatus,
    )

    data class AddPornhwaDbSeriesToLibraryPayload(
        val clientMutationId: String?,
        val status: PornhwaDbRequestStatus,
        val missingPermission: String?,
        @GraphQLDescription("The reading status it has now, when status is OK; an older one if it was already there")
        val libraryStatus: PornhwaDbLibraryStatus?,
    )

    @RequireAuth
    @RequirePermissions(UserPermission.MANAGE_SETTINGS)
    @GraphQLDescription(
        "Adds the series a library entry is matched with to the PornhwaDB library, privately, so that it can be " +
            "rated. Does nothing when it is there already.",
    )
    fun addPornhwaDbSeriesToLibrary(input: AddPornhwaDbSeriesToLibraryInput): CompletableFuture<AddPornhwaDbSeriesToLibraryPayload> =
        future {
            val change = service.addToLibrary(input.mangaId, input.status)
            AddPornhwaDbSeriesToLibraryPayload(
                clientMutationId = input.clientMutationId,
                status = change.problem.status,
                missingPermission = change.problem.missingPermission,
                libraryStatus = change.value?.status,
            )
        }
}
