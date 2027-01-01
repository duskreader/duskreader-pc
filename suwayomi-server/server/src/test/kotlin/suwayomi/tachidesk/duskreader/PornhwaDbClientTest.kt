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
    private val client = PornhwaDbClient(PornhwaDbClient.newHttpClient()) { server.baseUrl }
    private val key = FakePornhwaDbServer.VALID_KEY

    @AfterEach
    fun resetServer() {
        server.reset()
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
            assertEquals(listOf(1.0, 3.0, 7.5), details.scenes.map { it.chapterStart })
            assertEquals(5.0, details.scenes[1].chapterEnd)
            assertEquals(emptyList(), details.scenes[1].tags)
            assertEquals(emptyList(), details.scenes[1].characterIds)
            assertEquals(listOf(1001L, 1003L), details.scenes[0].characterIds)

            val request = server.requests.single()
            assertEquals("/api/v1/pornhwa/101", request.path)
            assertEquals("includes=characters,chapters", request.query)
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
    fun checkingAKeyAsksForTheSeriesAndTrackingLists() =
        runBlocking {
            client.checkApiKey(key)
            assertEquals(listOf("/api/v1/pornhwa", "/api/v1/me/tracking"), server.requests.map { it.path })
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
