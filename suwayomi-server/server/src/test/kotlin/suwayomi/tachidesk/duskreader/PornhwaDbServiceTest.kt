/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

import kotlinx.coroutines.runBlocking
import org.jetbrains.exposed.v1.jdbc.deleteAll
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import suwayomi.tachidesk.manga.model.table.MangaTable
import suwayomi.tachidesk.test.ApplicationTest
import suwayomi.tachidesk.test.clearTables
import suwayomi.tachidesk.test.createLibraryManga
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.seconds

class PornhwaDbServiceTest : ApplicationTest() {
    private class MemoryKeyStore : PornhwaDbKeyStore {
        var key: String? = null

        override fun get() = key

        override fun set(apiKey: String) {
            key = apiKey
        }

        override fun remove() {
            key = null
        }
    }

    /** A made-up PornhwaDB that counts its calls and can be made to fail. */
    private class FakeApi : PornhwaDbApi {
        val calls = mutableListOf<String>()
        var failure: PornhwaDbException? = null
        var galleryFailure: PornhwaDbException? = null
        val acceptedKey = "good-key"

        private val series =
            mapOf(
                101L to ("Moonlit Workshop" to listOf("The Workshop at Moonrise")),
                102L to ("Harbor Lights" to listOf("Lights on the Harbor")),
                105L to ("Twin Rivers" to emptyList()),
                106L to ("Twin Rivers" to emptyList()),
                108L to ("Evening Stones" to listOf("Bridge of Evening Stones")),
            )

        private fun call(name: String) {
            calls += name
            failure?.let { throw it }
        }

        override suspend fun checkApiKey(apiKey: String) {
            call("check")
            if (apiKey != acceptedKey) throw PornhwaDbException.KeyRejected()
        }

        override suspend fun search(
            apiKey: String,
            query: String,
        ): List<PornhwaDbSearchResult> {
            call("search:$query")
            return series
                .filter { (_, value) -> (value.second + value.first).any { it.contains(query, ignoreCase = true) } }
                .map { (id, value) -> PornhwaDbSearchResult(id, value.first, null, listOf("Ada Stone")) }
        }

        override suspend fun getAlternativeTitles(
            apiKey: String,
            seriesId: Long,
        ): List<String> {
            call("alternatives:$seriesId")
            return series.getValue(seriesId).second
        }

        override suspend fun getDetails(
            apiKey: String,
            seriesId: Long,
        ): PornhwaDbDetails {
            call("details:$seriesId")
            val title = series[seriesId]?.first ?: throw PornhwaDbException.NotFound()
            return PornhwaDbDetails(
                seriesId = seriesId,
                slug = title.lowercase().replace(' ', '-'),
                title = title,
                characters = listOf(PornhwaDbCharacterData(1001, "Mira Vale", null, "Main", "A carpenter.")),
                scenes = listOf(PornhwaDbSceneData(2001, 1.0, null, "A quiet talk in the library", listOf("drama"), listOf(1001))),
            )
        }

        override suspend fun hasGallery(
            apiKey: String,
            seriesId: Long,
            title: String,
        ): Boolean {
            call("gallery:$seriesId")
            galleryFailure?.let { throw it }
            return seriesId == 101L
        }
    }

    private val api = FakeApi()
    private val keyStore = MemoryKeyStore()
    private var now = 1_700_000_000_000L
    private val service = PornhwaDbService(api, keyStore, now = { now })

    @BeforeEach
    fun setUp() {
        keyStore.key = "good-key"
    }

    @AfterEach
    fun tearDown() {
        transaction { PornhwaDbMatchTable.deleteAll() }
        clearTables(MangaTable)
    }

    private fun series(
        mangaId: Int,
        refresh: Boolean = false,
    ) = runBlocking { service.series(mangaId, refresh) }

    @Test
    fun withoutAKeyNothingIsAsked() {
        keyStore.key = null
        val manga = createLibraryManga("Moonlit Workshop")

        assertEquals(PornhwaDbSeriesState(PornhwaDbSeriesStatus.NO_API_KEY), series(manga))
        assertTrue(api.calls.isEmpty())
    }

    @Test
    fun anEntryIsMatchedByItsTitleAndTheDetailsAreStored() {
        val manga = createLibraryManga("Harbor Lights (Uncensored)")

        val state = series(manga)

        assertEquals(PornhwaDbSeriesStatus.MATCHED, state.status)
        assertEquals(102L, state.details?.seriesId)
        assertFalse(state.isCached)
        assertEquals(now, state.fetchedAt)
        assertEquals(listOf("search:Harbor Lights", "details:102", "gallery:102"), api.calls)
        assertEquals(102L, PornhwaDbMatchRepository.get(manga)?.seriesId)
    }

