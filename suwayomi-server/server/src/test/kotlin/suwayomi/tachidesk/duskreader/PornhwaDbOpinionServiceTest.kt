/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

// Feature 9: the user's opinion and reviews, with a made-up PornhwaDB.

import kotlinx.coroutines.runBlocking
import org.jetbrains.exposed.v1.jdbc.deleteAll
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import org.junit.jupiter.api.AfterEach
import suwayomi.tachidesk.manga.model.table.MangaTable
import suwayomi.tachidesk.test.ApplicationTest
import suwayomi.tachidesk.test.clearTables
import suwayomi.tachidesk.test.createLibraryManga
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.seconds

class PornhwaDbOpinionServiceTest : ApplicationTest() {
    private class MemoryKeyStore : PornhwaDbKeyStore {
        var key: String? = "good-key"

        override fun get() = key

        override fun set(apiKey: String) {
            key = apiKey
        }

        override fun remove() {
            key = null
        }
    }

    /** A made-up PornhwaDB account that records its calls and can be made to fail. */
    private class FakeOpinionApi : PornhwaDbOpinionApi {
        val calls = mutableListOf<String>()
        var failure: Exception? = null
        val library = mutableMapOf<Long, PornhwaDbLibraryStatus>(102L to PornhwaDbLibraryStatus.COMPLETED)
        val privateAdds = mutableListOf<Boolean>()
        var rating = PornhwaDbRating(4.5, isPending = true)
        var favorite = true
        var reviewCount = 25

        private fun call(name: String) {
            calls += name
            failure?.let { throw it }
        }

        override suspend fun getLibraryItem(
            apiKey: String,
            seriesId: Long,
        ): PornhwaDbLibraryItem? {
            call("library:$seriesId")
            return library[seriesId]?.let { PornhwaDbLibraryItem(it) }
        }

        override suspend fun addToLibrary(
            apiKey: String,
            seriesId: Long,
            status: PornhwaDbLibraryStatus,
            isPrivate: Boolean,
        ) {
            call("add:$seriesId:$status")
            library[seriesId] = status
            privateAdds += isPrivate
        }

        override suspend fun getRating(
            apiKey: String,
            seriesId: Long,
        ): PornhwaDbRating {
            call("rating:$seriesId")
            return rating
        }

        override suspend fun setRating(
            apiKey: String,
            seriesId: Long,
            value: Double,
        ): PornhwaDbRating {
            call("rate:$seriesId:$value")
            rating = PornhwaDbRating(value, isPending = false)
            return rating
        }

        override suspend fun deleteRating(
            apiKey: String,
            seriesId: Long,
        ) {
            call("unrate:$seriesId")
            rating = PornhwaDbRating(null, isPending = false)
        }

        override suspend fun isFavorite(
            apiKey: String,
            seriesId: Long,
        ): Boolean {
            call("favorite:$seriesId")
            return favorite
        }

        override suspend fun setFavorite(
            apiKey: String,
            seriesId: Long,
            isFavorite: Boolean,
        ) {
            call("setFavorite:$seriesId:$isFavorite")
            favorite = isFavorite
        }

        override suspend fun getReviews(
            apiKey: String,
            seriesId: Long,
            page: Int,
        ): List<PornhwaDbReviewData> {
            call("reviews:$seriesId:$page")
            return (1..reviewCount)
                .drop((page - 1) * 20)
                .take(20)
                .map { PornhwaDbReviewData(it.toLong(), "Made-up review $it", "Reader $it", null, "2026-02-01T00:00:00Z") }
        }
    }

    private val api = FakeOpinionApi()
    private val keyStore = MemoryKeyStore()
    private val service = PornhwaDbOpinionService(api, keyStore)

    @AfterEach
    fun tearDown() {
        transaction { PornhwaDbMatchTable.deleteAll() }
        clearTables(MangaTable)
    }

    private fun matched(seriesId: Long) = createLibraryManga("Series $seriesId").also { PornhwaDbMatchRepository.link(it, seriesId) }

    private val ok = PornhwaDbRequestProblem(PornhwaDbRequestStatus.OK)

    @Test
    fun withoutAKeyOrAMatchNothingIsAsked() {
        val notMatched = createLibraryManga("Moonlit Workshop")
        assertEquals(PornhwaDbRequestStatus.NO_MATCH, runBlocking { service.opinion(notMatched) }.problem.status)

        keyStore.key = null
        val manga = matched(102)
        assertEquals(PornhwaDbRequestStatus.NO_API_KEY, runBlocking { service.opinion(manga) }.problem.status)
        assertEquals(PornhwaDbRequestStatus.NO_API_KEY, runBlocking { service.rate(manga, 3.0) }.problem.status)
        assertEquals(PornhwaDbRequestStatus.NO_API_KEY, runBlocking { service.reviews(manga, 1) }.problem.status)
        assertTrue(api.calls.isEmpty())
        assertFailsWith<IllegalArgumentException> { runBlocking { service.opinion(987_654) } }
    }

    @Test
    fun theOpinionIsReadFromAllThreePlaces() {
        val manga = matched(102)

        val opinion = runBlocking { service.opinion(manga) }

        assertEquals(
            PornhwaDbOpinionState(
                problem = ok,
                libraryItem = PornhwaDbLibraryItem(PornhwaDbLibraryStatus.COMPLETED),
                rating = PornhwaDbRating(4.5, isPending = true),
                isFavorite = true,
            ),
            opinion,
        )
        assertEquals(setOf("library:102", "rating:102", "favorite:102"), api.calls.toSet())
    }

