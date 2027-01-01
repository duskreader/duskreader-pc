/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.jdbc.deleteAll
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import org.jetbrains.exposed.v1.jdbc.update
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import suwayomi.tachidesk.manga.model.table.ChapterTable
import suwayomi.tachidesk.manga.model.table.ChapterUserTable
import suwayomi.tachidesk.manga.model.table.MangaTable
import suwayomi.tachidesk.server.user.UserType
import suwayomi.tachidesk.test.GraphQLTest
import suwayomi.tachidesk.test.clearTables
import suwayomi.tachidesk.test.createChapters
import suwayomi.tachidesk.test.createLibraryManga
import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** Reading statistics through the GraphQL API, with made-up entries, read states and PornhwaDB details. */
class DuskreaderStatisticsGraphQLTest : GraphQLTest() {
    private val monthStart = Instant.parse("2026-05-01T00:00:00Z").epochSecond
    private val yearStart = Instant.parse("2026-01-01T00:00:00Z").epochSecond
    private val inMay = Instant.parse("2026-05-09T20:00:00Z").epochSecond
    private val inFebruary = Instant.parse("2026-02-14T08:00:00Z").epochSecond

    private var moonlit = 0
    private var harbor = 0

    @BeforeEach
    fun createEntries() {
        // read chapters left by other test classes would change the counts
        clearTables(ChapterTable, MangaTable)
        moonlit = createLibraryManga("Moonlit Workshop")
        createChapters(moonlit, 5, read = false)
        harbor = createLibraryManga("Harbor Lights")
        createChapters(harbor, 2, read = false)
        transaction {
            // chapter numbers 1 to 5 (Suwayomi's default is -1, "unknown")
            listOf(moonlit, harbor).forEach { mangaId ->
                chapterIds(mangaId).forEachIndexed { index, id ->
                    ChapterTable.update({ ChapterTable.id eq id }) { it[chapter_number] = (index + 1).toFloat() }
                }
            }
            MangaTable.update({ MangaTable.id eq moonlit }) {
                it[genre] = "Drama, Slice of Life"
                it[artist] = "Owen Hart"
                it[author] = "Lena Brook"
            }
            // no artist: the author counts instead
            MangaTable.update({ MangaTable.id eq harbor }) {
                it[genre] = "drama, Mystery"
                it[author] = "Cora Wells"
            }
        }
        PornhwaDbMatchRepository.saveDetails(
            moonlit,
            PornhwaDbDetails(
                seriesId = 101,
                slug = "moonlit-workshop",
                title = "Moonlit Workshop",
                characters =
                    listOf(
                        PornhwaDbCharacterData(1001, "Mira Vale", image = "https://example.invalid/1001.png"),
                        PornhwaDbCharacterData(1002, "Tobin Ash"),
                        PornhwaDbCharacterData(1003, "Elda Finch"),
                    ),
                scenes =
                    listOf(
                        PornhwaDbSceneData(2001, 1.0, null, "A quiet talk", listOf("drama"), listOf(1001, 1002)),
                        PornhwaDbSceneData(2002, 3.0, 5.0, "The storm", listOf("storm"), listOf(1001, 1003)),
                    ),
            ),
            System.currentTimeMillis(),
        )
    }

    @AfterEach
    fun cleanUp() {
        transaction { PornhwaDbMatchTable.deleteAll() }
        clearTables(ChapterTable, MangaTable)
    }

    private fun chapterIds(mangaId: Int): List<Int> =
        ChapterTable
            .select(ChapterTable.id)
            .where { ChapterTable.manga eq mangaId }
            .orderBy(ChapterTable.sourceOrder)
            .map { it[ChapterTable.id].value }

    /** Marks chapter [number] of [mangaId] as read by [userId], last opened at [readAt] (0: only marked as read). */
    private fun read(
        mangaId: Int,
        number: Int,
        readAt: Long,
        userId: Int = 1,
    ) {
        transaction {
            val chapterId = chapterIds(mangaId)[number - 1]
            val updated =
                ChapterUserTable.update({ (ChapterUserTable.chapter eq chapterId) and (ChapterUserTable.user eq userId) }) {
                    it[isRead] = true
                    it[lastReadAt] = readAt
                }
            if (updated == 0) {
                ChapterUserTable.insert {
                    it[chapter] = chapterId
                    it[user] = userId
                    it[isRead] = true
                    it[lastReadAt] = readAt
                }
            }
        }
    }