    @Test
    fun storedDetailsAreUsedForAWeek() {
        val manga = createLibraryManga("Moonlit Workshop")
        series(manga)
        api.calls.clear()

        now += 6.days.inWholeMilliseconds
        val cached = series(manga)
        assertEquals(PornhwaDbSeriesStatus.MATCHED, cached.status)
        assertEquals(101L, cached.details?.seriesId)
        assertTrue(api.calls.isEmpty())

        now += 2.days.inWholeMilliseconds
        assertEquals(PornhwaDbSeriesStatus.MATCHED, series(manga).status)
        assertEquals(listOf("details:101", "gallery:101"), api.calls, "old details are fetched again, without matching again")
    }

    @Test
    fun theGalleryIsAskedForAgainOnlyWhileItIsUnknown() {
        val manga = createLibraryManga("Moonlit Workshop")
        api.galleryFailure = PornhwaDbException.Offline("down")
        val withoutAnswer = series(manga)
        assertEquals(PornhwaDbSeriesStatus.MATCHED, withoutAnswer.status)
        assertNull(withoutAnswer.details?.hasGallery)

        api.galleryFailure = null
        api.calls.clear()
        assertEquals(true, series(manga).details?.hasGallery)
        assertEquals(true, series(manga).details?.hasGallery)
        assertEquals(listOf("gallery:101"), api.calls)
    }

    @Test
    fun refreshFetchesTheDetailsAgain() {
        val manga = createLibraryManga("Moonlit Workshop")
        series(manga)
        api.calls.clear()

        assertEquals(PornhwaDbSeriesStatus.MATCHED, series(manga, refresh = true).status)
        assertEquals(listOf("details:101", "gallery:101"), api.calls)
    }

    @Test
    fun seriesSharingATitleAreNoMatch() {
        val manga = createLibraryManga("Twin Rivers")

        assertEquals(PornhwaDbSeriesState(PornhwaDbSeriesStatus.NO_MATCH), series(manga))
        assertNull(PornhwaDbMatchRepository.get(manga))
    }

    @Test
    fun anUnknownTitleIsNoMatch() {
        val manga = createLibraryManga("Unknown Title")
        assertEquals(PornhwaDbSeriesStatus.NO_MATCH, series(manga).status)
    }

    @Test
    fun anEntryCanMatchAnAlternativeTitle() {
        val manga = createLibraryManga("Bridge of Evening Stones")

        val state = series(manga)

        assertEquals(PornhwaDbSeriesStatus.MATCHED, state.status)
        assertEquals(108L, state.details?.seriesId)
        assertTrue("alternatives:108" in api.calls)
    }

    @Test
    fun offlineShowsTheStoredCopy() {
        val manga = createLibraryManga("Moonlit Workshop")
        series(manga)
        val fetchedAt = now

        now += 8.days.inWholeMilliseconds
        api.failure = PornhwaDbException.Offline("down")
        val state = series(manga)

        assertEquals(PornhwaDbSeriesStatus.OFFLINE, state.status)
        assertEquals(101L, state.details?.seriesId)
        assertTrue(state.isCached)
        assertEquals(fetchedAt, state.fetchedAt)
    }

    @Test
    fun offlineWithNothingStoredHasNoDetails() {
        val manga = createLibraryManga("Moonlit Workshop")
        api.failure = PornhwaDbException.Offline("down")

        val state = series(manga)

        assertEquals(PornhwaDbSeriesStatus.OFFLINE, state.status)
        assertNull(state.details)
        assertFalse(state.isCached)
    }

    @Test
    fun rateLimitedShowsTheStoredCopy() {
        val manga = createLibraryManga("Moonlit Workshop")
        series(manga)

        api.failure = PornhwaDbException.RateLimited(30.seconds)
        val state = series(manga, refresh = true)

        assertEquals(PornhwaDbSeriesStatus.RATE_LIMITED, state.status)
        assertNotNull(state.details)
        assertTrue(state.isCached)
    }

    @Test
    fun aRejectedKeyShowsNoDetails() {
        val manga = createLibraryManga("Moonlit Workshop")
        series(manga)

        api.failure = PornhwaDbException.KeyRejected()
        val state = series(manga, refresh = true)

        assertEquals(PornhwaDbSeriesStatus.KEY_REJECTED, state.status)
        assertNull(state.details)
    }

    @Test
    fun aRemovedMatchIsNotMatchedAgain() {
        val manga = createLibraryManga("Moonlit Workshop")
        series(manga)

        assertEquals(PornhwaDbSeriesStatus.NO_MATCH, service.removeMatch(manga).status)
        api.calls.clear()

        assertEquals(PornhwaDbSeriesState(PornhwaDbSeriesStatus.NO_MATCH), series(manga, refresh = true))
        assertTrue(api.calls.isEmpty())
    }

    @Test
    fun linkingStoresThePickedSeries() {
        val manga = createLibraryManga("Twin Rivers")

        val state = runBlocking { service.link(manga, 106) }

        assertEquals(PornhwaDbSeriesStatus.MATCHED, state.status)
        assertEquals(106L, state.details?.seriesId)
        api.calls.clear()
        assertEquals(106L, series(manga).details?.seriesId)
        assertTrue(api.calls.isEmpty())
    }