    @Test
    fun aSeriesOutsideTheLibraryHasNoLibraryItem() {
        val manga = matched(101)
        assertEquals(null, runBlocking { service.opinion(manga) }.libraryItem)
    }

    @Test
    fun ratingsAreHalfStarsFromHalfToFive() {
        val manga = matched(102)
        listOf(0.0, 5.5, 3.25, -1.0, Double.NaN).forEach { value ->
            assertFailsWith<IllegalArgumentException>("$value") { runBlocking { service.rate(manga, value) } }
        }
        assertTrue(api.calls.isEmpty())

        assertEquals(PornhwaDbOpinionChange(ok, PornhwaDbRating(0.5, false)), runBlocking { service.rate(manga, 0.5) })
        assertEquals(PornhwaDbOpinionChange(ok, PornhwaDbRating(5.0, false)), runBlocking { service.rate(manga, 5.0) })
    }

    @Test
    fun noRatingRemovesIt() {
        val manga = matched(102)
        assertEquals(PornhwaDbOpinionChange(ok, PornhwaDbRating(null, false)), runBlocking { service.rate(manga, null) })
        assertEquals(listOf("unrate:102"), api.calls)
    }

    @Test
    fun theFavouriteIsChanged() {
        val manga = matched(102)
        assertEquals(PornhwaDbOpinionChange(ok, false), runBlocking { service.setFavorite(manga, false) })
        assertFalse(api.favorite)
    }

    @Test
    fun aSeriesIsAddedPrivatelyUnlessItIsThereAlready() {
        val moonlit = matched(101)
        val added = runBlocking { service.addToLibrary(moonlit, PornhwaDbLibraryStatus.PLAN_TO_READ) }
        assertEquals(PornhwaDbOpinionChange(ok, PornhwaDbLibraryItem(PornhwaDbLibraryStatus.PLAN_TO_READ)), added)
        assertEquals(listOf(true), api.privateAdds)

        val harbor = matched(102)
        api.calls.clear()
        val existing = runBlocking { service.addToLibrary(harbor, PornhwaDbLibraryStatus.READING) }
        assertEquals(PornhwaDbLibraryItem(PornhwaDbLibraryStatus.COMPLETED), existing.value, "the status it already has is kept")
        assertEquals(listOf("library:102"), api.calls)
    }

    @Test
    fun aMissingPermissionIsNamedAndARefusalIsToldApart() {
        val manga = matched(102)

        api.failure = PornhwaDbLibraryException.PermissionMissing("library:write")
        assertEquals(
            PornhwaDbRequestProblem(PornhwaDbRequestStatus.PERMISSION_MISSING, "library:write"),
            runBlocking { service.rate(manga, 2.0) }.problem,
        )

        api.failure = PornhwaDbLibraryException.NotAllowed("FORBIDDEN")
        assertEquals(
            PornhwaDbOpinionChange<PornhwaDbRating>(PornhwaDbRequestProblem(PornhwaDbRequestStatus.NOT_ALLOWED)),
            runBlocking { service.rate(manga, 2.0) },
        )

        api.failure = PornhwaDbLibraryException.PermissionMissing("library:read")
        val opinion = runBlocking { service.opinion(manga) }
        assertEquals(PornhwaDbRequestProblem(PornhwaDbRequestStatus.PERMISSION_MISSING, "library:read"), opinion.problem)
        assertEquals(null, opinion.libraryItem)
    }

    @Test
    fun otherFailuresAreReportedByStatus() {
        val manga = matched(102)
        mapOf(
            PornhwaDbException.Offline("down") to PornhwaDbRequestStatus.OFFLINE,
            PornhwaDbException.RateLimited(30.seconds) to PornhwaDbRequestStatus.RATE_LIMITED,
            PornhwaDbException.KeyRejected() to PornhwaDbRequestStatus.KEY_REJECTED,
            PornhwaDbException.NotFound() to PornhwaDbRequestStatus.NO_MATCH,
        ).forEach { (failure, status) ->
            api.failure = failure
            assertEquals(status, runBlocking { service.opinion(manga) }.problem.status)
            assertEquals(status, runBlocking { service.setFavorite(manga, true) }.problem.status)
            assertEquals(status, runBlocking { service.addToLibrary(manga, PornhwaDbLibraryStatus.READING) }.problem.status)
            assertEquals(PornhwaDbReviewsPage(PornhwaDbRequestProblem(status), 2), runBlocking { service.reviews(manga, 2) })
        }
    }

    @Test
    fun reviewsSayWhetherAnotherPageMayHoldMore() {
        val manga = matched(101)

        val first = runBlocking { service.reviews(manga, 1) }
        assertEquals(20, first.reviews.size)
        assertTrue(first.hasMore)

        val second = runBlocking { service.reviews(manga, 2) }
        assertEquals((21L..25L).toList(), second.reviews.map { it.id })
        assertFalse(second.hasMore)

        assertFailsWith<IllegalArgumentException> { runBlocking { service.reviews(manga, 0) } }
        assertFailsWith<IllegalArgumentException> { runBlocking { service.reviews(manga, 1001) } }
    }
}
