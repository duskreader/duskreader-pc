/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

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
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The GraphQL API end to end, against a stand-in PornhwaDB inside the test JVM. */
class PornhwaDbGraphQLTest : GraphQLTest() {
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

    private fun setKey(apiKey: String): Map<*, *> {
        val response =
            graphql(
                """
                mutation(${'$'}key: String!) {
                    setPornhwaDbApiKey(input: { apiKey: ${'$'}key }) { result hasApiKey }
                }
                """.trimIndent(),
                mapOf("key" to apiKey),
            )
        response.assertNoErrors()
        return response.dataPath("setPornhwaDbApiKey") as Map<*, *>
    }

    private val seriesFields =
        """
        status
        isCached
        details {
            seriesId slug title url fetchedAt
            characters { id name image role description }
            scenes { id chapterStart chapterEnd description tags characterIds }
        }
        """.trimIndent()

    private fun series(
        mangaId: Int,
        refresh: Boolean = false,
    ) = graphql(
        """
        query(${'$'}mangaId: Int!, ${'$'}refresh: Boolean) {
            pornhwaDbSeries(mangaId: ${'$'}mangaId, refresh: ${'$'}refresh) { $seriesFields }
        }
        """.trimIndent(),
        mapOf("mangaId" to mangaId, "refresh" to refresh),
    )

    @Test
    fun theKeyIsCheckedSavedAndNeverReturned() {
        assertEquals(mapOf("result" to "REJECTED", "hasApiKey" to false), setKey("wrong-key"))
        assertEquals(mapOf("result" to "CONNECTED", "hasApiKey" to true), setKey(FakePornhwaDbServer.VALID_KEY))

        val settings = graphql("query { pornhwaDbSettings { hasApiKey } }")
        settings.assertNoErrors()
        assertEquals(mapOf("hasApiKey" to true), settings.dataPath("pornhwaDbSettings"))
        assertFalse(settings.toString().contains(FakePornhwaDbServer.VALID_KEY))

        assertEquals(mapOf("result" to "REMOVED", "hasApiKey" to false), setKey(""))
    }

    @Test
    fun aKeyIsSavedWhilePornhwaDbIsOffline() {
        server.handler = { FakePornhwaDbServer.Reply(503, "{}") }
        assertEquals(mapOf("result" to "UNCHECKED", "hasApiKey" to true), setKey("any-key"))
    }

    @Test
    fun onlyUsersWhoManageSettingsCanSetTheKey() {
        val response =
            graphql(
                """mutation { setPornhwaDbApiKey(input: { apiKey: "x" }) { result } }""",
                user = UserType.User(createTestUser("pornhwadb-reader"), emptyList()),
            )
        response.assertHasError()
        assertFalse(PornhwaDbApiKeyStore.hasKey())
    }

    @Test
    fun withoutAKeyTheSeriesSaysSo() {
        val manga = createLibraryManga("Moonlit Workshop")

        val response = series(manga)

        response.assertNoErrors()
        assertEquals("NO_API_KEY", response.dataPath("pornhwaDbSeries", "status"))
        assertNull(response.dataPath("pornhwaDbSeries", "details"))
    }

    @Test
    fun theSeriesIsMatchedAndItsDetailsReturned() {
        setKey(FakePornhwaDbServer.VALID_KEY)
        val manga = createLibraryManga("Moonlit Workshop")

        val response = series(manga)

        response.assertNoErrors()
        assertEquals("MATCHED", response.dataPath("pornhwaDbSeries", "status"))
        assertEquals(false, response.dataPath("pornhwaDbSeries", "isCached"))
        val details = response.dataPath("pornhwaDbSeries", "details") as Map<*, *>
        assertEquals("101", details["seriesId"])
        assertEquals("Moonlit Workshop", details["title"])
        assertEquals("${server.baseUrl}/pornhwa/101/moonlit-workshop", details["url"])
        assertTrue((details["fetchedAt"] as String).toLong() > 0)
        assertEquals(
            mapOf(
                "id" to "1001",
                "name" to "Mira Vale",
                "image" to "https://images.example/1001.svg",
                "role" to "Main",
                "description" to "A carpenter.",
            ),
            response.dataPath("pornhwaDbSeries", "details", "characters", "0"),
        )
        assertEquals(listOf(1.0, 3.0, 7.5, 8.0, 10.0), (details["scenes"] as List<*>).map { (it as Map<*, *>)["chapterStart"] })
        assertEquals(
            mapOf(
                "id" to "2001",
                "chapterStart" to 1.0,
                "chapterEnd" to null,
                "description" to "A quiet talk in the library",
                "tags" to listOf("drama", "rain"),
                "characterIds" to listOf("1001", "1003"),
            ),
            response.dataPath("pornhwaDbSeries", "details", "scenes", "0"),
        )
        assertEquals(5.0, response.dataPath("pornhwaDbSeries", "details", "scenes", "1", "chapterEnd"))
    }

