/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

// Feature 9: ratings, favourites and reviews end to end, against the stand-in PornhwaDB inside the test JVM.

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

class PornhwaDbOpinionGraphQLTest : GraphQLTest() {
    private val server = FakePornhwaDbServer()
    private var previousBaseUrl: String? = null
    private val library get() = server.library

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

    /** A library entry, matched the way the series page matches it. */
    private fun openedEntry(title: String): Int {
        val manga = createLibraryManga(title)
        graphql(
            """query(${'$'}mangaId: Int!) { pornhwaDbSeries(mangaId: ${'$'}mangaId) { status } }""",
            mapOf("mangaId" to manga),
        ).assertNoErrors()
        return manga
    }

    private fun opinion(
        mangaId: Int,
        user: UserType = admin,
    ): Map<*, *> {
        val response =
            graphql(
                """
                query(${'$'}mangaId: Int!) {
                    pornhwaDbSeriesOpinion(mangaId: ${'$'}mangaId) {
                        status missingPermission isInLibrary libraryStatus rating isRatingPending isFavorite canChange
                    }
                }
                """.trimIndent(),
                mapOf("mangaId" to mangaId),
                user,
            )
        response.assertNoErrors()
        assertFalse(response.toString().contains(FakePornhwaDbServer.VALID_KEY))
        return response.dataPath("pornhwaDbSeriesOpinion") as Map<*, *>
    }

    private fun rate(
        mangaId: Int,
        rating: Double?,
        user: UserType = admin,
    ) = graphql(
        """
        mutation(${'$'}mangaId: Int!, ${'$'}rating: Float) {
            ratePornhwaDbSeries(input: { mangaId: ${'$'}mangaId, rating: ${'$'}rating }) {
                status missingPermission rating isRatingPending
            }
        }
        """.trimIndent(),
        mapOf("mangaId" to mangaId, "rating" to rating),
        user,
    )

    private fun setFavorite(
        mangaId: Int,
        isFavorite: Boolean,
    ) = graphql(
        """
        mutation(${'$'}mangaId: Int!, ${'$'}isFavorite: Boolean!) {
            setPornhwaDbSeriesFavorite(input: { mangaId: ${'$'}mangaId, isFavorite: ${'$'}isFavorite }) {
                status missingPermission isFavorite
            }
        }
        """.trimIndent(),
        mapOf("mangaId" to mangaId, "isFavorite" to isFavorite),
    ).also { it.assertNoErrors() }.dataPath("setPornhwaDbSeriesFavorite") as Map<*, *>

    private fun addToLibrary(
        mangaId: Int,
        status: String,
    ) = graphql(
        """
        mutation(${'$'}mangaId: Int!, ${'$'}status: PornhwaDbLibraryStatus!) {
            addPornhwaDbSeriesToLibrary(input: { mangaId: ${'$'}mangaId, status: ${'$'}status }) {
                status missingPermission libraryStatus
            }
        }
        """.trimIndent(),
        mapOf("mangaId" to mangaId, "status" to status),
    ).also { it.assertNoErrors() }.dataPath("addPornhwaDbSeriesToLibrary") as Map<*, *>

    private fun reviews(
        mangaId: Int,
        page: Int,
    ) = graphql(
        """
        query(${'$'}mangaId: Int!, ${'$'}page: Int) {
            pornhwaDbSeriesReviews(mangaId: ${'$'}mangaId, page: ${'$'}page) {
                status page hasMore reviews { id text userName userRating createdAt }
            }
        }
        """.trimIndent(),
        mapOf("mangaId" to mangaId, "page" to page),
    ).also { it.assertNoErrors() }.dataPath("pornhwaDbSeriesReviews") as Map<*, *>

    @Test
    fun theOpinionOfASeriesInTheLibraryIsRead() {
        setKey()
        val harbor = openedEntry("Harbor Lights")

        assertEquals(
            mapOf(
                "status" to "OK",
                "missingPermission" to null,
                "isInLibrary" to true,
                "libraryStatus" to "READING",
                "rating" to 4.0,
                "isRatingPending" to false,
                "isFavorite" to true,
                "canChange" to true,
            ),
            opinion(harbor),
        )
    }

    @Test
    fun aSeriesIsAddedToTheLibraryThenRatedAndMadeAFavourite() {
        setKey()
        val moonlit = openedEntry("Moonlit Workshop")
        assertEquals(false, opinion(moonlit)["isInLibrary"])

        assertEquals(
            mapOf("status" to "OK", "missingPermission" to null, "libraryStatus" to "PLAN_TO_READ"),
            addToLibrary(moonlit, "PLAN_TO_READ"),
        )
        assertEquals("plan_to_read", library.statuses[101])
        assertEquals(true, library.privacy[101], "added privately")

        val rated = rate(moonlit, 4.5)
        rated.assertNoErrors()
        assertEquals(
            mapOf("status" to "OK", "missingPermission" to null, "rating" to 4.5, "isRatingPending" to false),
            rated.dataPath("ratePornhwaDbSeries"),
        )
        assertEquals(mapOf("status" to "OK", "missingPermission" to null, "isFavorite" to true), setFavorite(moonlit, true))

        val after = opinion(moonlit)
        assertEquals(
            listOf(true, "PLAN_TO_READ", 4.5, true),
            listOf(after["isInLibrary"], after["libraryStatus"], after["rating"], after["isFavorite"]),
        )
    }

