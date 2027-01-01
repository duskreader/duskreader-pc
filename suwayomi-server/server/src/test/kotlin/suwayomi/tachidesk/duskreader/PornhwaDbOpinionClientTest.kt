/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

// Feature 9: reading and changing the user's opinion and reading reviews, against the in-JVM stand-in PornhwaDB.

import ch.qos.logback.classic.Level
import ch.qos.logback.classic.Logger
import ch.qos.logback.classic.spi.ILoggingEvent
import ch.qos.logback.core.read.ListAppender
import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.TestInstance
import org.slf4j.LoggerFactory
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.seconds

@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class PornhwaDbOpinionClientTest {
    private val server = FakePornhwaDbServer()
    private var now = 1_000_000L
    private val rateGate = PornhwaDbRateGate { now }
    private val httpClient = PornhwaDbClient.newHttpClient()

    /** Counts the requests that go through the client with the extra limit for changes. */
    private val writes = AtomicInteger()
    private val writeClient =
        PornhwaDbFeatureRequests
            .withWriteLimit(httpClient)
            .newBuilder()
            .addInterceptor { chain ->
                writes.incrementAndGet()
                chain.proceed(chain.request())
            }.build()
    private val client =
        PornhwaDbOpinionClient(PornhwaDbFeatureRequests(PornhwaDbClient(httpClient, rateGate) { server.baseUrl }, writeClient))
    private val key = FakePornhwaDbServer.VALID_KEY
    private val library get() = server.library

    @AfterEach
    fun resetServer() {
        server.reset()
        rateGate.clear()
        writes.set(0)
    }

    @AfterAll
    fun stopServer() {
        server.close()
    }

    private fun <T> run(block: suspend PornhwaDbOpinionClient.() -> T): T = runBlocking { client.block() }

    @Test
    fun theLibraryItemIsReadByItsId() {
        assertEquals(PornhwaDbLibraryItem(PornhwaDbLibraryStatus.READING), run { getLibraryItem(key, 102) })
        val request = server.requests.single()
        assertEquals("GET" to "/api/v1/me/tracking", request.method to request.path)
        assertEquals("ids=102", request.query)
        assertEquals(key, request.apiKey)

        assertNull(run { getLibraryItem(key, 101) }, "Moonlit Workshop isn't in the library")
        library.statuses[101] = "a_status_added_later"
        assertEquals(PornhwaDbLibraryItem(null), run { getLibraryItem(key, 101) }, "an unknown status is still in the library")
    }

    @Test
    fun theRatingAndFavouriteAreRead() {
        assertEquals(PornhwaDbRating(4.0, isPending = false), run { getRating(key, 102) })
        library.pendingRatings[102] = 4.5
        assertEquals(PornhwaDbRating(4.5, isPending = true), run { getRating(key, 102) }, "a rating waiting for a moderator shows")
        assertEquals(PornhwaDbRating(null, isPending = false), run { getRating(key, 101) })
        assertTrue(run { isFavorite(key, 102) })
        assertFalse(run { isFavorite(key, 101) })
        assertTrue(server.requests.all { it.method == "GET" })
        assertEquals(
            listOf("/api/v1/me/tracking/102/rating", "/api/v1/me/tracking/102/favorite"),
            server.requests
                .map { it.path }
                .distinct()
                .filter { "102" in it },
        )
        assertEquals(0, writes.get(), "reading isn't limited as a change")
    }

    @Test
    fun aRatingIsSentWithPatch() {
        library.statuses[101] = "reading"

        assertEquals(PornhwaDbRating(3.5, isPending = false), run { setRating(key, 101, 3.5) })

        val request = server.requests.last()
        assertEquals("PATCH" to "/api/v1/me/tracking/101/rating", request.method to request.path)
        assertEquals("""{"rating":3.5}""", request.body)
        assertEquals(3.5, library.ratings[101])
        assertEquals(1, writes.get())
    }

    @Test
    fun aModeratedRatingIsPending() {
        library.moderateRatings = true
        assertEquals(PornhwaDbRating(5.0, isPending = true), run { setRating(key, 102, 5.0) })
        assertEquals(4.0, library.ratings[102], "the accepted rating stays until a moderator looks")
    }

    @Test
    fun aRatingIsRemovedWithDeleteAndNoBody() {
        run { deleteRating(key, 102) }

        val request = server.requests.single()
        assertEquals("DELETE" to "/api/v1/me/tracking/102/rating", request.method to request.path)
        assertEquals("", request.body)
        assertNull(library.ratings[102])
    }

    @Test
    fun aFavouriteIsAddedWithAnEmptyObjectAndRemovedWithoutABody() {
        run { setFavorite(key, 101, true) }
        assertEquals("PUT" to "{}", server.requests.last().method to server.requests.last().body)
        assertTrue(101L in library.favorites)

        run { setFavorite(key, 101, false) }
        assertEquals("DELETE" to "", server.requests.last().method to server.requests.last().body)
        assertFalse(101L in library.favorites)
        assertEquals(2, writes.get())
    }

    @Test
    fun aSeriesIsAddedToTheLibraryPrivatelyWithoutAChapter() {
        run { addToLibrary(key, 101, PornhwaDbLibraryStatus.PLAN_TO_READ, isPrivate = true) }

        val request = server.requests.single()
        assertEquals("PUT" to "/api/v1/me/tracking/101", request.method to request.path)
        assertEquals("""{"status":"plan_to_read","currentChapter":null,"isPrivate":true}""", request.body)
        assertEquals("plan_to_read", library.statuses[101])
        assertEquals(true, library.privacy[101])
    }

    @Test
    fun reviewsAreReadPageByPageNewestFirst() {
        val reviews = run { getReviews(key, 101, 2) }

        val params = FakePornhwaDbServer.parameters(server.requests.single().query)
        assertEquals("/api/v1/pornhwa/101/reviews", server.requests.single().path)
        assertEquals(
            mapOf("page" to listOf("2"), "limit" to listOf("20"), "sort" to listOf("date"), "order" to listOf("desc")),
            params,
        )
        // 45 reviews, the newest (45) first: the second page holds 25 down to 6
        assertEquals((25 downTo 6).map { 3000L + it }, reviews.map { it.id })
        val first = reviews.first()
        assertEquals("Made-up review number 25 about the clocks.", first.text)
        assertEquals("Reader 25", first.userName)
        assertEquals(3.0, first.userRating)
        assertEquals("2026-01-26T10:00:00Z", first.createdAt)
        assertNull(reviews.first { it.id == 3021L }.userName, "an anonymous review")
        assertNull(reviews.first { it.id == 3024L }.userRating, "a review without a rating")
        assertEquals(emptyList(), run { getReviews(key, 101, 4) })
        assertEquals(emptyList(), run { getReviews(key, 102, 1) })
    }

    @Test
    fun aKeyWithoutTheLibraryPermissionsCanStillReadReviews() {
        library.scopes = setOf(FakePornhwaDbLibrary.CATALOGUE)

        assertEquals("library:read", assertFailsWith<PornhwaDbLibraryException.PermissionMissing> { run { getRating(key, 102) } }.scope)
        assertEquals(
            "library:write",
            assertFailsWith<PornhwaDbLibraryException.PermissionMissing> { run { setFavorite(key, 102, false) } }.scope,
        )
        assertEquals(20, run { getReviews(key, 101, 1) }.size)
    }

    @Test
    fun aKeyThatMayReadButNotChange() {
        library.scopes = setOf(FakePornhwaDbLibrary.CATALOGUE, FakePornhwaDbLibrary.LIBRARY_READ)

        assertTrue(run { isFavorite(key, 102) })
        val e = assertFailsWith<PornhwaDbLibraryException.PermissionMissing> { run { setRating(key, 102, 2.0) } }
        assertEquals("library:write", e.scope)
    }

    @Test
    fun forbiddenWithoutACodeNamesThePermissionTheRequestNeeds() {
        server.handler = { FakePornhwaDbServer.Reply(403, "{}") }
        assertEquals("library:read", assertFailsWith<PornhwaDbLibraryException.PermissionMissing> { run { isFavorite(key, 102) } }.scope)
        assertFailsWith<PornhwaDbLibraryException.NotAllowed> { run { setFavorite(key, 102, true) } }
        assertFailsWith<PornhwaDbException.KeyRejected> { run { getReviews(key, 101, 1) } }
    }

    @Test
    fun aNewAccountMayNotRate() {
        library.canRate = false
        val e = assertFailsWith<PornhwaDbLibraryException.NotAllowed> { run { setRating(key, 102, 3.0) } }
        assertEquals("FORBIDDEN", e.code)
        assertEquals(4.0, library.ratings[102])
    }

    @Test
    fun aPermissionThatDoesntLookLikeOneIsReplacedByTheRequestsOwn() {
        server.handler = {
            FakePornhwaDbServer.Reply(
                403,
                FakePornhwaDbServer.error("INSUFFICIENT_SCOPE", "Missing scope", ""","details":{"requiredScope":"$key"}"""),
            )
        }
        val e = assertFailsWith<PornhwaDbLibraryException.PermissionMissing> { run { getRating(key, 102) } }
        assertEquals("library:read", e.scope)
        assertFalse(e.message!!.contains(key))
    }

    @Test
    fun rejectedOfflineAndRateLimitedWorkAsForTheCatalogue() {
        assertFailsWith<PornhwaDbException.KeyRejected> { run { getRating("wrong-key", 102) } }

        server.handler = { FakePornhwaDbServer.Reply(503, "{}") }
        assertFailsWith<PornhwaDbException.Offline> { run { setRating(key, 102, 3.0) } }

        server.handler = { FakePornhwaDbServer.Reply(429, "{}", mapOf("Retry-After" to "20")) }
        assertEquals(20.seconds, assertFailsWith<PornhwaDbException.RateLimited> { run { setFavorite(key, 102, true) } }.retryAfter)
        server.handler = server::standard
        val sent = server.requests.size
        assertFailsWith<PornhwaDbException.RateLimited> { run { getRating(key, 102) } }
        assertEquals(sent, server.requests.size, "nothing is sent while waiting, changes or not")
    }

    @Test
    fun changesHaveTheirOwnLimitOfTwentyEightAMinute() {
        assertEquals(28, PornhwaDbFeatureRequests.WRITES_PER_MINUTE)
        run {
            getRating(key, 102)
            setRating(key, 102, 1.5)
            deleteRating(key, 102)
            isFavorite(key, 102)
            setFavorite(key, 102, false)
            getLibraryItem(key, 101)
            addToLibrary(key, 101, PornhwaDbLibraryStatus.READING, isPrivate = true)
            getReviews(key, 101, 1)
        }
        assertEquals(4, writes.get(), "only the four changes go through the client with the extra limit")
    }

    @Test
    fun theKeyIsNeverLogged() {
        val rootLogger = LoggerFactory.getLogger(org.slf4j.Logger.ROOT_LOGGER_NAME) as Logger
        val previousLevel = rootLogger.level
        val appender = ListAppender<ILoggingEvent>().apply { start() }
        rootLogger.addAppender(appender)
        rootLogger.level = Level.TRACE
        try {
            run {
                getRating(key, 102)
                setRating(key, 102, 2.5)
                setFavorite(key, 102, true)
                getReviews(key, 101, 1)
                runCatching { getRating("rejected-secret-value", 102) }
                library.canRate = false
                runCatching { setRating(key, 102, 3.0) }
            }
        } finally {
            rootLogger.detachAppender(appender)
            rootLogger.level = previousLevel
        }
        val logged =
            appender.list.joinToString("\n") { event ->
                event.formattedMessage + (event.throwableProxy?.let { " " + it.message } ?: "")
            }
        assertFalse(logged.contains(key), "the API key was logged")
        assertFalse(logged.contains("rejected-secret-value"), "a rejected API key was logged")
    }
}
