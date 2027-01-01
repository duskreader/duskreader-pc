/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

// Feature 12: reading and changing the reading progress in the user's library, against the in-JVM stand-in PornhwaDB.

import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.TestInstance
import suwayomi.tachidesk.duskreader.upload.PornhwaDbReadingProgress
import suwayomi.tachidesk.duskreader.upload.PornhwaDbTrackingClient
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.time.Duration.Companion.seconds

@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class PornhwaDbTrackingClientTest {
    private val server = FakePornhwaDbServer()
    private val tracking = FakePornhwaDbTracking()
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
        PornhwaDbTrackingClient(PornhwaDbFeatureRequests(PornhwaDbClient(httpClient, rateGate) { server.baseUrl }, writeClient))
    private val key = FakePornhwaDbServer.VALID_KEY

    init {
        server.handler = { tracking.reply(it) ?: FakePornhwaDbServer.catalogue(it) }
    }

    @AfterEach
    fun resetServer() {
        server.requests.clear()
        tracking.reset()
        rateGate.clear()
        writes.set(0)
    }

    @AfterAll
    fun stopServer() {
        server.close()
    }

    private fun <T> run(block: suspend PornhwaDbTrackingClient.() -> T): T = runBlocking { client.block() }

    @Test
    fun theWholeLibraryIsReadPageByPage() {
        (1L..150L).forEach { tracking.items[1000 + it] = FakePornhwaDbTracking.Item("plan_to_read", null, true) }
        tracking.items[1001] = FakePornhwaDbTracking.Item("a_status_added_later", 3, false)

        val all = run { getAllProgress(key) }

        assertEquals(151, all.size)
        assertEquals(PornhwaDbReadingProgress("reading", 1, false), all[102])
        assertEquals(PornhwaDbReadingProgress("a_status_added_later", 3, false), all[1001], "an unknown status is kept as it is")
        assertEquals(PornhwaDbReadingProgress("plan_to_read", null, true), all[1150])
        val requests = server.requests.map { FakePornhwaDbServer.parameters(it.query) }
        assertEquals(listOf(listOf("1"), listOf("2")), requests.map { it["page"] })
        assertEquals(listOf("100"), requests.first()["limit"])
        assertEquals(setOf(key), server.requests.map { it.apiKey }.toSet())
        assertEquals(0, writes.get(), "reading isn't a change")
    }

    @Test
    fun oneSeriesIsReadByItsId() {
        assertEquals(PornhwaDbReadingProgress("reading", 1, false), run { getProgress(key, 102) })
        assertEquals("ids=102", server.requests.single().query)
        assertNull(run { getProgress(key, 101) }, "Moonlit Workshop isn't in the library")
    }

    @Test
    fun aChangeIsAPutWithTheStatusChapterAndPrivacy() {
        run { setProgress(key, 101, PornhwaDbReadingProgress("reading", 5, true)) }

        val request = server.requests.single()
        assertEquals("PUT" to "/api/v1/me/tracking/101", request.method to request.path)
        assertEquals(key, request.apiKey)
        assertEquals(
            Json.parseToJsonElement("""{"status":"reading","currentChapter":5,"isPrivate":true}"""),
            Json.parseToJsonElement(request.body) as JsonObject,
        )
        assertEquals(FakePornhwaDbTracking.Item("reading", 5, true), tracking.items[101])
        assertEquals(1, writes.get(), "changes go through the client with the extra limit")
    }

    @Test
    fun aMissingPermissionIsNamed() {
        tracking.scopes = setOf("catalogue:read")
        assertEquals("library:read", assertFailsWith<PornhwaDbLibraryException.PermissionMissing> { run { getAllProgress(key) } }.scope)
        tracking.scopes = setOf("catalogue:read", "library:read")
        val write =
            assertFailsWith<PornhwaDbLibraryException.PermissionMissing> {
                run { setProgress(key, 101, PornhwaDbReadingProgress("reading", 5, true)) }
            }
        assertEquals("library:write", write.scope)
    }

    @Test
    fun tooManyChangesSayHowLongToWaitAndHoldBackTheNextRequest() {
        tracking.writesBeforeLimit = 0
        val limited =
            assertFailsWith<PornhwaDbException.RateLimited> {
                run { setProgress(key, 101, PornhwaDbReadingProgress("reading", 5, true)) }
            }
        assertEquals(1.seconds, limited.retryAfter)
        val requests = server.requests.size
        assertFailsWith<PornhwaDbException.RateLimited> { run { getProgress(key, 102) } }
        assertEquals(requests, server.requests.size, "nothing is sent while PornhwaDB asks to wait")
        now += 1_000
        assertEquals(PornhwaDbReadingProgress("reading", 1, false), run { getProgress(key, 102) })
    }

    @Test
    fun aRejectedKeyIsReported() {
        assertFailsWith<PornhwaDbException.KeyRejected> { run { getAllProgress("not-the-key") } }
    }
}
