/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

// Feature 9, ratings and reviews. Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.data.pornhwadb.PornhwaDbServiceImpl, PornhwaDbDto, mihon.domain.pornhwadb.interactor.GetSeriesOpinion,
// SetSeriesOpinion and GetSeriesReviews, mihon.domain.pornhwadb.model.SeriesOpinion and ReadingProgress).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import io.github.oshai.kotlinlogging.KotlinLogging
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import okhttp3.HttpUrl

@Serializable
internal data class RatingDto(
    val rating: Double? = null,
    /** A new rating a moderator still has to accept; shown instead of [rating] while it waits. */
    val pendingRating: Double? = null,
)

@Serializable
internal data class RatingUpdateDto(
    val rating: Double,
)

@Serializable
internal data class RatingUpdateResultDto(
    val rating: Double,
    /** "pending" while a moderator still has to accept it. */
    val moderationStatus: String? = null,
)

@Serializable
internal data class FavoriteDto(
    val favorited: Boolean = false,
)

@Serializable
internal data class LibraryItemDto(
    val pornhwa: IdDto,
    val status: String,
)

@Serializable
internal data class LibraryItemUpdateDto(
    val status: String,
    val currentChapter: Int?,
    val isPrivate: Boolean,
)

@Serializable
internal data class ReviewDto(
    val id: Long,
    val reviewText: String,
    val userDisplayName: String? = null,
    val userRating: Double? = null,
    val createdAt: String,
)

/** A reading status on PornhwaDB. Only the first three can be picked here, like in the Android app. */
enum class PornhwaDbLibraryStatus(
    val apiValue: String,
) {
    READING("reading"),
    COMPLETED("completed"),
    PLAN_TO_READ("plan_to_read"),
    DROPPED("dropped"),
    ON_HOLD("on_hold"),
    RE_READING("re_reading"),
    ;

    companion object {
        fun fromApi(value: String): PornhwaDbLibraryStatus? = entries.find { it.apiValue == value }
    }
}

/** A series in the user's PornhwaDB library. [status] is null when PornhwaDB gave one this version doesn't know. */
data class PornhwaDbLibraryItem(
    val status: PornhwaDbLibraryStatus?,
)

/**
 * @param value from 0.5 to 5, or null when the user didn't rate the series.
 * @param isPending whether a moderator still has to accept it.
 */
data class PornhwaDbRating(
    val value: Double?,
    val isPending: Boolean,
)

/** What a member of PornhwaDB wrote about a series. [createdAt] is the date and time as PornhwaDB gives it. */
data class PornhwaDbReviewData(
    val id: Long,
    val text: String,
    val userName: String?,
    val userRating: Double?,
    val createdAt: String,
)

/** What ratings and reviews need from PornhwaDB, so that it can be replaced in tests. */
interface PornhwaDbOpinionApi {
    /** The series in the user's library, or null when it isn't. Needs library:read. */
    suspend fun getLibraryItem(
        apiKey: String,
        seriesId: Long,
    ): PornhwaDbLibraryItem?

    /** Needs library:write. */
    suspend fun addToLibrary(
        apiKey: String,
        seriesId: Long,
        status: PornhwaDbLibraryStatus,
        isPrivate: Boolean,
    )

    suspend fun getRating(
        apiKey: String,
        seriesId: Long,
    ): PornhwaDbRating

    /** @param value from 0.5 to 5, in steps of 0.5. */
    suspend fun setRating(
        apiKey: String,
        seriesId: Long,
        value: Double,
    ): PornhwaDbRating

    suspend fun deleteRating(
        apiKey: String,
        seriesId: Long,
    )

    suspend fun isFavorite(
        apiKey: String,
        seriesId: Long,
    ): Boolean

    suspend fun setFavorite(
        apiKey: String,
        seriesId: Long,
        isFavorite: Boolean,
    )

    /** The newest first; an empty list after the last page. Needs only catalogue:read. */
    suspend fun getReviews(
        apiKey: String,
        seriesId: Long,
        page: Int,
    ): List<PornhwaDbReviewData>
}