    @Test
    fun aModeratedRatingIsPendingAndARatingCanBeRemoved() {
        setKey()
        val harbor = openedEntry("Harbor Lights")
        library.moderateRatings = true

        assertEquals(true, rate(harbor, 2.5).dataPath("ratePornhwaDbSeries", "isRatingPending"))
        assertEquals(listOf(2.5, true), opinion(harbor).let { listOf(it["rating"], it["isRatingPending"]) })

        val removed = rate(harbor, null)
        removed.assertNoErrors()
        assertNull(removed.dataPath("ratePornhwaDbSeries", "rating"))
        assertNull(opinion(harbor)["rating"])
    }

    @Test
    fun aRatingThatIsntAHalfStarIsAnError() {
        setKey()
        val harbor = openedEntry("Harbor Lights")
        rate(harbor, 3.3).assertHasError()
        assertEquals(4.0, library.ratings[102])
    }

    @Test
    fun aKeyWithOnlyCatalogueAccessStillShowsEverythingElse() {
        setKey()
        library.scopes = setOf(FakePornhwaDbLibrary.CATALOGUE)
        val harbor = openedEntry("Harbor Lights")

        val opinion = opinion(harbor)
        assertEquals("PERMISSION_MISSING", opinion["status"])
        assertEquals("library:read", opinion["missingPermission"])
        assertEquals("OK", reviews(openedEntry("Moonlit Workshop"), 1)["status"], "reviews need only the catalogue")
        assertEquals("MATCHED", graphql("""query { pornhwaDbSeries(mangaId: $harbor) { status } }""").dataPath("pornhwaDbSeries", "status"))
    }

    @Test
    fun aKeyThatMayOnlyReadCantChange() {
        setKey()
        library.scopes = setOf(FakePornhwaDbLibrary.CATALOGUE, FakePornhwaDbLibrary.LIBRARY_READ)
        val harbor = openedEntry("Harbor Lights")

        assertEquals("OK", opinion(harbor)["status"])
        assertEquals(
            mapOf("status" to "PERMISSION_MISSING", "missingPermission" to "library:write", "isFavorite" to null),
            setFavorite(harbor, false),
        )
        assertTrue(102L in library.favorites)
    }

    @Test
    fun aNewAccountCantRateYet() {
        setKey()
        library.canRate = false
        val harbor = openedEntry("Harbor Lights")

        assertEquals("NOT_ALLOWED", rate(harbor, 1.0).dataPath("ratePornhwaDbSeries", "status"))
        assertEquals(4.0, library.ratings[102])
    }

    @Test
    fun onlyUsersWhoManageSettingsCanChangeTheOpinion() {
        setKey()
        val harbor = openedEntry("Harbor Lights")
        val reader = UserType.User(createTestUser("opinion-reader"), emptyList())

        assertEquals(false, opinion(harbor, reader)["canChange"])
        assertEquals("OK", opinion(harbor, reader)["status"], "reading is allowed")
        rate(harbor, 1.0, reader).assertHasError()
        assertEquals(4.0, library.ratings[102])
    }

    @Test
    fun reviewsArePagedNewestFirst() {
        setKey()
        val moonlit = openedEntry("Moonlit Workshop")

        val first = reviews(moonlit, 1)
        assertEquals(listOf("OK", 1, true), listOf(first["status"], first["page"], first["hasMore"]))
        val firstReviews = first["reviews"] as List<*>
        assertEquals(20, firstReviews.size)
        assertEquals(
            mapOf(
                "id" to "3045",
                "text" to "Made-up review number 45 about the clocks.",
                "userName" to "Reader 45",
                // every third review is unrated
                "userRating" to null,
                "createdAt" to "2026-02-15T10:00:00Z",
            ),
            firstReviews.first(),
        )
        assertNull((firstReviews.first { (it as Map<*, *>)["id"] == "3042" } as Map<*, *>)["userName"], "an anonymous review")
        assertEquals(2.5, (firstReviews[1] as Map<*, *>)["userRating"], "the rating of review 44")

        val last = reviews(moonlit, 3)
        assertEquals(5, (last["reviews"] as List<*>).size)
        assertEquals(false, last["hasMore"])

        assertEquals(emptyList<Any>(), reviews(openedEntry("Harbor Lights"), 1)["reviews"])
    }

    @Test
    fun offlineAndRateLimitedAreReported() {
        setKey()
        val harbor = openedEntry("Harbor Lights")

        server.handler = { FakePornhwaDbServer.Reply(503, "{}") }
        assertEquals("OFFLINE", opinion(harbor)["status"])
        assertEquals("OFFLINE", reviews(harbor, 1)["status"])

        server.handler = { FakePornhwaDbServer.Reply(429, "{}", mapOf("Retry-After" to "30")) }
        assertEquals("RATE_LIMITED", setFavorite(harbor, false)["status"])
        assertEquals("RATE_LIMITED", opinion(harbor)["status"])
        assertTrue(102L in library.favorites)
    }

    @Test
    fun withoutAKeyNothingIsAsked() {
        val harbor = createLibraryManga("Harbor Lights")
        assertEquals("NO_API_KEY", opinion(harbor)["status"])
        assertEquals("NO_API_KEY", reviews(harbor, 1)["status"])
        assertTrue(server.requests.isEmpty())
    }
}
