/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

// Feature 8: reading similar series from the in-JVM stand-in PornhwaDB.

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.TestInstance
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.time.Duration.Companion.seconds

@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class PornhwaDbSimilarClientTest {
    private val server = FakePornhwaDbServer()
    private var now = 1_000_000L
    private val rateGate = PornhwaDbRateGate { now }
    private val client =
        PornhwaDbSimilarClient(PornhwaDbFeatureRequests(PornhwaDbClient(PornhwaDbClient.newHttpClient(), rateGate) { server.baseUrl }))
    private val key = FakePornhwaDbServer.VALID_KEY

    @AfterEach
    fun resetServer() {
        server.reset()
        rateGate.clear()
    }

    @AfterAll
    fun stopServer() {
        server.close()
    }

    @Test
    fun similarSeriesAreReadInTheOrderGiven() =
        runBlocking {
            val similar = client.getSimilarSeries(key, 101)

            // the client gives what PornhwaDB lists; leaving out the series itself is the service's job
            assertEquals(listOf(101L, 102L, 108L, 105L, 909L), similar.map { it.id })
            val harbor = similar[1]
            assertEquals("Harbor Lights", harbor.title)
            assertEquals(listOf("Ada Stone", "Ben Marsh"), harbor.creators, "authors then artists, each once")
            assertEquals("${server.baseUrl}/images/covers/102.svg", harbor.coverUrl, "relative covers are made absolute")
            assertEquals(3, harbor.sharedTags)
            assertEquals(true to true, harbor.hasSharedAuthor to harbor.hasSharedArtist)
            assertEquals("https://images.example/covers/108.svg", similar[2].coverUrl)
            assertNull(similar[3].coverUrl)
            assertEquals(listOf("Dara Vale"), similar[3].creators)
            val unknown = similar[4]
            assertEquals(Triple(0, false, false), Triple(unknown.sharedTags, unknown.hasSharedAuthor, unknown.hasSharedArtist))
            assertEquals(emptyList(), unknown.creators)
        }

    @Test
    fun theRequestAsksForThirtyWithTheKey() =
        runBlocking {
            client.getSimilarSeries(key, 101)

            val request = server.requests.single()
            assertEquals("GET", request.method)
            assertEquals("/api/v1/pornhwa/101/similar", request.path)
            assertEquals(mapOf("limit" to listOf("30")), FakePornhwaDbServer.parameters(request.query))
            assertEquals(key, request.apiKey)
        }

    @Test
    fun aSeriesWithNothingSimilar() =
        runBlocking {
            assertEquals(emptyList(), client.getSimilarSeries(key, 102))
        }

    @Test
    fun aWrongKeyIsRejected() {
        assertFailsWith<PornhwaDbException.KeyRejected> { runBlocking { client.getSimilarSeries("wrong-key", 101) } }
    }

    @Test
    fun forbiddenCountsAsRejectedForTheCatalogue() {
        server.handler = {
            FakePornhwaDbServer.Reply(
                403,
                FakePornhwaDbServer.error("INSUFFICIENT_SCOPE", "Missing scope", ""","details":{"requiredScope":"catalogue:read"}"""),
            )
        }
        val e = assertFailsWith<PornhwaDbException.KeyRejected> { runBlocking { client.getSimilarSeries(key, 101) } }
        assertEquals("INSUFFICIENT_SCOPE", e.code)
    }

    @Test
    fun errorDetailsOfAnyShapeKeepTheErrorCode() {
        // the first version ignored details; reading them for INSUFFICIENT_SCOPE must not lose the code of other answers
        server.handler = {
            FakePornhwaDbServer.Reply(403, FakePornhwaDbServer.error("FORBIDDEN", "No", ""","details":["made-up"]"""))
        }
        val e = assertFailsWith<PornhwaDbException.KeyRejected> { runBlocking { client.getSimilarSeries(key, 101) } }
        assertEquals("FORBIDDEN", e.code)
    }

    @Test
    fun anUnknownSeriesIsNotFound() {
        assertFailsWith<PornhwaDbException.NotFound> { runBlocking { client.getSimilarSeries(key, 999) } }
    }

    @Test
    fun serverErrorsAndUnexpectedAnswersCountAsOffline() {
        server.handler = { FakePornhwaDbServer.Reply(503, "{}") }
        assertFailsWith<PornhwaDbException.Offline> { runBlocking { client.getSimilarSeries(key, 101) } }
        server.handler = { FakePornhwaDbServer.Reply(200, """{"data":{"not":"a list"}}""") }
        assertFailsWith<PornhwaDbException.Offline> { runBlocking { client.getSimilarSeries(key, 101) } }
    }

    @Test
    fun afterTooManyRequestsNothingIsSentUntilTheRetryTime() {
        server.handler = { FakePornhwaDbServer.Reply(429, "{}", mapOf("Retry-After" to "30")) }
        val first = assertFailsWith<PornhwaDbException.RateLimited> { runBlocking { client.getSimilarSeries(key, 101) } }
        assertEquals(30.seconds, first.retryAfter)
        server.handler = server::standard

        now += 10_000
        assertFailsWith<PornhwaDbException.RateLimited> { runBlocking { client.getSimilarSeries(key, 101) } }
        assertEquals(1, server.requests.size, "no request is sent while waiting")

        now += 20_000
        assertFalse(runBlocking { client.getSimilarSeries(key, 101) }.isEmpty())
    }
}