/**
 * Reads and changes the user's opinion through [client], so the request limits and error handling are the first
 * version's, with the extra limit for changes.
 */
class PornhwaDbOpinionClient(
    private val client: PornhwaDbFeatureRequests = PornhwaDbFeatureRequests.shared,
) : PornhwaDbOpinionApi {
    /** /api/v1/me/tracking/{seriesId}, or a [path] under it such as rating. */
    private fun itemUrl(
        seriesId: Long,
        path: String? = null,
    ): HttpUrl {
        val url = client.libraryUrl().addPathSegment(seriesId.toString())
        if (path != null) url.addPathSegment(path)
        return url.build()
    }

    override suspend fun getLibraryItem(
        apiKey: String,
        seriesId: Long,
    ): PornhwaDbLibraryItem? {
        val url = client.libraryUrl().addQueryParameter("ids", seriesId.toString()).build()
        return client
            .get(url, apiKey, ListSerializer(LibraryItemDto.serializer()), PornhwaDbAccess.LIBRARY_READ)
            .firstOrNull { it.pornhwa.id == seriesId }
            ?.let { PornhwaDbLibraryItem(PornhwaDbLibraryStatus.fromApi(it.status)) }
    }

    override suspend fun addToLibrary(
        apiKey: String,
        seriesId: Long,
        status: PornhwaDbLibraryStatus,
        isPrivate: Boolean,
    ) {
        val update = LibraryItemUpdateDto(status = status.apiValue, currentChapter = null, isPrivate = isPrivate)
        val body = client.json.encodeToString(LibraryItemUpdateDto.serializer(), update)
        client.send("PUT", itemUrl(seriesId), apiKey, body)
    }

    override suspend fun getRating(
        apiKey: String,
        seriesId: Long,
    ): PornhwaDbRating {
        val rating = client.get(itemUrl(seriesId, "rating"), apiKey, RatingDto.serializer(), PornhwaDbAccess.LIBRARY_READ)
        return PornhwaDbRating(value = rating.pendingRating ?: rating.rating, isPending = rating.pendingRating != null)
    }

    override suspend fun setRating(
        apiKey: String,
        seriesId: Long,
        value: Double,
    ): PornhwaDbRating {
        val body = client.json.encodeToString(RatingUpdateDto.serializer(), RatingUpdateDto(value))
        val result = client.send("PATCH", itemUrl(seriesId, "rating"), apiKey, body, RatingUpdateResultDto.serializer())
        return PornhwaDbRating(value = result.rating, isPending = result.moderationStatus == "pending")
    }

    override suspend fun deleteRating(
        apiKey: String,
        seriesId: Long,
    ) {
        client.send("DELETE", itemUrl(seriesId, "rating"), apiKey, null)
    }

    override suspend fun isFavorite(
        apiKey: String,
        seriesId: Long,
    ): Boolean =
        client
            .get(itemUrl(seriesId, "favorite"), apiKey, FavoriteDto.serializer(), PornhwaDbAccess.LIBRARY_READ)
            .favorited

    override suspend fun setFavorite(
        apiKey: String,
        seriesId: Long,
        isFavorite: Boolean,
    ) {
        // The API wants an empty object to add a favourite, and no body at all to remove it
        if (isFavorite) {
            client.send("PUT", itemUrl(seriesId, "favorite"), apiKey, "{}")
        } else {
            client.send("DELETE", itemUrl(seriesId, "favorite"), apiKey, null)
        }
    }

    override suspend fun getReviews(
        apiKey: String,
        seriesId: Long,
        page: Int,
    ): List<PornhwaDbReviewData> {
        val url =
            client
                .seriesUrl(seriesId)
                .addPathSegment("reviews")
                .addQueryParameter("page", page.toString())
                .addQueryParameter("limit", REVIEW_PAGE_SIZE.toString())
                .addQueryParameter("sort", "date")
                .addQueryParameter("order", "desc")
                .build()
        return client.get(url, apiKey, ListSerializer(ReviewDto.serializer())).map {
            PornhwaDbReviewData(
                id = it.id,
                text = it.reviewText,
                userName = it.userDisplayName?.ifBlank { null },
                userRating = it.userRating,
                createdAt = it.createdAt,
            )
        }
    }

    companion object {
        const val REVIEW_PAGE_SIZE = 20
    }
}

