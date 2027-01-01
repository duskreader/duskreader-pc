/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

import kotlinx.coroutines.runBlocking
import kotlinx.serialization.protobuf.ProtoBuf
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.neq
import org.jetbrains.exposed.v1.jdbc.deleteAll
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import org.jetbrains.exposed.v1.jdbc.update
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.assertThrows
import suwayomi.tachidesk.duskreader.backup.DuskreaderBackup
import suwayomi.tachidesk.duskreader.backup.DuskreaderBackupBookmark
import suwayomi.tachidesk.duskreader.backup.DuskreaderBackupBookmarkType
import suwayomi.tachidesk.duskreader.backup.DuskreaderBackupChapterNote
import suwayomi.tachidesk.duskreader.backup.DuskreaderBackupCollection
import suwayomi.tachidesk.duskreader.backup.DuskreaderBackupCollectionItem
import suwayomi.tachidesk.duskreader.backup.DuskreaderBackupImage
import suwayomi.tachidesk.duskreader.backup.DuskreaderBackupImport
import suwayomi.tachidesk.duskreader.backup.DuskreaderBackupManga
import suwayomi.tachidesk.duskreader.backup.DuskreaderBackupSaved
import suwayomi.tachidesk.duskreader.backup.DuskreaderBackupSeriesCharacter
import suwayomi.tachidesk.duskreader.backup.DuskreaderBackupSeriesDetails
import suwayomi.tachidesk.duskreader.backup.DuskreaderBackupSeriesScene
import suwayomi.tachidesk.duskreader.backup.DuskreaderImportResult
import suwayomi.tachidesk.duskreader.backup.LibraryRestoreResult
import suwayomi.tachidesk.duskreader.saved.BookmarkRepository
import suwayomi.tachidesk.duskreader.saved.BookmarkTarget
import suwayomi.tachidesk.duskreader.saved.CollectionRepository
import suwayomi.tachidesk.duskreader.saved.DuskreaderBookmarkTable
import suwayomi.tachidesk.duskreader.saved.DuskreaderBookmarkTypeTable
import suwayomi.tachidesk.duskreader.saved.DuskreaderChapterImageTable
import suwayomi.tachidesk.duskreader.saved.DuskreaderChapterNoteTable
import suwayomi.tachidesk.duskreader.saved.DuskreaderCollectionItemTable
import suwayomi.tachidesk.duskreader.saved.DuskreaderCollectionTable
import suwayomi.tachidesk.duskreader.saved.DuskreaderUserSettingTable
import suwayomi.tachidesk.duskreader.saved.ImageStore
import suwayomi.tachidesk.duskreader.saved.MemoryRepository
import suwayomi.tachidesk.manga.model.table.ChapterTable
import suwayomi.tachidesk.manga.model.table.ChapterUserTable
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
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The import of an Android Duskreader backup, with a small made-up backup built here and tiny generated image headers.
 * createLibraryManga gives each entry source 1 and its title as url, which is how the backup names them.
 */
class DuskreaderBackupImportTest : GraphQLTest() {
    private var moonlit = 0
    private var harbor = 0
    private lateinit var imageDir: File

