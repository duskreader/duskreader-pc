/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

import org.jetbrains.exposed.v1.jdbc.deleteAll
import org.jetbrains.exposed.v1.jdbc.insertAndGetId
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.assertThrows
import suwayomi.tachidesk.duskreader.saved.DuskreaderChapterImageTable
import suwayomi.tachidesk.duskreader.saved.DuskreaderChapterNoteTable
import suwayomi.tachidesk.duskreader.saved.ImageStore
import suwayomi.tachidesk.duskreader.saved.ImageTooLargeException
import suwayomi.tachidesk.duskreader.saved.ImageType
import suwayomi.tachidesk.duskreader.saved.MemoryRepository
import suwayomi.tachidesk.duskreader.saved.NotAnImageException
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
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Notes and images on chapters, with made-up entries and tiny generated images. */
class DuskreaderMemoryTest : GraphQLTest() {
    private var mangaId = 0
    private lateinit var imageDir: File

    // the smallest PNG and JPEG headers the store recognises; the content doesn't matter to it
    private val png = byteArrayOf(0x89.toByte(), 'P'.code.toByte(), 'N'.code.toByte(), 'G'.code.toByte(), 13, 10, 26, 10, 0, 0)
    private val jpeg = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte(), 0xE0.toByte(), 0, 0)

    @BeforeEach
    fun createEntry() {
        mangaId = createLibraryManga("Moonlit Workshop")
        createChapters(mangaId, 3, read = false)
        imageDir = Files.createTempDirectory("duskreader-images").toFile()
        ImageStore.directoryOverride = imageDir
    }

    @AfterEach
    fun cleanUp() {
        transaction {
            DuskreaderChapterNoteTable.deleteAll()
            DuskreaderChapterImageTable.deleteAll()
        }
        clearTables(ChapterTable, MangaTable)
        ImageStore.directoryOverride = null
        imageDir.deleteRecursively()
    }

    private fun saved(user: UserType = admin): Map<*, *> {
        val response =
            graphql(
                """
                query(${'$'}id: Int!) {
                    duskreaderSaved(mangaId: ${'$'}id) {
                        notes { chapterNumber text }
                        images { id chapterNumber url page cropLeft cropRight isFlipped }
                    }
                }
                """.trimIndent(),
                mapOf("id" to mangaId),
                user = user,
            )
        response.assertNoErrors()
        return response.dataPath("duskreaderSaved") as Map<*, *>
    }

    private fun setNote(
        chapterNumber: Double,
        text: String,
        user: UserType = admin,
    ) {
        graphql(
            """
            mutation(${'$'}input: SetDuskreaderChapterNoteInput!) { setDuskreaderChapterNote(input: ${'$'}input) { saved { mangaId } } }
            """.trimIndent(),
            mapOf("input" to mapOf("mangaId" to mangaId, "chapterNumber" to chapterNumber, "text" to text)),
            user = user,
        ).assertNoErrors()
    }

    @Test
    fun notesAreSavedTrimmedAndDeletedWhenEmpty() {
        setNote(2.0, "  Reread the storm.  ")
        assertEquals(listOf(mapOf("chapterNumber" to 2.0, "text" to "Reread the storm.")), saved()["notes"])
        setNote(2.0, "Changed")
        assertEquals(listOf(mapOf("chapterNumber" to 2.0, "text" to "Changed")), saved()["notes"])
        setNote(2.0, "   ")
        assertEquals(emptyList<Any>(), saved()["notes"])
    }

    @Test
    fun eachUserHasTheirOwnNotesAndImages() {
        val otherId = createTestUser("other-${System.nanoTime()}")
        val other = UserType.User(otherId, emptyList())
        setNote(1.0, "Mine")
        val image = MemoryRepository.addImage(1, mangaId, 1.0, png)
        assertEquals(1, (saved()["notes"] as List<*>).size)
        assertEquals(0, (saved(other)["notes"] as List<*>).size)
        assertEquals(0, (saved(other)["images"] as List<*>).size)
        assertNull(MemoryRepository.image(otherId, image.id))
        assertNull(MemoryRepository.deleteImage(otherId, image.id))
        assertNotNull(MemoryRepository.image(1, image.id))
    }

    @Test
    fun imagesAreStoredByTypeAndListedWithTheirAddress() {
        val image = MemoryRepository.addImage(1, mangaId, 7.1, jpeg)
        assertTrue(image.fileName.endsWith(".jpg"))
        assertTrue(File(imageDir, image.fileName).isFile)
        val listed = (saved()["images"] as List<*>).single() as Map<*, *>
        assertEquals(7.1, listed["chapterNumber"])
        assertEquals("/api/v1/duskreader/images/${image.id}", listed["url"])
        assertNull(listed["page"])
        assertEquals(0.0, listed["cropLeft"])
        assertEquals(1.0, listed["cropRight"])
    }

    @Test
    fun filesThatAreNotImagesOrTooLargeAreRefused() {
        assertThrows<NotAnImageException> { MemoryRepository.addImage(1, mangaId, 1.0, "<svg></svg>".toByteArray()) }
        assertThrows<ImageTooLargeException> { ImageStore.add(ByteArray(ImageStore.MAX_BYTES + 1)) }
        assertEquals(0, imageDir.listFiles().orEmpty().size)
        assertEquals(ImageType.PNG, ImageType.of(png))
        assertEquals(ImageType.WEBP, ImageType.of("RIFF\u0000\u0000\u0000\u0000WEBPVP8 ".toByteArray()))
    }

    @Test
    fun anImageOnAMissingEntryIsRefusedAndLeavesNoFile() {
        assertThrows<IllegalArgumentException> { MemoryRepository.addImage(1, mangaId + 999, 1.0, png) }
        assertEquals(0, imageDir.listFiles().orEmpty().size)
    }

    @Test
    fun editingAnImageKeepsTheFileAndDeletingRemovesIt() {
        val image = MemoryRepository.addImage(1, mangaId, 1.0, png)
        val response =
            graphql(
                """
                mutation(${'$'}input: SetDuskreaderImageEditInput!) { setDuskreaderImageEdit(input: ${'$'}input) { saved { mangaId } } }
                """.trimIndent(),
                mapOf(
                    "input" to
                        mapOf(
                            "id" to image.id,
                            "cropLeft" to 0.1,
                            "cropTop" to 0.2,
                            "cropRight" to 0.9,
                            "cropBottom" to 0.8,
                            "isFlipped" to true,
                        ),
                ),
            )
        response.assertNoErrors()
        val listed = (saved()["images"] as List<*>).single() as Map<*, *>
        assertEquals(listOf(0.1, 0.9, true), listOf(listed["cropLeft"], listed["cropRight"], listed["isFlipped"]))
        val file = File(imageDir, image.fileName)
        assertTrue(file.isFile)

        // a crop outside the image is refused
        val bad =
            graphql(
                """
                mutation { setDuskreaderImageEdit(input: { id: ${image.id}, cropLeft: 0.5, cropTop: 0, cropRight: 0.4, cropBottom: 1, isFlipped: false }) { saved { mangaId } } }
                """.trimIndent(),
            )
        assertTrue(bad.errors?.isNotEmpty() == true)

        graphql(
            "mutation { deleteDuskreaderChapterImage(input: { id: ${image.id} }) { saved { images { id } } } }",
        ).assertNoErrors()
        assertEquals(emptyList<Any>(), saved()["images"])
        assertFalse(file.exists())
    }

    @Test
    fun aFileSharedByTwoImagesStaysUntilBothAreDeleted() {
        val first = MemoryRepository.addImage(1, mangaId, 1.0, png)
        // as an import of a backup does: a second row with the same file
        val second =
            transaction {
                DuskreaderChapterImageTable
                    .insertAndGetId {
                        it[user] = 1
                        it[manga] = mangaId
                        it[chapterNumber] = 2.0
                        it[fileName] = first.fileName
                        it[createdAt] = 0
                    }.value
            }
        MemoryRepository.deleteImage(1, first.id)
        assertTrue(File(imageDir, first.fileName).isFile)
        MemoryRepository.deleteImage(1, second)
        assertFalse(File(imageDir, first.fileName).exists())
    }

    @Test
    fun onlyNamesTheStoreGivesAreOpened() {
        File(imageDir.parentFile, "outside.png").apply { writeBytes(png) }.deleteOnExit()
        assertNull(ImageStore.file("../outside.png"))
        assertNull(ImageStore.file("/etc/passwd"))
        assertNull(ImageStore.file("missing.png"))
        val name = ImageStore.add(png)
        assertNotNull(ImageStore.file(name))
    }
}
