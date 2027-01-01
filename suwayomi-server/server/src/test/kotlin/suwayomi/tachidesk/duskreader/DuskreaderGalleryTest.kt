/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.jdbc.deleteAll
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import org.jetbrains.exposed.v1.jdbc.update
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import suwayomi.tachidesk.duskreader.saved.DuskreaderChapterImageTable
import suwayomi.tachidesk.duskreader.saved.ImageStore
import suwayomi.tachidesk.duskreader.saved.MemoryRepository
import suwayomi.tachidesk.manga.model.table.ChapterTable
import suwayomi.tachidesk.manga.model.table.MangaTable
import suwayomi.tachidesk.server.user.UserType
import suwayomi.tachidesk.test.GraphQLTest
import suwayomi.tachidesk.test.clearTables
import suwayomi.tachidesk.test.createChapters
import suwayomi.tachidesk.test.createLibraryManga
import java.io.File
import java.nio.file.Files
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** The gallery: all of a user's images across entries, with made-up entries and tiny generated images. */
class DuskreaderGalleryTest : GraphQLTest() {
    private var moonlit = 0
    private var harbor = 0
    private lateinit var imageDir: File

    // the smallest PNG header the store recognises; the content doesn't matter to it
    private val png = byteArrayOf(0x89.toByte(), 'P'.code.toByte(), 'N'.code.toByte(), 'G'.code.toByte(), 13, 10, 26, 10, 0, 0)

    @BeforeEach
    fun createEntries() {
        imageDir = Files.createTempDirectory("duskreader-gallery").toFile()
        ImageStore.directoryOverride = imageDir
        moonlit = createLibraryManga("Moonlit Workshop")
        createChapters(moonlit, 4, read = false)
        // chapter numbers 1, 2, 7.1 (a 32-bit float in Suwayomi) and 2 again, as from a second scanlator
        setChapterNumbers(moonlit, listOf(1f, 2f, 7.1f, 2f))
        harbor = createLibraryManga("Harbor Lights")
        createChapters(harbor, 2, read = true)
        setChapterNumbers(harbor, listOf(1f, 2f))
        // an entry without images is not in the gallery
        createLibraryManga("Quiet Garden")
    }

    @AfterEach
    fun cleanUp() {
        transaction { DuskreaderChapterImageTable.deleteAll() }
        clearTables(ChapterTable, MangaTable)
        ImageStore.directoryOverride = null
        imageDir.deleteRecursively()
    }

    private fun setChapterNumbers(
        mangaId: Int,
        numbers: List<Float>,
    ) {
        transaction {
            ChapterTable
                .select(ChapterTable.id)
                .where { ChapterTable.manga eq mangaId }
                .orderBy(ChapterTable.sourceOrder)
                .map { it[ChapterTable.id].value }
                .forEachIndexed { index, id ->
                    ChapterTable.update({ ChapterTable.id eq id }) { it[chapter_number] = numbers[index] }
                }
        }
    }

    private fun gallery(user: UserType = admin): List<Map<*, *>> {
        val response =
            graphql(
                """
                {
                    duskreaderGallery {
                        mangaId
                        title
                        thumbnailUrl
                        chapters { id chapterNumber sourceOrder isRead }
                        images { id mangaId chapterNumber url page pageOffset }
                    }
                }
                """.trimIndent(),
                user = user,
            )
        response.assertNoErrors()
        @Suppress("UNCHECKED_CAST")
        return response.dataPath("duskreaderGallery") as List<Map<*, *>>
    }

    private fun List<Map<*, *>>.titles() = map { it["title"] }

    private fun Map<*, *>.imageIds() = (this["images"] as List<*>).map { (it as Map<*, *>)["id"] }

    @Test
    fun theSeriesWithTheNewestImageComeFirstAndImagesAreNewestFirst() {
        val first = MemoryRepository.addImage(1, moonlit, 1.0, png, page = 0, pageOffset = 0.25)
        val second = MemoryRepository.addImage(1, harbor, 2.0, png)
        val third = MemoryRepository.addImage(1, moonlit, 7.1, png, page = 1)

        var series = gallery()
        assertEquals(listOf("Moonlit Workshop", "Harbor Lights"), series.titles())
        assertEquals(listOf(third.id, first.id), series[0].imageIds())
        assertEquals(listOf(second.id), series[1].imageIds())
        val image = (series[0]["images"] as List<*>).last() as Map<*, *>
        assertEquals(listOf(0, 0.25, "/api/v1/duskreader/images/${first.id}"), listOf(image["page"], image["pageOffset"], image["url"]))

        // a newer image moves its series to the front
        MemoryRepository.addImage(1, harbor, 1.0, png)
        series = gallery()
        assertEquals(listOf("Harbor Lights", "Moonlit Workshop"), series.titles())
    }

    @Test
    fun onlyTheChaptersWithAnImageAreListedByNumberThenSourceOrder() {
        MemoryRepository.addImage(1, moonlit, 2.0, png)
        MemoryRepository.addImage(1, moonlit, 7.1, png)
        // no chapter has this number any more; the web says so when it is opened
        MemoryRepository.addImage(1, moonlit, 30.0, png)

        val chapters = gallery().single()["chapters"] as List<*>
        assertEquals(
            listOf(2.0 to 2, 2.0 to 4, 7.1 to 3),
            chapters.map { (it as Map<*, *>).let { chapter -> chapter["chapterNumber"] to chapter["sourceOrder"] } },
        )
        assertTrue(chapters.all { (it as Map<*, *>)["isRead"] == false })
    }

    @Test
    fun eachUserSeesOnlyTheirOwnImages() {
        val otherId = createTestUser("other-${System.nanoTime()}")
        val other = UserType.User(otherId, emptyList())
        MemoryRepository.addImage(1, moonlit, 1.0, png)
        MemoryRepository.addImage(otherId, harbor, 1.0, png)

        assertEquals(listOf("Moonlit Workshop"), gallery().titles())
        assertEquals(listOf("Harbor Lights"), gallery(other).titles())
    }

    @Test
    fun anEmptyGalleryIsAnEmptyList() {
        assertEquals(emptyList<Map<*, *>>(), gallery())
    }

    @Test
    fun deletingTheLastImageOfASeriesTakesItOutOfTheGallery() {
        val image = MemoryRepository.addImage(1, harbor, 1.0, png)
        MemoryRepository.addImage(1, moonlit, 1.0, png)
        MemoryRepository.deleteImage(1, image.id)
        assertEquals(listOf("Moonlit Workshop"), gallery().titles())
    }
}