    private fun statistics(
        user: UserType = admin,
        monthStart: Long = this.monthStart,
        yearStart: Long = this.yearStart,
    ): Map<*, *> {
        val highlights =
            "chapterCount tags { name chapterCount } artists { name chapterCount } " +
                "characters { mangaId mangaTitle characterId name image chapterCount }"
        val response =
            graphql(
                """
                query(${'$'}month: LongString!, ${'$'}year: LongString!) {
                    duskreaderReadingStatistics(monthStart: ${'$'}month, yearStart: ${'$'}year) {
                        month { $highlights } year { $highlights } allTime { $highlights }
                    }
                }
                """.trimIndent(),
                mapOf("month" to monthStart.toString(), "year" to yearStart.toString()),
                user = user,
            )
        response.assertNoErrors()
        return response.dataPath("duskreaderReadingStatistics") as Map<*, *>
    }

    private fun Map<*, *>.period(name: String) = this[name] as Map<*, *>

    private fun Map<*, *>.named(list: String) = (this[list] as List<*>).map { (it as Map<*, *>)["name"] to it["chapterCount"] }

    @Test
    fun nothingReadGivesEmptyStatistics() {
        val statistics = statistics()
        listOf("month", "year", "allTime").forEach { name ->
            val period = statistics.period(name)
            assertEquals(0, period["chapterCount"], name)
            assertTrue((period["tags"] as List<*>).isEmpty(), name)
            assertTrue((period["characters"] as List<*>).isEmpty(), name)
        }
    }

    @Test
    fun chaptersCountInThePeriodTheyWereLastReadIn() {
        read(moonlit, 1, inMay)
        read(moonlit, 2, inFebruary)
        // marked as read without opening it: Suwayomi keeps no time, so it counts for all time only
        read(moonlit, 3, 0)

        val statistics = statistics()
        assertEquals(1, statistics.period("month")["chapterCount"])
        assertEquals(2, statistics.period("year")["chapterCount"])
        assertEquals(3, statistics.period("allTime")["chapterCount"])
    }

    @Test
    fun tagsAndArtistsComeFromTheSourcesDetails() {
        read(moonlit, 1, inMay)
        read(moonlit, 2, inMay)
        read(harbor, 1, inMay)

        val month = statistics().period("month")
        // "drama" of the second entry is the same tag; the spelling first seen is kept on a tie
        assertEquals(listOf("Drama" to 3, "Slice of Life" to 2, "Mystery" to 1), month.named("tags"))
        assertEquals(listOf("Owen Hart" to 2, "Cora Wells" to 1), month.named("artists"))
    }

    @Test
    fun charactersCountForTheReadChaptersTheyHaveASceneIn() {
        read(moonlit, 1, inMay)
        read(moonlit, 3, inMay)
        read(moonlit, 4, inFebruary)
        // no details stored for this entry, so no characters
        read(harbor, 1, inMay)

        val statistics = statistics()

        @Suppress("UNCHECKED_CAST")
        val allTime = statistics.period("allTime")["characters"] as List<Map<String, Any?>>
        assertEquals(
            listOf("Mira Vale" to 3, "Elda Finch" to 2, "Tobin Ash" to 1),
            allTime.map { it["name"] to it["chapterCount"] },
        )
        assertEquals(
            mapOf(
                "mangaId" to moonlit,
                "mangaTitle" to "Moonlit Workshop",
                "characterId" to "1001",
                "name" to "Mira Vale",
                "image" to "https://example.invalid/1001.png",
                "chapterCount" to 3,
            ),
            allTime.first(),
        )
        assertEquals(
            listOf("Mira Vale" to 2, "Elda Finch" to 1, "Tobin Ash" to 1),
            statistics.period("month").named("characters"),
        )
    }

    @Test
    fun eachUserHasTheirOwnStatistics() {
        val otherId = createTestUser("reader-${System.nanoTime()}")
        val other = UserType.User(otherId, emptyList())
        read(moonlit, 1, inMay)
        read(harbor, 1, inMay, userId = otherId)
        read(harbor, 2, inMay, userId = otherId)

        assertEquals(1, statistics().period("allTime")["chapterCount"])
        val theirs = statistics(other).period("allTime")
        assertEquals(2, theirs["chapterCount"])
        assertEquals(listOf("Cora Wells" to 2), theirs.named("artists"))
    }

    @Test
    fun readingInTheReaderCountsForThisMonth() {
        // Suwayomi sets the last read time when the reader saves the page
        val chapterId = transaction { chapterIds(harbor).first() }
        graphql(
            """
            mutation(${'$'}id: Int!) {
                updateChapter(input: { id: ${'$'}id, patch: { isRead: true, lastPageRead: 1 } }) { clientMutationId }
            }
            """.trimIndent(),
            mapOf("id" to chapterId),
        ).assertNoErrors()

        val now = Instant.now().epochSecond
        val statistics = statistics(monthStart = now - 60, yearStart = now - 60)
        assertEquals(1, statistics.period("month")["chapterCount"])
        assertEquals(listOf("Cora Wells" to 1), statistics.period("month").named("artists"))
    }
}
