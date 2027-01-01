/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.graphql

// Feature 9, ratings and reviews.

import com.expediagroup.graphql.generator.annotations.GraphQLDescription
import graphql.schema.DataFetchingEnvironment
import suwayomi.tachidesk.duskreader.PornhwaDbLibraryStatus
import suwayomi.tachidesk.duskreader.PornhwaDbOpinionService
import suwayomi.tachidesk.duskreader.PornhwaDbOpinionState
import suwayomi.tachidesk.duskreader.PornhwaDbRequestStatus
import suwayomi.tachidesk.duskreader.PornhwaDbReviewData
import suwayomi.tachidesk.duskreader.PornhwaDbReviewsPage
import suwayomi.tachidesk.graphql.directives.RequireAuth
import suwayomi.tachidesk.graphql.server.getAttribute
import suwayomi.tachidesk.server.JavalinSetup
import suwayomi.tachidesk.server.JavalinSetup.future
import suwayomi.tachidesk.server.user.UserPermission
import suwayomi.tachidesk.server.user.UserType
import suwayomi.tachidesk.server.user.hasPermission
import java.util.concurrent.CompletableFuture

class PornhwaDbOpinionQuery {
    private val service: PornhwaDbOpinionService
        get() = PornhwaDbOpinionService.instance

    @RequireAuth
    @GraphQLDescription(
        "What the owner of the PornhwaDB API key thinks of the series a library entry is matched with: whether it is " +
            "in their PornhwaDB library, their rating and whether it is a favourite. Read from PornhwaDB every time.",
    )
    fun pornhwaDbSeriesOpinion(
        dataFetchingEnvironment: DataFetchingEnvironment,
        mangaId: Int,
    ): CompletableFuture<PornhwaDbSeriesOpinionPayload> {
        val canChange = canChangeOpinion(dataFetchingEnvironment.getAttribute(JavalinSetup.Attribute.TachideskUser))
        return future {
            PornhwaDbSeriesOpinionPayload.of(service.opinion(mangaId), canChange)
        }
    }

    @RequireAuth
    @GraphQLDescription("One page of the reviews of the series a library entry is matched with, the newest first")
    fun pornhwaDbSeriesReviews(
        mangaId: Int,
        page: Int? = 1,
    ): CompletableFuture<PornhwaDbSeriesReviewsPayload> =
        future {
            PornhwaDbSeriesReviewsPayload.of(service.reviews(mangaId, page ?: 1))
        }

    companion object {
        /**
         * The key is the server's, set by someone who manages the settings, and ratings go to its owner's account, so
         * only users who manage the settings may change them. The mutations check the same permission.
         */
        fun canChangeOpinion(user: UserType): Boolean = user.hasPermission(UserPermission.MANAGE_SETTINGS)
    }
}

data class PornhwaDbSeriesOpinionPayload(
    val status: PornhwaDbRequestStatus,
    @GraphQLDescription("The permission the API key lacks, such as library:read, when status is PERMISSION_MISSING")
    val missingPermission: String?,
    @GraphQLDescription("Whether the series is in the PornhwaDB library, where it has to be to be rated")
    val isInLibrary: Boolean,
    @GraphQLDescription("Its reading status there; null when it isn't there or the status is one this version doesn't know")
    val libraryStatus: PornhwaDbLibraryStatus?,
    @GraphQLDescription("From 0.5 to 5, or null when it isn't rated")
    val rating: Double?,
    @GraphQLDescription("Whether a moderator still has to accept the rating")
    val isRatingPending: Boolean,
    val isFavorite: Boolean,
    @GraphQLDescription("Whether the signed-in user may change the rating, the favourite and the library")
    val canChange: Boolean,
) {
    companion object {
        fun of(
            state: PornhwaDbOpinionState,
            canChange: Boolean,
        ) = PornhwaDbSeriesOpinionPayload(
            status = state.problem.status,
            missingPermission = state.problem.missingPermission,
            isInLibrary = state.libraryItem != null,
            libraryStatus = state.libraryItem?.status,
            rating = state.rating.value,
            isRatingPending = state.rating.isPending,
            isFavorite = state.isFavorite,
            canChange = canChange,
        )
    }
}

data class PornhwaDbSeriesReviewsPayload(
    val status: PornhwaDbRequestStatus,
    val page: Int,
    @GraphQLDescription("The newest first; empty unless status is OK")
    val reviews: List<PornhwaDbReview>,
    @GraphQLDescription("Whether the next page may hold more reviews")
    val hasMore: Boolean,
) {
    companion object {
        fun of(page: PornhwaDbReviewsPage) =
            PornhwaDbSeriesReviewsPayload(
                status = page.problem.status,
                page = page.page,
                reviews = page.reviews.map { PornhwaDbReview.of(it) },
                hasMore = page.hasMore,
            )
    }
}

data class PornhwaDbReview(
    val id: Long,
    val text: String,
    @GraphQLDescription("The name the writer shows on PornhwaDB, or null for an anonymous review")
    val userName: String?,
    @GraphQLDescription("The writer's own rating of the series, from 0.5 to 5")
    val userRating: Double?,
    @GraphQLDescription("When it was written, as PornhwaDB gives it (ISO 8601)")
    val createdAt: String,
) {
    companion object {
        fun of(review: PornhwaDbReviewData) = PornhwaDbReview(review.id, review.text, review.userName, review.userRating, review.createdAt)
    }
}
