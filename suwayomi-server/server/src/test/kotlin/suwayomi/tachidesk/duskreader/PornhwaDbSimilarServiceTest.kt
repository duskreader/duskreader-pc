/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

// Feature 8: similar series and how they are linked to the library, with a made-up PornhwaDB.

import kotlinx.coroutines.runBlocking
import org.jetbrains.exposed.v1.jdbc.deleteAll
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.insertAndGetId
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import org.junit.jupiter.api.AfterEach
import suwayomi.tachidesk.manga.model.table.MangaTable
import suwayomi.tachidesk.manga.model.table.MangaUserTable
import suwayomi.tachidesk.test.ApplicationTest
import suwayomi.tachidesk.test.clearTables
import suwayomi.tachidesk.test.createLibraryManga
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.seconds

class PornhwaDbSimilarServiceTest : ApplicationTest() {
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

    private class FakeSimilarApi : PornhwaDbSimilarApi {
        val calls = mutableListOf<Long>()
        var failure: Exception? = null

        private fun series(
            id: Long,
            title: String,
            sharedTags: Int = 1,
        ) = PornhwaDbSimilarSeriesData(id, title, null, listOf("Ada Stone"), sharedTags, false, false)

        override suspend fun getSimilarSeries(
            apiKey: String,
            seriesId: Long,
        ): List<PornhwaDbSimilarSeriesData> {
            calls += seriesId
            failure?.let { throw it }
            return listOf(
                series(seriesId, "Moonlit Workshop", 9),
                series(102, "Harbor Lights", 3),
                series(108, "Stone Bridge", 2),
                series(105, "Twin Rivers"),
                series(102, "Harbor Lights", 3),
                series(110, "Quiet Garden", 0),
            )
        }
    }

    private val api = FakeSimilarApi()
    private val keyStore = MemoryKeyStore()
    private val service = PornhwaDbSimilarService(api, keyStore)

    @AfterEach
    fun tearDown() {
        transaction { PornhwaDbMatchTable.deleteAll() }
        clearTables(MangaTable)
    }

    private fun similar(mangaId: Int) = runBlocking { service.similar(1, mangaId) }

    /** An entry that isn't in anyone's library. */
    private fun createManga(title: String): Int =
        transaction {
            MangaTable
                .insertAndGetId {
                    it[MangaTable.title] = title
                    it[MangaTable.url] = title
                    it[MangaTable.sourceReference] = 1
                }.value
        }

    private fun matched(
        title: String,
        seriesId: Long,
    ) = createLibraryManga(title).also { PornhwaDbMatchRepository.link(it, seriesId) }

    @Test
    fun withoutAKeyNothingIsAsked() {
        keyStore.key = null
        val manga = matched("Moonlit Workshop", 101)

        assertEquals(PornhwaDbSimilarState(PornhwaDbRequestStatus.NO_API_KEY), similar(manga))
        assertTrue(api.calls.isEmpty())
    }

    @Test
    fun anEntryThatIsntMatchedIsNoMatch() {
        val notOpened = createLibraryManga("Moonlit Workshop")
        val removed = matched("Twin Rivers", 105).also { PornhwaDbMatchRepository.removeMatch(it) }

        assertEquals(PornhwaDbRequestStatus.NO_MATCH, similar(notOpened).status)
        assertEquals(PornhwaDbRequestStatus.NO_MATCH, similar(removed).status)
        assertTrue(api.calls.isEmpty())
    }

    @Test
    fun anUnknownEntryIsAnError() {
        assertFailsWith<IllegalArgumentException> { similar(123_456) }
    }

    @Test
    fun theSeriesItselfAndRepeatsAreLeftOutInPornhwaDbsOrder() {
        val manga = matched("Moonlit Workshop", 101)

        val state = similar(manga)

        assertEquals(PornhwaDbRequestStatus.OK, state.status)
        assertEquals(listOf(102L, 108L, 105L, 110L), state.series.map { it.series.id })
        assertEquals(listOf(101L), api.calls)
    }

    @Test
    fun seriesAreLinkedToTheLibraryByMatchOrByTitle() {
        val moonlit = matched("Moonlit Workshop", 101)
        // matched with 102 under another title
        val harbor = matched("Lights on the Harbor", 102)
        // never opened, so not matched: found by its title without the bracketed note
        val stone = createLibraryManga("Stone Bridge (Official)")
        // the user removed its match, so its title doesn't count
        matched("Twin Rivers", 105).also { PornhwaDbMatchRepository.removeMatch(it) }
        // not in the library
        createManga("Quiet Garden")

        val links = similar(moonlit).series.associate { it.series.id to it.libraryMangaId }

        assertEquals(mapOf(102L to harbor, 108L to stone, 105L to null, 110L to null), links)
    }

    @Test
    fun anEntryTakenOutOfTheLibraryIsNotLinked() {
        val moonlit = matched("Moonlit Workshop", 101)
        val harbor = createManga("Harbor Lights")
        // user 1 has a row for it, but took it out of the library
        transaction {
            MangaUserTable.insert {
                it[MangaUserTable.manga] = harbor
                it[MangaUserTable.user] = 1
                it[MangaUserTable.inLibrary] = false
            }
        }

        assertEquals(null, similar(moonlit).series.first { it.series.id == 102L }.libraryMangaId)
    }

    @Test
    fun theLinksFindTheFirstEntryForASeries() {
        val links =
            PornhwaDbLibraryLinks(
                listOf(
                    PornhwaDbLibraryEntry(5, "Harbor Lights", 102, hasMatch = true),
                    PornhwaDbLibraryEntry(9, "Harbor Lights (Uncensored)", 102, hasMatch = true),
                    PornhwaDbLibraryEntry(11, "Stone Bridge", null, hasMatch = false),
                    PornhwaDbLibraryEntry(12, "STONE BRIDGE!", null, hasMatch = false),
                    PornhwaDbLibraryEntry(13, "Twin Rivers", null, hasMatch = true),
                ),
            )

        assertEquals(5, links.findMangaId(102, "Anything"))
        assertEquals(11, links.findMangaId(108, "Stone  Bridge"))
        assertEquals(null, links.findMangaId(105, "Twin Rivers"))
        assertEquals(null, links.findMangaId(107, "!!!"))
    }

    @Test
    fun failuresAreReportedByStatus() {
        val manga = matched("Moonlit Workshop", 101)
        val cases =
            mapOf(
                PornhwaDbException.Offline("down") to PornhwaDbRequestStatus.OFFLINE,
                PornhwaDbException.RateLimited(30.seconds) to PornhwaDbRequestStatus.RATE_LIMITED,
                PornhwaDbException.KeyRejected() to PornhwaDbRequestStatus.KEY_REJECTED,
                PornhwaDbException.NotFound() to PornhwaDbRequestStatus.NO_MATCH,
            )
        cases.forEach { (failure, status) ->
            api.failure = failure
            assertEquals(PornhwaDbSimilarState(status), similar(manga), failure.toString())
        }
    }

    @Test
    fun otherExceptionsAreNotTurnedIntoAStatus() {
        val manga = matched("Moonlit Workshop", 101)
        api.failure = IllegalStateException("a made-up bug")
        assertFailsWith<IllegalStateException> { similar(manga) }
    }
}