    @Test
    fun linkingAfterRemovingTheMatchWorks() {
        val manga = createLibraryManga("Moonlit Workshop")
        service.removeMatch(manga)

        assertEquals(PornhwaDbSeriesStatus.MATCHED, runBlocking { service.link(manga, 101) }.status)
        assertEquals(PornhwaDbSeriesStatus.MATCHED, series(manga).status)
    }

    @Test
    fun linkingAnotherSeriesWhileOfflineDropsTheOldDetails() {
        val manga = createLibraryManga("Twin Rivers")
        runBlocking { service.link(manga, 105) }

        api.failure = PornhwaDbException.Offline("down")
        val state = runBlocking { service.link(manga, 106) }

        assertEquals(PornhwaDbSeriesStatus.OFFLINE, state.status)
        assertNull(state.details, "the stored details are of another series")
        assertEquals(106L, PornhwaDbMatchRepository.get(manga)?.seriesId)

        api.failure = null
        assertEquals(106L, series(manga).details?.seriesId)
    }

    @Test
    fun linkingAnUnknownSeriesIsNoMatch() {
        val manga = createLibraryManga("Moonlit Workshop")
        assertEquals(PornhwaDbSeriesStatus.NO_MATCH, runBlocking { service.link(manga, 999) }.status)
    }

    @Test
    fun linkingWithoutAKeyIsNotPossible() {
        keyStore.key = null
        val manga = createLibraryManga("Moonlit Workshop")
        assertEquals(PornhwaDbSeriesStatus.NO_API_KEY, runBlocking { service.link(manga, 101) }.status)
        assertNull(PornhwaDbMatchRepository.get(manga))
    }

    @Test
    fun anUnknownMangaIsAnError() {
        assertFailsWith<IllegalArgumentException> { series(Int.MAX_VALUE) }
    }

    @Test
    fun deletingTheMangaDeletesItsMatch() {
        val manga = createLibraryManga("Moonlit Workshop")
        series(manga)

        clearTables(MangaTable)

        assertNull(PornhwaDbMatchRepository.get(manga))
    }

    @Test
    fun aGoodKeyIsSaved() {
        keyStore.key = null
        assertEquals(SetPornhwaDbApiKeyResult.CONNECTED, runBlocking { service.setApiKey("  good-key\n") })
        assertEquals("good-key", keyStore.key)
        assertTrue(service.hasApiKey())
    }

    @Test
    fun aRejectedKeyIsNotSaved() {
        assertEquals(SetPornhwaDbApiKeyResult.REJECTED, runBlocking { service.setApiKey("bad-key") })
        assertEquals("good-key", keyStore.key, "the previous key stays")
    }

    @Test
    fun aKeyThatCantBeCheckedIsSaved() {
        api.failure = PornhwaDbException.Offline("down")
        assertEquals(SetPornhwaDbApiKeyResult.UNCHECKED, runBlocking { service.setApiKey("new-key") })
        assertEquals("new-key", keyStore.key)

        api.failure = PornhwaDbException.RateLimited(30.seconds)
        assertEquals(SetPornhwaDbApiKeyResult.UNCHECKED, runBlocking { service.setApiKey("newer-key") })
        assertEquals("newer-key", keyStore.key)
    }

    @Test
    fun aBlankKeyRemovesIt() {
        assertEquals(SetPornhwaDbApiKeyResult.REMOVED, runBlocking { service.setApiKey("  ") })
        assertNull(keyStore.key)
        assertFalse(service.hasApiKey())
        assertTrue(api.calls.isEmpty())
    }

    @Test
    fun changingTheKeyKeepsMatches() {
        val manga = createLibraryManga("Twin Rivers")
        runBlocking { service.link(manga, 105) }

        runBlocking { service.setApiKey("good-key") }
        runBlocking { service.setApiKey("") }
        runBlocking { service.setApiKey("good-key") }

        assertEquals(105L, series(manga).details?.seriesId)
    }

    @Test
    fun searchTriesPartsOfTheTitleAndSortsByWordsInCommon() {
        val results = runBlocking { service.search("Moonlit Rivers") }

        // The whole title isn't found, so the longest word is searched next
        assertEquals(
            listOf("search:Moonlit Rivers", "search:Moonlit"),
            api.calls.take(2),
        )
        assertEquals(listOf(101L), results.map { it.id })
    }

    @Test
    fun searchListsSeriesSharingATitle() {
        val results = runBlocking { service.search("Twin Rivers [Official]") }
        assertEquals(listOf(105L, 106L), results.map { it.id })
        assertEquals(listOf("search:Twin Rivers"), api.calls)
    }

    @Test
    fun searchFailuresGiveTheStatus() {
        api.failure = PornhwaDbException.Offline("down")
        val offline = assertFailsWith<PornhwaDbRequestException> { runBlocking { service.search("Harbor") } }
        assertEquals(PornhwaDbSeriesStatus.OFFLINE, offline.status)
        assertEquals("OFFLINE", offline.message)

        keyStore.key = null
        val noKey = assertFailsWith<PornhwaDbRequestException> { runBlocking { service.search("Harbor") } }
        assertEquals(PornhwaDbSeriesStatus.NO_API_KEY, noKey.status)
    }
}
