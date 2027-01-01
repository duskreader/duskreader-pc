/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

// Feature 8: the similar series query end to end, against the stand-in PornhwaDB inside the test JVM.

import org.jetbrains.exposed.v1.jdbc.deleteAll
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeAll
import suwayomi.tachidesk.manga.model.table.MangaTable
import suwayomi.tachidesk.server.user.UserType
import suwayomi.tachidesk.test.GraphQLTest
import suwayomi.tachidesk.test.clearTables
import suwayomi.tachidesk.test.createLibraryManga
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class PornhwaDbSimilarGraphQLTest : GraphQLTest() {
    private val server = FakePornhwaDbServer()
    private var previousBaseUrl: String? = null

    @BeforeAll
    fun pointAtTheStandIn() {
        previousBaseUrl = System.getProperty(PornhwaDbConfig.BASE_URL_PROPERTY)
        System.setProperty(PornhwaDbConfig.BASE_URL_PROPERTY, server.baseUrl)
        PornhwaDbApiKeyStore.remove()
    }

    @AfterAll
    fun stopTheStandIn() {
        server.close()
        PornhwaDbApiKeyStore.remove()
        previousBaseUrl?.let { System.setProperty(PornhwaDbConfig.BASE_URL_PROPERTY, it) }
            ?: System.clearProperty(PornhwaDbConfig.BASE_URL_PROPERTY)
    }

    @AfterEach
    fun cleanUp() {
        server.reset()
        PornhwaDbClient.sharedRateGate.clear()
        PornhwaDbApiKeyStore.remove()
        transaction { PornhwaDbMatchTable.deleteAll() }
        clearTables(MangaTable)
    }

    private fun setKey() {
        graphql(
            """mutation(${'$'}key: String!) { setPornhwaDbApiKey(input: { apiKey: ${'$'}key }) { result } }""",
            mapOf("key" to FakePornhwaDbServer.VALID_KEY),
        ).assertNoErrors()
    }

    /** Opens the series page's PornhwaDB section, which matches the entry. */
    private fun openSeries(mangaId: Int) {
        graphql(
            """query(${'$'}mangaId: Int!) { pornhwaDbSeries(mangaId: ${'$'}mangaId) { status } }""",
            mapOf("mangaId" to mangaId),
        ).assertNoErrors()
    }

    private fun similar(
        mangaId: Int,
        user: UserType = admin,
    ) = graphql(
        """
        query(${'$'}mangaId: Int!) {
            pornhwaDbSimilarSeries(mangaId: ${'$'}mangaId) {
                status
                series { id title coverUrl creators sharedTags hasSharedAuthor hasSharedArtist libraryMangaId }
            }
        }
        """.trimIndent(),
        mapOf("mangaId" to mangaId),
        user,
    ).also { it.assertNoErrors() }

    @Test
    fun similarSeriesAreListedWithTheirLibraryEntries() {
        setKey()
        val moonlit = createLibraryManga("Moonlit Workshop")
        openSeries(moonlit)
        val harbor = createLibraryManga("Harbor Lights (Uncensored)")
        openSeries(harbor)
        // never opened: found by its title
        val stone = createLibraryManga("Stone Bridge")

        val response = similar(moonlit)

        assertEquals("OK", response.dataPath("pornhwaDbSimilarSeries", "status"))
        val series = response.dataPath("pornhwaDbSimilarSeries", "series") as List<*>
        assertEquals(listOf("102", "108", "105", "909"), series.map { (it as Map<*, *>)["id"] }, "without Moonlit Workshop itself")
        assertEquals(
            mapOf(
                "id" to "102",
                "title" to "Harbor Lights",
                "coverUrl" to "${server.baseUrl}/images/covers/102.svg",
                "creators" to listOf("Ada Stone", "Ben Marsh"),
                "sharedTags" to 3,
                "hasSharedAuthor" to true,
                "hasSharedArtist" to true,
                "libraryMangaId" to harbor,
            ),
            series[0],
        )
        assertEquals(listOf(harbor, stone, null, null), series.map { (it as Map<*, *>)["libraryMangaId"] })
        assertFalse(response.toString().contains(FakePornhwaDbServer.VALID_KEY))
    }

    @Test
    fun onlyTheUsersOwnLibraryIsLinked() {
        setKey()
        val moonlit = createLibraryManga("Moonlit Workshop")
        openSeries(moonlit)
        createLibraryManga("Stone Bridge")
        val reader = createTestUser("similar-reader")
        val readersHarbor = createLibraryManga("Harbor Lights", userId = reader)

        val links =
            (similar(moonlit, UserType.User(reader, emptyList())).dataPath("pornhwaDbSimilarSeries", "series") as List<*>)
                .associate { (it as Map<*, *>)["id"] to it["libraryMangaId"] }

        assertEquals(readersHarbor, links["102"])
        assertEquals(null, links["108"], "the admin's Stone Bridge isn't the reader's")
    }

    @Test
    fun withoutAKeyOrAMatchNothingIsAsked() {
        val moonlit = createLibraryManga("Moonlit Workshop")
        assertEquals("NO_API_KEY", similar(moonlit).dataPath("pornhwaDbSimilarSeries", "status"))

        setKey()
        server.requests.clear()
        val response = similar(moonlit)
        assertEquals("NO_MATCH", response.dataPath("pornhwaDbSimilarSeries", "status"), "the series page wasn't opened")
        assertEquals(emptyList<Any>(), response.dataPath("pornhwaDbSimilarSeries", "series"))
        assertTrue(server.requests.isEmpty())
    }

    @Test
    fun offlineRateLimitedAndRejectedAreReported() {
        setKey()
        val moonlit = createLibraryManga("Moonlit Workshop")
        openSeries(moonlit)

        server.handler = { FakePornhwaDbServer.Reply(503, "{}") }
        assertEquals("OFFLINE", similar(moonlit).dataPath("pornhwaDbSimilarSeries", "status"))

        server.handler = { FakePornhwaDbServer.Reply(401, FakePornhwaDbServer.error("INVALID_API_KEY")) }
        assertEquals("KEY_REJECTED", similar(moonlit).dataPath("pornhwaDbSimilarSeries", "status"))

        server.handler = { FakePornhwaDbServer.Reply(429, "{}", mapOf("Retry-After" to "30")) }
        assertEquals("RATE_LIMITED", similar(moonlit).dataPath("pornhwaDbSimilarSeries", "status"))
        server.reset()
        assertEquals("RATE_LIMITED", similar(moonlit).dataPath("pornhwaDbSimilarSeries", "status"), "still waiting")
        assertEquals(0, server.requests.size)
    }

    @Test
    fun anUnknownEntryIsAnError() {
        setKey()
        graphql("""query { pornhwaDbSimilarSeries(mangaId: 987654) { status } }""").assertHasError()
    }
}