/**
 * What the user thinks of a series on their PornhwaDB account.
 *
 * @param libraryItem null when the series isn't in the user's PornhwaDB library, where it has to be to rate it.
 */
data class PornhwaDbOpinionState(
    val problem: PornhwaDbRequestProblem,
    val libraryItem: PornhwaDbLibraryItem? = null,
    val rating: PornhwaDbRating = PornhwaDbRating(null, false),
    val isFavorite: Boolean = false,
)

/** The result of a change: [problem] says whether it was made, [value] is what PornhwaDB holds afterwards. */
data class PornhwaDbOpinionChange<T>(
    val problem: PornhwaDbRequestProblem,
    val value: T? = null,
)

data class PornhwaDbReviewsPage(
    val problem: PornhwaDbRequestProblem,
    val page: Int,
    val reviews: List<PornhwaDbReviewData> = emptyList(),
    /** Whether the next page may hold more. */
    val hasMore: Boolean = false,
)

class PornhwaDbOpinionService(
    private val api: PornhwaDbOpinionApi,
    private val keyStore: PornhwaDbKeyStore,
) {
    private val logger = KotlinLogging.logger {}

    private sealed interface Target {
        data class Series(
            val apiKey: String,
            val seriesId: Long,
        ) : Target

        data class Problem(
            val status: PornhwaDbRequestStatus,
        ) : Target
    }

    /** The key and the series of the entry, or why there are none. The series page matches the entry first. */
    private fun target(mangaId: Int): Target {
        PornhwaDbMatchRepository.mangaTitle(mangaId) ?: throw IllegalArgumentException("No manga with id $mangaId")
        val apiKey = keyStore.get() ?: return Target.Problem(PornhwaDbRequestStatus.NO_API_KEY)
        val seriesId = PornhwaDbMatchRepository.get(mangaId)?.seriesId ?: return Target.Problem(PornhwaDbRequestStatus.NO_MATCH)
        return Target.Series(apiKey, seriesId)
    }

    /** Turns a failed PornhwaDB request into [result]; anything else is thrown again. */
    private inline fun <T> failed(
        what: String,
        e: Exception,
        result: (PornhwaDbRequestProblem) -> T,
    ): T {
        val problem = pornhwaDbProblemOf(e) ?: throw e
        logger.info { "PornhwaDB: $what failed: ${e.message}" }
        return result(problem)
    }

    /** The user can also change it on the website, so it's read every time it's asked for. */
    suspend fun opinion(mangaId: Int): PornhwaDbOpinionState {
        val target =
            when (val found = target(mangaId)) {
                is Target.Problem -> return PornhwaDbOpinionState(PornhwaDbRequestProblem(found.status))
                is Target.Series -> found
            }
        return try {
            coroutineScope {
                val libraryItem = async { api.getLibraryItem(target.apiKey, target.seriesId) }
                val rating = async { api.getRating(target.apiKey, target.seriesId) }
                val isFavorite = async { api.isFavorite(target.apiKey, target.seriesId) }
                PornhwaDbOpinionState(
                    problem = PornhwaDbRequestProblem(PornhwaDbRequestStatus.OK),
                    libraryItem = libraryItem.await(),
                    rating = rating.await(),
                    isFavorite = isFavorite.await(),
                )
            }
        } catch (e: Exception) {
            failed("reading the opinion", e) { PornhwaDbOpinionState(it) }
        }
    }

    /** @param value from 0.5 to 5 in steps of 0.5, or null to remove the rating. */
    suspend fun rate(
        mangaId: Int,
        value: Double?,
    ): PornhwaDbOpinionChange<PornhwaDbRating> {
        require(value == null || isValidRating(value)) { "A rating is from 0.5 to 5, in steps of 0.5" }
        val target =
            when (val found = target(mangaId)) {
                is Target.Problem -> return PornhwaDbOpinionChange(PornhwaDbRequestProblem(found.status))
                is Target.Series -> found
            }
        return try {
            val rating =
                if (value != null) {
                    api.setRating(target.apiKey, target.seriesId, value)
                } else {
                    api.deleteRating(target.apiKey, target.seriesId)
                    PornhwaDbRating(value = null, isPending = false)
                }
            PornhwaDbOpinionChange(PornhwaDbRequestProblem(PornhwaDbRequestStatus.OK), rating)
        } catch (e: Exception) {
            failed("rating", e) { PornhwaDbOpinionChange(it) }
        }
    }

    suspend fun setFavorite(
        mangaId: Int,
        isFavorite: Boolean,
    ): PornhwaDbOpinionChange<Boolean> {
        val target =
            when (val found = target(mangaId)) {
                is Target.Problem -> return PornhwaDbOpinionChange(PornhwaDbRequestProblem(found.status))
                is Target.Series -> found
            }
        return try {
            api.setFavorite(target.apiKey, target.seriesId, isFavorite)
            PornhwaDbOpinionChange(PornhwaDbRequestProblem(PornhwaDbRequestStatus.OK), isFavorite)
        } catch (e: Exception) {
            failed("changing the favourite", e) { PornhwaDbOpinionChange(it) }
        }
    }

    /** Adds the series to the user's PornhwaDB library, unless it got there in the meantime, so it can be rated. */
    suspend fun addToLibrary(
        mangaId: Int,
        status: PornhwaDbLibraryStatus,
    ): PornhwaDbOpinionChange<PornhwaDbLibraryItem> {
        val target =
            when (val found = target(mangaId)) {
                is Target.Problem -> return PornhwaDbOpinionChange(PornhwaDbRequestProblem(found.status))
                is Target.Series -> found
            }
        return try {
            val existing = api.getLibraryItem(target.apiKey, target.seriesId)
            if (existing == null) api.addToLibrary(target.apiKey, target.seriesId, status, isPrivate = ADD_PRIVATELY)
            PornhwaDbOpinionChange(PornhwaDbRequestProblem(PornhwaDbRequestStatus.OK), existing ?: PornhwaDbLibraryItem(status))
        } catch (e: Exception) {
            failed("adding to the library", e) { PornhwaDbOpinionChange(it) }
        }
    }

    /** One page of reviews, the newest first. Needs only catalogue:read, so it works without the library permissions. */
    suspend fun reviews(
        mangaId: Int,
        page: Int,
    ): PornhwaDbReviewsPage {
        require(page in 1..MAX_REVIEW_PAGE) { "The page is from 1 to $MAX_REVIEW_PAGE" }
        val target =
            when (val found = target(mangaId)) {
                is Target.Problem -> return PornhwaDbReviewsPage(PornhwaDbRequestProblem(found.status), page)
                is Target.Series -> found
            }
        return try {
            val reviews = api.getReviews(target.apiKey, target.seriesId, page)
            PornhwaDbReviewsPage(
                problem = PornhwaDbRequestProblem(PornhwaDbRequestStatus.OK),
                page = page,
                reviews = reviews,
                hasMore = reviews.size >= PornhwaDbOpinionClient.REVIEW_PAGE_SIZE && page < MAX_REVIEW_PAGE,
            )
        } catch (e: Exception) {
            failed("reading reviews", e) { PornhwaDbReviewsPage(it, page) }
        }
    }

    companion object {
        /**
         * Series added from here are hidden from the user's public profile. The Android app has a setting for it
         * ("Keep new entries private"); this version has none yet, so it keeps them private.
         */
        const val ADD_PRIVATELY = true

        /** The API gives at most 1,000 pages. */
        const val MAX_REVIEW_PAGE = 1000

        fun isValidRating(value: Double): Boolean = value in 0.5..5.0 && (value * 2) % 1.0 == 0.0

        val instance: PornhwaDbOpinionService by lazy {
            PornhwaDbOpinionService(PornhwaDbOpinionClient(), PornhwaDbApiKeyStore)
        }
    }
}