    // the smallest PNG and JPEG headers the store recognises; the content doesn't matter to it
    private val png = byteArrayOf(0x89.toByte(), 'P'.code.toByte(), 'N'.code.toByte(), 'G'.code.toByte(), 13, 10, 26, 10, 0, 0)
    private val jpeg = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte(), 0xE0.toByte(), 0, 0)

    @BeforeEach
    fun createEntries() {
        moonlit = createLibraryManga("Moonlit Workshop")
        harbor = createLibraryManga("Harbor Lights")
        createChapters(moonlit, 3, read = false)
        transaction {
            ChapterTable
                .select(ChapterTable.id)
                .where { ChapterTable.manga eq moonlit }
                .orderBy(ChapterTable.sourceOrder)
                .map { it[ChapterTable.id].value }
                .forEachIndexed { index, id ->
                    ChapterTable.update({ ChapterTable.id eq id }) { it[chapter_number] = (index + 1).toFloat() }
                }
        }
        imageDir = Files.createTempDirectory("duskreader-android-images").toFile()
        ImageStore.directoryOverride = imageDir
        DuskreaderServerSettings.store = InMemoryDuskreaderSettingsStore()
        File(imageDir, "0b6f3c1e-aaaa-4bbb-8ccc-000000000001.png").writeBytes(png)
        File(imageDir, "0b6f3c1e-aaaa-4bbb-8ccc-000000000002.jpg").writeBytes(jpeg)
    }

    @AfterEach
    fun cleanUp() {
        transaction {
            DuskreaderCollectionItemTable.deleteAll()
            DuskreaderCollectionTable.deleteAll()
            DuskreaderBookmarkTable.deleteAll()
            DuskreaderUserSettingTable.deleteAll()
            DuskreaderBookmarkTypeTable.deleteWhere { DuskreaderBookmarkTypeTable.name neq "" }
            DuskreaderChapterNoteTable.deleteAll()
            DuskreaderChapterImageTable.deleteAll()
            PornhwaDbMatchTable.deleteAll()
        }
        clearTables(ChapterTable, MangaTable)
        ImageStore.directoryOverride = null
        DuskreaderServerSettings.store = PreferencesDuskreaderSettingsStore
        imageDir.deleteRecursively()
    }

    private fun details(seriesId: Long) =
        DuskreaderBackupSeriesDetails(
            seriesId = seriesId,
            slug = "moonlit-workshop",
            title = "Moonlit Workshop",
            characters = listOf(DuskreaderBackupSeriesCharacter(11, "Mira Vale", role = "Main")),
            scenes =
                listOf(
                    DuskreaderBackupSeriesScene(701, 2.0, 3.0, "The storm over the workshop", listOf("rain"), listOf(11)),
                ),
            fetchedAt = 1_700_000_000_000,
        )

    /** Types 1 (favourite), 4 "Plot" and 5 "Art"; entries Moonlit Workshop, Harbor Lights and Paper Cranes (not here). */
    private fun backup(
        images: List<DuskreaderBackupImage> = defaultImages,
        extraTypes: List<DuskreaderBackupBookmarkType> = emptyList(),
        extraBookmarks: List<DuskreaderBackupBookmark> = emptyList(),
    ) = DuskreaderBackup(
        backupManga =
            listOf(
                DuskreaderBackupManga(
                    source = 1,
                    url = "Moonlit Workshop",
                    title = "Moonlit Workshop",
                    saved =
                        DuskreaderBackupSaved(
                            bookmarks =
                                listOf(
                                    DuskreaderBackupBookmark(2.0, 0, listOf(1, 4)),
                                    // a scene that starts in chapter 2
                                    DuskreaderBackupBookmark(2.0, 701, listOf(5)),
                                    // 3.00001 is chapter 3 once rounded to four decimals
                                    DuskreaderBackupBookmark(3.00001, 0, listOf(1)),
                                ) + extraBookmarks,
                            notes = listOf(DuskreaderBackupChapterNote(2.0, "  Reread the storm.  ")),
                            images = images,
                        ),
                    seriesDetails = details(42),
                ),
                DuskreaderBackupManga(
                    source = 1,
                    url = "Harbor Lights",
                    title = "Harbor Lights",
                    saved = DuskreaderBackupSaved(notes = listOf(DuskreaderBackupChapterNote(1.0, "Lighthouse"))),
                ),
                DuskreaderBackupManga(
                    source = 1,
                    url = "Paper Cranes",
                    title = "Paper Cranes",
                    saved = DuskreaderBackupSaved(bookmarks = listOf(DuskreaderBackupBookmark(1.0, 0, listOf(1)))),
                ),
                // an entry without Duskreader data is neither counted nor listed
                DuskreaderBackupManga(source = 1, url = "Quiet Garden", title = "Quiet Garden"),
            ),
        backupBookmarkTypes =
            listOf(
                DuskreaderBackupBookmarkType(1, ""),
                DuskreaderBackupBookmarkType(4, "Plot"),
                DuskreaderBackupBookmarkType(5, "Art"),
            ) + extraTypes,
        backupCollections =
            listOf(
                DuskreaderBackupCollection(
                    "Rainy days",
                    listOf(
                        DuskreaderBackupCollectionItem(1, "Moonlit Workshop", 2.0, 701),
                        DuskreaderBackupCollectionItem(1, "Moonlit Workshop", 3.0, 0),
                        // not bookmarked in the backup
                        DuskreaderBackupCollectionItem(1, "Moonlit Workshop", 1.0, 0),
                        // not on the server
                        DuskreaderBackupCollectionItem(1, "Paper Cranes", 1.0, 0),
                    ),
                ),
            ),
    )

    private val defaultImages =
        listOf(
            DuskreaderBackupImage("0b6f3c1e-aaaa-4bbb-8ccc-000000000001.png", 2.0, page = 3, pageOffset = 0.25f),
            DuskreaderBackupImage(
                "0b6f3c1e-aaaa-4bbb-8ccc-000000000002.jpg",
                3.0,
                cropLeft = 0.1f,
                cropTop = 0.2f,
                cropRight = 0.9f,
                cropBottom = 0.8f,
                isFlipped = true,
            ),
            DuskreaderBackupImage("0b6f3c1e-aaaa-4bbb-8ccc-000000000003.png", 3.0),
        )

    private fun encode(backup: DuskreaderBackup): ByteArray =
        DuskreaderBackupImport.gzip(ProtoBuf.encodeToByteArray(DuskreaderBackup.serializer(), backup))

    private fun importBackup(
        backup: DuskreaderBackup = backup(),
        userId: Int = 1,
        restoreLibraryFirst: Boolean = false,
    ): DuskreaderImportResult = runBlocking { DuskreaderBackupImport.importBackup(userId, encode(backup), restoreLibraryFirst) }

    private fun rowCounts(): List<Long> =
        transaction {
            listOf(
                DuskreaderBookmarkTypeTable.selectAll().count(),
                DuskreaderBookmarkTable.selectAll().count(),
                DuskreaderChapterNoteTable.selectAll().count(),
                DuskreaderChapterImageTable.selectAll().count(),
                DuskreaderCollectionTable.selectAll().count(),
                DuskreaderCollectionItemTable.selectAll().count(),
                PornhwaDbMatchTable.selectAll().count(),
            )
        }

    /** Everything the import writes, as it reads back, to compare before and after an import. */
    private fun savedData(): List<Any?> =
        listOf(
            BookmarkRepository.types(),
            BookmarkRepository.bookmarks(1).toSet(),
            MemoryRepository.notes(1),
            MemoryRepository.images(1),
            CollectionRepository.collections(1),
            PornhwaDbMatchRepository.get(moonlit),
            transaction {
                ChapterUserTable
                    .selectAll()
                    .where { ChapterUserTable.isBookmarked eq true }
                    .map { it[ChapterUserTable.chapter].value }
                    .sorted()
            },
        )

    private fun typeId(name: String) = BookmarkRepository.types().single { it.name == name }.id

    @Test
    fun importingTwiceAddsEverythingOnceAndNothingTwice() {
        val first = importBackup()

        assertEquals(LibraryRestoreResult.NOT_ASKED, first.libraryRestore)
        assertEquals(listOf(3, 2, 1), listOf(first.entries, first.entriesMatched, first.entriesSkipped))
        assertEquals(listOf("Paper Cranes"), first.skippedTitles)
        assertEquals(2, first.bookmarkTypesAdded)
        assertEquals(listOf(3, 0, 0), listOf(first.bookmarksAdded, first.bookmarksAlreadyThere, first.bookmarksSkipped))
        assertEquals(listOf(2, 0, 0), listOf(first.notesAdded, first.notesAlreadyThere, first.notesKept))
        assertEquals(
            listOf(2, 0, 1, 0),
            listOf(first.imagesAdded, first.imagesAlreadyThere, first.imagesMissing, first.imagesRefused),
        )
        assertEquals(listOf("0b6f3c1e-aaaa-4bbb-8ccc-000000000003.png"), first.missingImageNames)
        assertEquals(
            listOf(1, 0, 2, 0, 2),
            listOf(
                first.collectionsAdded,
                first.collectionsSkipped,
                first.collectionItemsAdded,
                first.collectionItemsAlreadyThere,
                first.collectionItemsSkipped,
            ),
        )
        assertEquals(listOf(1, 0), listOf(first.seriesMatchesAdded, first.seriesMatchesKept))

        val favorite = BookmarkRepository.favoriteTypeId()
        assertEquals(
            setOf(
                BookmarkTarget(moonlit, 2.0) to setOf(favorite, typeId("Plot")),
                BookmarkTarget(moonlit, 2.0, 701) to setOf(typeId("Art")),
                BookmarkTarget(moonlit, 3.0) to setOf(favorite),
            ),
            BookmarkRepository.bookmarks(1, listOf(moonlit)).map { it.target to it.typeIds }.toSet(),
        )
        // a bookmarked chapter also gets Suwayomi's own bookmark, like a click on its bookmark button
        val flagged =
            transaction {
                ChapterUserTable
                    .selectAll()
                    .where { ChapterUserTable.isBookmarked eq true }
                    .count()
            }
        assertEquals(2L, flagged)
        assertEquals(
            listOf(2.0 to "Reread the storm."),
            MemoryRepository.notes(1, listOf(moonlit)).map { it.chapterNumber to it.text },
        )
        val images = MemoryRepository.images(1, listOf(moonlit))
        assertEquals(listOf(2.0 to 3, 3.0 to null), images.map { it.chapterNumber to it.page })
        assertEquals(0.25, images[0].pageOffset)
        // the backup keeps the crop as 32-bit floats
        val crop = images[1].crop
        assertEquals(
            listOf(0.1, 0.2, 0.9, 0.8),
            listOf(crop.left, crop.top, crop.right, crop.bottom).map { Math.round(it * 1000) / 1000.0 },
        )
        assertTrue(images[1].isFlipped)
        val collection = CollectionRepository.collections(1).single()
        assertEquals("Rainy days", collection.name)
        assertEquals(listOf(BookmarkTarget(moonlit, 2.0, 701), BookmarkTarget(moonlit, 3.0)), collection.targets)
        val match = PornhwaDbMatchRepository.get(moonlit)!!
        assertEquals(42L, match.seriesId)
        assertEquals(listOf("Mira Vale"), match.details!!.characters.map { it.name })
        assertEquals(listOf(701L), match.details.scenes.map { it.id })
        assertEquals(1_700_000_000_000, match.fetchedAt)

        val rows = rowCounts()
        val before = savedData()
        val second = importBackup()

        assertEquals(rows, rowCounts())
        // and every row is as it was: nothing was replaced, moved or changed
        assertEquals(before, savedData())
        assertEquals(
            listOf(0, 0, 0, 0, 0, 0),
            listOf(
                second.bookmarkTypesAdded,
                second.bookmarksAdded,
                second.notesAdded,
                second.imagesAdded,
                second.collectionsAdded,
                second.collectionItemsAdded,
            ),
        )
        assertEquals(0, second.seriesMatchesAdded)
        assertEquals(
            listOf(3, 2, 2, 2, 1),
            listOf(
                second.bookmarksAlreadyThere,
                second.notesAlreadyThere,
                second.imagesAlreadyThere,
                second.collectionItemsAlreadyThere,
                second.seriesMatchesKept,
            ),
        )
        assertEquals(1, second.imagesMissing)
    }

    @Test
    fun whatIsAlreadyThereIsKeptAndNothingIsDeleted() {
        val plot = BookmarkRepository.createType("plot").second!!.id
        BookmarkRepository.setBookmark(1, BookmarkTarget(moonlit, 2.0), setOf(plot))
        BookmarkRepository.setBookmark(1, BookmarkTarget(moonlit, 1.0), setOf(plot))
        MemoryRepository.setNote(1, moonlit, 2.0, "My own note")
        MemoryRepository.setNote(1, moonlit, 1.0, "Not in the backup")
        val ownImage = MemoryRepository.addImage(1, moonlit, 1.0, png)
        PornhwaDbMatchRepository.removeMatch(moonlit)
        val (_, collectionId) = CollectionRepository.create(1, "rainy DAYS")
        CollectionRepository.add(1, collectionId!!, listOf(BookmarkTarget(moonlit, 1.0)))

        val result = importBackup()

        // "Plot" is found by name ignoring case, so no type is added for it
        assertEquals(1, result.bookmarkTypesAdded)
        assertEquals(listOf("plot"), BookmarkRepository.types().filter { it.name.equals("plot", true) }.map { it.name })
        val bookmarks = BookmarkRepository.bookmarks(1, listOf(moonlit)).associate { it.target to it.typeIds }
        assertEquals(setOf(plot, BookmarkRepository.favoriteTypeId()), bookmarks[BookmarkTarget(moonlit, 2.0)])
        assertEquals(setOf(plot), bookmarks[BookmarkTarget(moonlit, 1.0)])
        assertEquals(1, result.notesKept)
        assertEquals(
            listOf(1.0 to "Not in the backup", 2.0 to "My own note"),
            MemoryRepository.notes(1, listOf(moonlit)).map { it.chapterNumber to it.text },
        )
        assertEquals(ownImage.id, MemoryRepository.images(1, listOf(moonlit)).first().id)
        assertTrue(File(imageDir, ownImage.fileName).isFile)
        // the user removed the match on the PC, so the backup's match isn't used
        assertEquals(1, result.seriesMatchesKept)
        assertNull(PornhwaDbMatchRepository.get(moonlit)!!.seriesId)
        // the collection with the same name in another case gets the new items after its own
        assertEquals(0, result.collectionsAdded)
        assertEquals(
            listOf(BookmarkTarget(moonlit, 1.0), BookmarkTarget(moonlit, 2.0, 701), BookmarkTarget(moonlit, 3.0)),
            CollectionRepository.collections(1).single().targets,
        )
        // chapter 1 is in the backup's collection too, and is bookmarked now
        assertEquals(1, result.collectionItemsAlreadyThere)
        // the backup's image files are only read, never moved
        assertTrue(File(imageDir, "0b6f3c1e-aaaa-4bbb-8ccc-000000000001.png").isFile)
    }

    @Test
    fun onlyImageFilesWithAcceptedNamesInTheImagesFolderAreUsed() {
        val outside = Files.createTempDirectory("duskreader-outside").toFile()
        try {
            File(outside, "secret.png").writeBytes(png)
            File(imageDir, "not-an-image.png").writeText("<svg></svg>")
            File(imageDir, "notes.txt").writeText("plain text")
            // a link in the folder that leads to an image outside it
            Files.createSymbolicLink(File(imageDir, "link-out.png").toPath(), File(outside, "secret.png").toPath())
            val images =
                listOf(
                    DuskreaderBackupImage("../${outside.name}/secret.png", 1.0),
                    DuskreaderBackupImage("${outside.absolutePath}/secret.png", 1.0),
                    DuskreaderBackupImage("sub/secret.png", 1.0),
                    DuskreaderBackupImage("not-an-image.png", 1.0),
                    DuskreaderBackupImage("notes.txt", 1.0),
                    DuskreaderBackupImage("name with spaces (1).png", 1.0),
                    DuskreaderBackupImage("link-out.png", 1.0),
                    DuskreaderBackupImage("C:\\Users\\secret.png", 1.0),
                    DuskreaderBackupImage("later.png", 1.0),
                )

            val first = importBackup(backup(images = images))

            assertEquals(listOf(0, 8, 1), listOf(first.imagesAdded, first.imagesRefused, first.imagesMissing))
            assertEquals(listOf("later.png"), first.missingImageNames)
            assertEquals(emptyList(), MemoryRepository.images(1, listOf(moonlit)))

            // once the missing file is copied into the folder, importing again adds it
            File(imageDir, "later.png").writeBytes(png)
            val second = importBackup(backup(images = images))

            assertEquals(listOf(1, 8, 0), listOf(second.imagesAdded, second.imagesRefused, second.imagesMissing))
            // the store doesn't open the link either
            assertNull(ImageStore.file("link-out.png"))
            assertEquals(listOf("later.png"), MemoryRepository.images(1, listOf(moonlit)).map { it.fileName })
            assertTrue(File(outside, "secret.png").isFile)
        } finally {
            outside.deleteRecursively()
        }
    }

    @Test
    fun typesWithNamesThePcDoesNotAcceptAreSkippedWithTheirBookmarks() {
        val result =
            importBackup(
                backup(
                    extraTypes = listOf(DuskreaderBackupBookmarkType(9, "x".repeat(150))),
                    extraBookmarks =
                        listOf(DuskreaderBackupBookmark(1.0, 0, listOf(9)), DuskreaderBackupBookmark(1.0, 0, listOf(77))),
                ),
            )

        assertEquals(1, result.bookmarkTypesSkipped)
        // both bookmarks on chapter 1 are one target with no known type left
        assertEquals(1, result.bookmarksSkipped)
        assertTrue(BookmarkRepository.bookmarks(1, listOf(moonlit)).none { it.target == BookmarkTarget(moonlit, 1.0) })
    }

    @Test
    fun eachUserImportsForThemselves() {
        val otherId = createTestUser("other-${System.nanoTime()}")

        importBackup(userId = otherId)

        assertEquals(3, BookmarkRepository.bookmarks(otherId, listOf(moonlit)).size)
        assertEquals(emptyList(), BookmarkRepository.bookmarks(1, listOf(moonlit)))
        assertEquals(emptyList(), MemoryRepository.notes(1))
        assertEquals(emptyList(), MemoryRepository.images(1))
        assertEquals(emptyList(), CollectionRepository.collections(1))
        assertEquals(1, CollectionRepository.collections(otherId).size)
    }

    @Test
    fun aFileThatIsNotABackupChangesNothing() {
        val rows = rowCounts()
        listOf(
            "not a backup".toByteArray(),
            DuskreaderBackupImport.gzip(byteArrayOf(0x0F)),
            byteArrayOf(0x1F, 0x8B.toByte(), 0x08, 0x00),
        ).forEach { bytes ->
            assertThrows<DuskreaderBackupImport.NotABackupException> {
                runBlocking { DuskreaderBackupImport.importBackup(1, bytes, restoreLibraryFirst = true) }
            }
        }
        assertEquals(rows, rowCounts())
    }

    @Test
    fun anUncompressedBackupWorksToo() {
        val plain = ProtoBuf.encodeToByteArray(DuskreaderBackup.serializer(), backup())

        val result = runBlocking { DuskreaderBackupImport.importBackup(1, plain, restoreLibraryFirst = false) }

        assertEquals(3, result.bookmarksAdded)
    }

    @Test
    fun suwayomisRestoreFirstAddsEntriesThatAreNotOnTheServer() {
        val result = importBackup(restoreLibraryFirst = true)

        assertEquals(LibraryRestoreResult.RESTORED, result.libraryRestore)
        assertEquals(listOf(3, 0), listOf(result.entriesMatched, result.entriesSkipped))
        val paperCranes =
            transaction {
                MangaTable
                    .select(MangaTable.id)
                    .where { MangaTable.url eq "Paper Cranes" }
                    .single()[MangaTable.id]
                    .value
            }
        assertEquals(
            listOf(BookmarkTarget(paperCranes, 1.0)),
            BookmarkRepository.bookmarks(1, listOf(paperCranes)).map { it.target },
        )
        // the series already on the server are still one each
        assertEquals(1L, transaction { MangaTable.selectAll().where { MangaTable.url eq "Moonlit Workshop" }.count() })
    }

    @Test
    fun onlySettingsManagersChooseTheImagesFolder() {
        ImageStore.directoryOverride = null
        val mutation =
            """
            mutation(${'$'}path: String!) {
                setDuskreaderImagesFolder(input: { path: ${'$'}path }) { result folder { path isDefault exists isWritable canChange } }
            }
            """.trimIndent()

        fun set(
            path: String,
            user: UserType = admin,
        ) = graphql(mutation, mapOf("path" to path), user)

        val chosen = set(imageDir.absolutePath)
        chosen.assertNoErrors()
        assertEquals("DONE", chosen.dataPath("setDuskreaderImagesFolder", "result"))
        assertEquals(imageDir.canonicalPath, chosen.dataPath("setDuskreaderImagesFolder", "folder", "path"))
        assertEquals(false, chosen.dataPath("setDuskreaderImagesFolder", "folder", "isDefault"))
        assertEquals(imageDir.canonicalFile, ImageStore.directory.canonicalFile)
        // new images go to the chosen folder
        val added = MemoryRepository.addImage(1, moonlit, 1.0, jpeg)
        assertTrue(File(imageDir, added.fileName).isFile)

        assertEquals("NOT_ABSOLUTE", set("relative/images").dataPath("setDuskreaderImagesFolder", "result"))
        assertEquals("NOT_FOUND", set(File(imageDir, "missing").absolutePath).dataPath("setDuskreaderImagesFolder", "result"))
        assertEquals(
            "NOT_A_FOLDER",
            set(File(imageDir, added.fileName).absolutePath).dataPath("setDuskreaderImagesFolder", "result"),
        )
        // a refused path keeps the chosen folder
        assertEquals(imageDir.canonicalFile, ImageStore.directory.canonicalFile)

        val otherId = createTestUser("reader-${System.nanoTime()}")
        set("", UserType.User(otherId, emptyList())).assertHasError()
        assertEquals(imageDir.canonicalFile, ImageStore.directory.canonicalFile)
        val query = graphql("{ duskreaderImagesFolder { path isDefault canChange } }", user = UserType.User(otherId, emptyList()))
        query.assertNoErrors()
        assertEquals(imageDir.canonicalPath, query.dataPath("duskreaderImagesFolder", "path"))
        assertEquals(false, query.dataPath("duskreaderImagesFolder", "canChange"))
        assertEquals(true, graphql("{ duskreaderImagesFolder { canChange } }").dataPath("duskreaderImagesFolder", "canChange"))

        val reset = set("  ")
        assertEquals("RESET", reset.dataPath("setDuskreaderImagesFolder", "result"))
        assertEquals(true, reset.dataPath("setDuskreaderImagesFolder", "folder", "isDefault"))
        assertEquals(ImageStore.defaultDirectory, ImageStore.directory)
        // an image added while the other folder was chosen still shows, from where it is
        assertEquals(File(imageDir, added.fileName).canonicalFile, ImageStore.file(added.fileName)?.canonicalFile)
        MemoryRepository.deleteImage(1, added.id)
    }
}
