/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

import ch.qos.logback.classic.Level
import ch.qos.logback.classic.Logger
import ch.qos.logback.classic.spi.ILoggingEvent
import ch.qos.logback.core.read.ListAppender
import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.TestInstance
import org.slf4j.LoggerFactory
import java.net.ServerSocket
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds

@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class PornhwaDbClientTest {
    private val server = FakePornhwaDbServer()
    private var now = 1_000_000L
    private val rateGate = PornhwaDbRateGate { now }
    private val client = PornhwaDbClient(PornhwaDbClient.newHttpClient(), rateGate) { server.baseUrl }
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
    fun searchSendsTheKeyAndReadsResults() =
        runBlocking {
            val results = client.search(key, "twin rivers")

            assertEquals(listOf(105L, 106L), results.map { it.id })
            assertEquals("Twin Rivers", results.first().title)
            assertEquals(listOf("Ada Stone", "Ben Marsh"), results.first().creators)
            assertEquals("${server.baseUrl}/images/covers/105.svg", results.first().coverUrl)

            val request = server.requests.single()
            assertEquals("/api/v1/pornhwa", request.path)
            assertEquals(key, request.apiKey)
            assertTrue(request.query!!.contains("search=twin%20rivers") || request.query!!.contains("search=twin rivers"))
            assertTrue(request.query!!.contains("fields=id,title,coverImage,authors,artists"))
            assertTrue(request.query!!.contains("limit=50"))
        }

    @Test
    fun detailsAreReadAndScenesSortedByChapter() =
        runBlocking {
            val details = client.getDetails(key, 101)

            assertEquals(101L, details.seriesId)
            assertEquals("moonlit-workshop", details.slug)
            assertEquals(listOf(1001L, 1003L), details.characters.map { it.id })
            assertEquals("https://images.example/1001.svg", details.characters[0].image)
            assertNull(details.characters[1].image)
            assertNull(details.characters[1].description, "a blank description is left out")
            assertEquals(listOf(1.0, 3.0, 7.5, 8.0, 10.0), details.scenes.map { it.chapterStart })
            assertEquals(listOf(2001L, 2002L, 2003L, 2004L, 2005L), details.scenes.map { it.id })
            assertEquals(5.0, details.scenes[1].chapterEnd)
            assertEquals(emptyList(), details.scenes[1].tags)
            assertEquals(emptyList(), details.scenes[1].characterIds)
            assertEquals(listOf(1001L, 1003L), details.scenes[0].characterIds)
        }

    @Test
    fun detailsAskForCharactersAndScenesThenReadTheRestPageByPage() =
        runBlocking {
            client.getDetails(key, 101)

            val detailRequest = server.requests.first()
            assertEquals("/api/v1/pornhwa/101", detailRequest.path)
            assertEquals(
                mapOf("includes[]" to listOf("characters", "chapters")),
                FakePornhwaDbServer.parameters(detailRequest.query),
            )
            // 5 scenes in pages of 2: three pages, and no more once hasMore is false.
            val pageRequests = server.requests.drop(1)
            assertTrue(pageRequests.all { it.path == "/api/v1/pornhwa/101/chapters" && it.apiKey == key })
            assertEquals(
                listOf("1", "2", "3"),
                pageRequests.map { FakePornhwaDbServer.parameters(it.query)["page"]!!.single() },
            )
            assertTrue(pageRequests.all { FakePornhwaDbServer.parameters(it.query)["limit"] == listOf("100") })
        }

    @Test
    fun allScenesIncludedNeedNoMorePages() =
        runBlocking {
            client.getDetails(key, 102)
            assertEquals(listOf("/api/v1/pornhwa/102"), server.requests.map { it.path })
        }

    @Test
    fun scenesIncludedAndOnPagesAreNotRepeated() =
        runBlocking {
            // Every page repeats the same scenes, and the last page is empty.
            server.handler = { request ->
                if (request.path.endsWith("/chapters")) {
                    val page = FakePornhwaDbServer.parameters(request.query)["page"]!!.single().toInt()
                    if (page <= 2) {
                        FakePornhwaDbServer.Reply(200, FakePornhwaDbServer.scenePage(1))
                    } else {
                        FakePornhwaDbServer.Reply(200, """{"data":[],"pagination":{"page":$page,"hasMore":true}}""")
                    }
                } else {
                    FakePornhwaDbServer.catalogue(request)
                }
            }

            val details = client.getDetails(key, 101)

            assertEquals(listOf(2001L, 2002L, 2003L), details.scenes.map { it.id })
            assertEquals(4, server.requests.size, "reading stops at an empty page")
        }

    @Test
    fun aFailedPageOfScenesFailsTheDetails() {
        server.handler = { request ->
            if (request.path.endsWith("/chapters")) {
                FakePornhwaDbServer.Reply(503, FakePornhwaDbServer.error("INTERNAL_ERROR"))
            } else {
                FakePornhwaDbServer.catalogue(request)
            }
        }
        assertFailsWith<PornhwaDbException.Offline> { runBlocking { client.getDetails(key, 101) } }
    }

    @Test
    fun detailsWithoutCharactersOrScenes() =
        runBlocking {
            val details = client.getDetails(key, 102)
            assertEquals(emptyList(), details.characters)
            assertEquals(emptyList(), details.scenes)
        }

    @Test
    fun alternativeTitlesAreRead() =
        runBlocking {
            assertEquals(listOf("Lights on the Harbor"), client.getAlternativeTitles(key, 102))
            assertEquals("fields=alternativeTitles", server.requests.single().query)
        }

    @Test
    fun aSeriesHasAGalleryWhenTheSearchForThoseFindsIt() =
        runBlocking {
            assertTrue(client.hasGallery(key, 105, "Twin Rivers"))
            assertFalse(client.hasGallery(key, 106, "Twin Rivers"), "another series with this title has one")
            assertFalse(client.hasGallery(key, 102, "Harbor Lights"))
            assertEquals("true", FakePornhwaDbServer.parameters(server.requests.first().query)["hasGallery"]?.single())
        }

    @Test
    fun checkingAKeyAsksOnlyForTheCatalogue() =
        runBlocking {
            client.checkApiKey(key)
            assertEquals(listOf("/api/v1/pornhwa"), server.requests.map { it.path })
            assertTrue(server.requests.all { it.query == "limit=1" && it.apiKey == key })
        }

    @Test
    fun aWrongKeyIsRejected() {
        assertFailsWith<PornhwaDbException.KeyRejected> { runBlocking { client.checkApiKey("wrong-key") } }
    }

    @Test
    fun forbiddenCountsAsRejected() {
        server.handler = { FakePornhwaDbServer.Reply(403, "{}") }
        assertFailsWith<PornhwaDbException.KeyRejected> { runBlocking { client.search(key, "Harbor") } }
    }

    @Test
    fun aKeyWithoutCatalogueAccessIsRejectedWithItsCode() {
        server.handler = {
            FakePornhwaDbServer.Reply(
                403,
                FakePornhwaDbServer.error("INSUFFICIENT_SCOPE", "Missing scope", ""","details":{"requiredScope":"catalogue:read"}"""),
            )
        }
        val e = assertFailsWith<PornhwaDbException.KeyRejected> { runBlocking { client.checkApiKey(key) } }
        assertEquals("INSUFFICIENT_SCOPE", e.code)
    }

    @Test
    fun errorCodesThatDontLookLikeCodesAreDropped() {
        server.handler = { FakePornhwaDbServer.Reply(401, FakePornhwaDbServer.error("not a code: $key")) }
        val e = assertFailsWith<PornhwaDbException.KeyRejected> { runBlocking { client.checkApiKey(key) } }
        assertNull(e.code)
        assertFalse(e.message!!.contains(key))
    }

    @Test
    fun serverErrorsNameTheCodeAndRequest() {
        server.handler = { FakePornhwaDbServer.Reply(500, FakePornhwaDbServer.error("INTERNAL_ERROR")) }
        val e = assertFailsWith<PornhwaDbException.Offline> { runBlocking { client.search(key, "Harbor") } }
        assertTrue(e.message!!.contains("HTTP 500"))
        assertTrue(e.message!!.contains("INTERNAL_ERROR"))
        assertTrue(e.message!!.contains("00000000-0000-4000-8000-000000000000"))
    }

    @Test
    fun aKeyThatCantBeSentInAHeaderIsRejectedWithoutARequest() {
        val badKey = "bad\nkey-with-newline"
        val e = assertFailsWith<PornhwaDbException.KeyRejected> { runBlocking { client.checkApiKey(badKey) } }
        assertTrue(server.requests.isEmpty())
        assertFalse(e.stackTraceToString().contains("key-with-newline"), "the key must not be in the error")
    }

    @Test
    fun tooManyRequestsGivesTheRetryTime() {
        server.handler = { FakePornhwaDbServer.Reply(429, "{}", mapOf("Retry-After" to "30")) }
        val e = assertFailsWith<PornhwaDbException.RateLimited> { runBlocking { client.search(key, "Harbor") } }
        assertEquals(30.seconds, e.retryAfter)
    }

    @Test
    fun tooManyRequestsWithoutARetryTimeWaitsAMinute() {
        server.handler = { FakePornhwaDbServer.Reply(429, "{}") }
        val e = assertFailsWith<PornhwaDbException.RateLimited> { runBlocking { client.getDetails(key, 101) } }
        assertEquals(1.minutes, e.retryAfter)
    }

    @Test
    fun tooManyRequestsCanGiveTheRetryTimeInTheBody() {
        server.handler = {
            FakePornhwaDbServer.Reply(429, FakePornhwaDbServer.error("RATE_LIMITED", "Rate limit exceeded", ""","retryAfter":45"""))
        }
        val e = assertFailsWith<PornhwaDbException.RateLimited> { runBlocking { client.search(key, "Harbor") } }
        assertEquals(45.seconds, e.retryAfter)
    }

    @Test
    fun afterTooManyRequestsNothingIsSentUntilTheRetryTime() {
        server.handler = { FakePornhwaDbServer.Reply(429, "{}", mapOf("Retry-After" to "30")) }
        assertFailsWith<PornhwaDbException.RateLimited> { runBlocking { client.search(key, "Harbor") } }
        server.handler = FakePornhwaDbServer::catalogue

        now += 10_000
        val e = assertFailsWith<PornhwaDbException.RateLimited> { runBlocking { client.search(key, "Harbor") } }
        assertEquals(20.seconds, e.retryAfter)
        assertEquals(1, server.requests.size, "no request is sent while waiting")

        now += 20_000
        runBlocking { client.search(key, "Harbor") }
        assertEquals(2, server.requests.size)
    }

    @Test
    fun whenNoRequestsAreLeftThisMinuteNothingIsSentUntilItEnds() {
        server.handler = { request ->
            FakePornhwaDbServer.catalogue(request).copy(
                headers =
                    mapOf(
                        "X-RateLimit-Limit" to "100",
                        "X-RateLimit-Remaining" to "0",
                        "X-RateLimit-Reset" to ((now + 15_000) / 1000).toString(),
                    ),
            )
        }
        runBlocking { client.search(key, "Harbor") }
        val e = assertFailsWith<PornhwaDbException.RateLimited> { runBlocking { client.search(key, "Harbor") } }
        assertEquals(15.seconds, e.retryAfter)
        assertEquals(1, server.requests.size)
    }

    @Test
    fun aResetTimeFarAwayWaitsAtMostAMinute() {
        server.handler = { request ->
            FakePornhwaDbServer.catalogue(request).copy(
                headers = mapOf("X-RateLimit-Remaining" to "0", "X-RateLimit-Reset" to ((now / 1000) + 3600).toString()),
            )
        }
        runBlocking { client.search(key, "Harbor") }
        val e = assertFailsWith<PornhwaDbException.RateLimited> { runBlocking { client.search(key, "Harbor") } }
        assertEquals(1.minutes, e.retryAfter)
    }

    @Test
    fun serverErrorsCountAsOffline() {
        server.handler = { FakePornhwaDbServer.Reply(503, "{}") }
        assertFailsWith<PornhwaDbException.Offline> { runBlocking { client.getDetails(key, 101) } }
    }

    @Test
    fun anUnknownSeriesIsNotFound() {
        assertFailsWith<PornhwaDbException.NotFound> { runBlocking { client.getDetails(key, 999) } }
    }

    @Test
    fun anUnexpectedAnswerCountsAsOffline() {
        server.handler = { FakePornhwaDbServer.Reply(200, "<html>maintenance</html>") }
        assertFailsWith<PornhwaDbException.Offline> { runBlocking { client.search(key, "Harbor") } }
    }

    @Test
    fun anUnreachableServerIsOffline() {
        val closedPort = ServerSocket(0).use { it.localPort }
        val offlineClient = PornhwaDbClient(PornhwaDbClient.newHttpClient()) { "http://127.0.0.1:$closedPort" }
        assertFailsWith<PornhwaDbException.Offline> { runBlocking { offlineClient.search(key, "Harbor") } }
    }

    @Test
    fun theKeyIsNeverLogged() {
        val rootLogger = LoggerFactory.getLogger(org.slf4j.Logger.ROOT_LOGGER_NAME) as Logger
        val previousLevel = rootLogger.level
        val appender = ListAppender<ILoggingEvent>().apply { start() }
        rootLogger.addAppender(appender)
        rootLogger.level = Level.TRACE
        try {
            runBlocking {
                client.checkApiKey(key)
                client.search(key, "Moonlit")
                client.getDetails(key, 101)
                runCatching { client.checkApiKey("rejected-secret-value") }
                server.handler = { FakePornhwaDbServer.Reply(503, "{}") }
                runCatching { client.search(key, "Moonlit") }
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

    @Test
    fun theBaseAddressCanBeChangedWithAProperty() {
        val previous = System.getProperty(PornhwaDbConfig.BASE_URL_PROPERTY)
        try {
            System.setProperty(PornhwaDbConfig.BASE_URL_PROPERTY, "http://localhost:4580/")
            assertEquals("http://localhost:4580", PornhwaDbConfig.baseUrl())
            assertEquals("http://localhost:4580/pornhwa/101/moonlit-workshop", PornhwaDbConfig.seriesPageUrl(101, "moonlit-workshop"))
            System.clearProperty(PornhwaDbConfig.BASE_URL_PROPERTY)
            if (System.getenv(PornhwaDbConfig.BASE_URL_ENV).isNullOrBlank()) {
                assertEquals("https://pornhwadb.com", PornhwaDbConfig.baseUrl())
            }
        } finally {
            if (previous == null) {
                System.clearProperty(PornhwaDbConfig.BASE_URL_PROPERTY)
            } else {
                System.setProperty(PornhwaDbConfig.BASE_URL_PROPERTY, previous)
            }
        }
    }
}