    @Test
    fun offlineReturnsTheStoredCopy() {
        setKey(FakePornhwaDbServer.VALID_KEY)
        val manga = createLibraryManga("Moonlit Workshop")
        series(manga).assertNoErrors()

        server.handler = { FakePornhwaDbServer.Reply(503, "{}") }
        val response = series(manga, refresh = true)

        response.assertNoErrors()
        assertEquals("OFFLINE", response.dataPath("pornhwaDbSeries", "status"))
        assertEquals(true, response.dataPath("pornhwaDbSeries", "isCached"))
        assertEquals("101", response.dataPath("pornhwaDbSeries", "details", "seriesId"))
    }

    @Test
    fun rateLimitedIsReported() {
        setKey(FakePornhwaDbServer.VALID_KEY)
        val manga = createLibraryManga("Moonlit Workshop")
        server.handler = { FakePornhwaDbServer.Reply(429, "{}", mapOf("Retry-After" to "30")) }

        val response = series(manga)

        response.assertNoErrors()
        assertEquals("RATE_LIMITED", response.dataPath("pornhwaDbSeries", "status"))
        assertNull(response.dataPath("pornhwaDbSeries", "details"))
    }

    @Test
    fun findSeriesListsSeriesSharingATitleAndLinkingPicksOne() {
        setKey(FakePornhwaDbServer.VALID_KEY)
        val manga = createLibraryManga("Twin Rivers")
        assertEquals("NO_MATCH", series(manga).dataPath("pornhwaDbSeries", "status"))

        val search =
            graphql(
                """
                query { searchPornhwaDbSeries(query: "Twin Rivers") { id title coverUrl creators } }
                """.trimIndent(),
            )
        search.assertNoErrors()
        val results = search.dataPath("searchPornhwaDbSeries") as List<*>
        assertEquals(listOf("105", "106"), results.map { (it as Map<*, *>)["id"] })
        assertEquals(listOf("Ada Stone", "Ben Marsh"), search.dataPath("searchPornhwaDbSeries", "0", "creators"))
        assertEquals("${server.baseUrl}/images/covers/105.svg", search.dataPath("searchPornhwaDbSeries", "0", "coverUrl"))

        val link =
            graphql(
                """
                mutation(${'$'}mangaId: Int!, ${'$'}seriesId: LongString!) {
                    linkPornhwaDbSeries(input: { mangaId: ${'$'}mangaId, seriesId: ${'$'}seriesId }) { $seriesFields }
                }
                """.trimIndent(),
                mapOf("mangaId" to manga, "seriesId" to "106"),
            )
        link.assertNoErrors()
        assertEquals("MATCHED", link.dataPath("linkPornhwaDbSeries", "status"))
        assertEquals("106", link.dataPath("linkPornhwaDbSeries", "details", "seriesId"))
        assertEquals(emptyList<Any>(), link.dataPath("linkPornhwaDbSeries", "details", "characters"))
        assertEquals("106", series(manga).dataPath("pornhwaDbSeries", "details", "seriesId"))
    }

    @Test
    fun removingTheMatchStopsMatchingByTitle() {
        setKey(FakePornhwaDbServer.VALID_KEY)
        val manga = createLibraryManga("Harbor Lights (Uncensored)")
        assertEquals("102", series(manga).dataPath("pornhwaDbSeries", "details", "seriesId"))

        val remove =
            graphql(
                """
                mutation(${'$'}mangaId: Int!) {
                    removePornhwaDbMatch(input: { mangaId: ${'$'}mangaId }) { status isCached details { seriesId } }
                }
                """.trimIndent(),
                mapOf("mangaId" to manga),
            )
        remove.assertNoErrors()
        assertEquals(mapOf("status" to "NO_MATCH", "isCached" to false, "details" to null), remove.dataPath("removePornhwaDbMatch"))

        server.requests.clear()
        assertEquals("NO_MATCH", series(manga, refresh = true).dataPath("pornhwaDbSeries", "status"))
        assertTrue(server.requests.isEmpty())
    }

    @Test
    fun searchFailuresAreErrorsNamingTheStatus() {
        val response = graphql("""query { searchPornhwaDbSeries(query: "Harbor") { id } }""")
        response.assertHasError()
        assertTrue(
            response.errors!!
                .first()
                .message
                .contains("NO_API_KEY"),
        )
    }
}
