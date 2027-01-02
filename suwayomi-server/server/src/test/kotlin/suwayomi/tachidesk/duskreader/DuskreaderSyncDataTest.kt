/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.jdbc.batchInsert
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import org.jetbrains.exposed.v1.jdbc.update
import suwayomi.tachidesk.duskreader.saved.BookmarkRepository
import suwayomi.tachidesk.duskreader.saved.BookmarkTarget
import suwayomi.tachidesk.duskreader.saved.CollectionRepository
import suwayomi.tachidesk.duskreader.saved.DuskreaderChapterImageTable
import suwayomi.tachidesk.duskreader.saved.ImageCrop
import suwayomi.tachidesk.duskreader.saved.ImageStore
import suwayomi.tachidesk.duskreader.saved.MemoryRepository
import suwayomi.tachidesk.duskreader.sync.DuskreaderSync
import suwayomi.tachidesk.duskreader.sync.DuskreaderSyncRecordTable
import suwayomi.tachidesk.duskreader.sync.SyncBackups
import suwayomi.tachidesk.duskreader.sync.SyncEntryRef
import suwayomi.tachidesk.duskreader.sync.SyncKeys
import suwayomi.tachidesk.duskreader.sync.SyncRecordDto
import suwayomi.tachidesk.duskreader.sync.SyncRefused
import suwayomi.tachidesk.duskreader.sync.bool
import suwayomi.tachidesk.duskreader.sync.double
import suwayomi.tachidesk.duskreader.sync.long
import suwayomi.tachidesk.duskreader.sync.string
import suwayomi.tachidesk.duskreader.sync.syncJson
import suwayomi.tachidesk.manga.impl.Category
import suwayomi.tachidesk.manga.impl.CategoryManga
import suwayomi.tachidesk.manga.model.table.CategoryTable
import suwayomi.tachidesk.manga.model.table.ChapterTable
import suwayomi.tachidesk.manga.model.table.ChapterUserTable
import suwayomi.tachidesk.manga.model.table.MangaTable
import suwayomi.tachidesk.manga.model.table.MangaUserTable
import suwayomi.tachidesk.server.user.UserType
import java.io.File
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Pull and push of every kind, the conflict rules, tombstones, repeated rounds, two phones, pending progress and images. */
class DuskreaderSyncDataTest : DuskreaderSyncTestBase() {
    private val hour = 60 * 60 * 1000L

    /** Chapters 1 to [count] with urls "1", "2"... and those numbers. */
    private fun chapters(
        mangaId: Int,
        count: Int,
        userId: Int = 1,
        urlPrefix: String = "",
    ): List<Int> =
        transaction {
            val ids =
                ChapterTable
                    .batchInsert((1..count).toList()) { n ->
                        this[ChapterTable.url] = "$urlPrefix$n"
                        this[ChapterTable.name] = "Chapter $n"
                        this[ChapterTable.sourceOrder] = n
                        this[ChapterTable.chapter_number] = n.toFloat()
                        this[ChapterTable.manga] = mangaId
                        this[ChapterTable.memo] = JsonObject(emptyMap())
                    }.map { it[ChapterTable.id].value }
            ChapterUserTable.batchInsert(ids) {
                this[ChapterUserTable.chapter] = it
                this[ChapterUserTable.user] = userId
            }
            ids
        }

    private fun progressOf(
        chapterId: Int,
        userId: Int = 1,
    ) = transaction {
        ChapterUserTable
            .selectAll()
            .where { (ChapterUserTable.chapter eq chapterId) and (ChapterUserTable.user eq userId) }
            .first()
            .let { Triple(it[ChapterUserTable.isRead], it[ChapterUserTable.lastPageRead], it[ChapterUserTable.lastReadAt]) }
    }

    private fun note(
        mangaId: Int,
        chapterNumber: Double,
        userId: Int = 1,
    ) = MemoryRepository.notes(userId, listOf(mangaId)).find { it.chapterNumber == chapterNumber }?.text

    private fun changeNumbers() =
        transaction {
            DuskreaderSyncRecordTable.selectAll().associate { it[DuskreaderSyncRecordTable.key] to it[DuskreaderSyncRecordTable.change] }
        }

    @Test
    fun everyKindMadeOnThePcIsPulled() {
        val (mangaId, _) = entry("Moonlit Workshop")
        val chapterIds = chapters(mangaId, 3)
        transaction {
            ChapterUserTable.update({ ChapterUserTable.chapter eq chapterIds[0] }) { it[isRead] = true }
            ChapterUserTable.update({ ChapterUserTable.chapter eq chapterIds[1] }) {
                it[lastPageRead] = 5
                it[lastReadAt] = 1_700_000_100
            }
        }
        val categoryId = Category.createCategory(1, "Reading now")
        CategoryManga.addMangaToCategory(1, mangaId, categoryId)
        val typeId = BookmarkRepository.createType("Favourite scenes").second!!.id
        BookmarkRepository.setBookmark(1, BookmarkTarget(mangaId, 2.0), setOf(typeId))
        MemoryRepository.setNote(1, mangaId, 2.0, "A made-up note")
        val collectionId = CollectionRepository.create(1, "Best bits").second!!
        CollectionRepository.add(1, collectionId, listOf(BookmarkTarget(mangaId, 2.0)))
        val imageBytes = png(1)
        MemoryRepository.addImage(1, mangaId, 2.0, imageBytes, page = 3)
        PornhwaDbMatchRepository.saveDetails(
            mangaId,
            PornhwaDbDetails(4101, "made-up-series", "Made-up Series", listOf(PornhwaDbCharacterData(11, "Made-up Hero")), emptyList()),
            System.currentTimeMillis(),
        )

        val phone = pairedPhone()
        val pulled = phone.pull()
        val library = pulled.ofKind("library").single()
        assertEquals(SyncEntryRef("1", "Moonlit Workshop", "Moonlit Workshop"), library.entry)
        assertEquals(1_700_000_000_000, library.value!!.long("addedAt"))
        assertEquals(listOf("Reading now"), pulled.ofKind("category").map { it.id.string("name") })
        assertEquals(
            1L,
            pulled
                .ofKind("category")
                .single()
                .value!!
                .long("order"),
        )
        assertEquals(
            "Reading now",
            pulled
                .ofKind("categoryEntry")
                .single()
                .id
                .string("category"),
        )
        val progress = pulled.ofKind("progress").associateBy { it.id.string("chapterUrl") }
        assertEquals(setOf("1", "2"), progress.keys)
        assertEquals(true, progress.getValue("1").value!!.bool("read"))
        assertEquals(5L, progress.getValue("2").value!!.long("lastPageRead"))
        assertEquals(1_700_000_100_000, progress.getValue("2").value!!.long("lastReadAt"))
        assertEquals(2.0, progress.getValue("2").value!!.double("chapterNumber"))
        assertEquals(setOf("", "Favourite scenes"), pulled.ofKind("bookmarkType").map { it.id.string("name") }.toSet())
        val bookmark = pulled.ofKind("bookmark").single()
        assertEquals("Favourite scenes", bookmark.id.string("type"))
        assertEquals(2.0, bookmark.id.double("chapterNumber"))
        assertEquals(0L, bookmark.id.long("sceneId"))
        assertEquals(
            "A made-up note",
            pulled
                .ofKind("note")
                .single()
                .value!!
                .string("text"),
        )
        val collection = pulled.ofKind("collection").single()
        assertEquals("Best bits", collection.id.string("name"))
        assertEquals(1, (collection.value!!["items"] as JsonArray).size)
        assertEquals(
            "Best bits",
            pulled
                .ofKind("collectionItem")
                .single()
                .id
                .string("collection"),
        )
        val image = pulled.ofKind("image").single()
        val sha = SyncKeys.sha256(imageBytes)
        assertEquals(sha, image.value!!.string("sha256"))
        assertEquals(3L, image.value!!.long("page"))
        assertEquals("png", image.value!!.string("fileType"))
        val match = pulled.ofKind("match").single()
        assertEquals(4101L, match.value!!.long("seriesId"))
        assertNotNull(match.details)
        assertTrue(pulled.all { it.change != null && it.key != null && it.updatedAt > 0 })

        // nothing new the second time, and the file by its hash
        assertEquals(emptyList(), phone.pull())
        val file = phone.getImage(sha)
        assertEquals(200, file.status)
        assertContentEquals(imageBytes, file.bytes)
        assertEquals(404, phone.getImage("0".repeat(64)).status)
        assertEquals(listOf("a".repeat(64)), phone.missing(listOf(sha, "a".repeat(64), "not a hash")))

        // a later change on the PC comes in the next pull
        MemoryRepository.setNote(1, mangaId, 2.0, "A changed note")
        val next = phone.pull()
        assertEquals(listOf("A changed note"), next.map { it.value!!.string("text") })
    }

    private fun phoneDetails() =
        syncJson.encodeToJsonElement(
            PornhwaDbDetails.serializer(),
            PornhwaDbDetails(4202, "phone-series", "Phone Series", listOf(PornhwaDbCharacterData(21, "Made-up Rival")), emptyList()),
        )

    @Test
    fun everyKindPushedByThePhoneIsStored() {
        val (pcMangaId, pcRef) = entry("Shared Series")
        val pcChapters = chapters(pcMangaId, 3)
        val ref = SyncEntryRef("77", "/phone/only-series", "Phone Only Series")
        val imageBytes = png(2)
        val sha = SyncKeys.sha256(imageBytes)
        val syncId = UUID.randomUUID().toString()
        val added = 1_600_000_000_000
        val target = json("chapterNumber" to 4.5, "sceneId" to 0)
        val changes =
            listOf(
                record("library", ref, value = json("addedAt" to added)),
                record("category", id = json("name" to "From phone"), value = json("order" to 1)),
                record("categoryEntry", ref, id = json("category" to "From phone")),
                record(
                    "progress",
                    pcRef,
                    id = json("chapterUrl" to "2"),
                    value =
                        json(
                            "chapterNumber" to 2,
                            "read" to true,
                            "lastPageRead" to 0,
                            "lastReadAt" to 1_700_000_500_000,
                        ),
                ),
                record("bookmarkType", id = json("name" to "Phone type")),
                record("bookmark", ref, id = json("chapterNumber" to 4.5, "sceneId" to 0, "type" to "Phone type")),
                record("note", ref, id = json("chapterNumber" to 4.5), value = json("text" to "Written on the phone")),
                record(
                    "collection",
                    id = json("name" to "Phone list"),
                    value =
                        json(
                            "order" to 1,
                            "items" to
                                listOf(
                                    json(
                                        "entry" to json("source" to "77", "url" to "/phone/only-series"),
                                        "chapterNumber" to 4.5,
                                        "sceneId" to 0,
                                    ),
                                ),
                        ),
                ),
                record("collectionItem", ref, id = json("collection" to "Phone list", "chapterNumber" to 4.5, "sceneId" to 0)),
                record(
                    "image",
                    ref,
                    id = json("syncId" to syncId),
                    value =
                        json(
                            "sha256" to sha,
                            "fileType" to "png",
                            "chapterNumber" to 4.5,
                            "page" to 2,
                            "pageOffset" to null,
                            "crop" to json("left" to 0.1, "top" to 0.0, "right" to 1.0, "bottom" to 0.9),
                            "flipped" to true,
                            "createdAt" to added,
                        ),
                ),
                record("match", ref, value = json("seriesId" to 4202), details = phoneDetails()),
            )
        val phone = pairedPhone("Pushing phone")
        phone.pull()
        val pushed = phone.push(changes)
        assertEquals(emptyList(), pushed.refused)
        assertEquals(listOf(sha), pushed.needFiles)
        assertEquals(changes.size, pushed.applied)
        assertEquals(listOf(sha), phone.missing(listOf(sha)))
        assertEquals(204, phone.putImage(sha, imageBytes).status)
        assertEquals(emptyList(), phone.missing(listOf(sha)))

        val mangaId =
            transaction {
                MangaTable
                    .selectAll()
                    .where { (MangaTable.sourceReference eq 77L) and (MangaTable.url eq "/phone/only-series") }
                    .single()
                    .also { assertEquals("Phone Only Series", it[MangaTable.title]) }[MangaTable.id]
                    .value
            }
        transaction {
            val user = MangaUserTable.selectAll().where { (MangaUserTable.manga eq mangaId) and (MangaUserTable.user eq 1) }.single()
            assertTrue(user[MangaUserTable.inLibrary])
            assertEquals(added / 1000, user[MangaUserTable.inLibraryAt])
        }
        val categoryId =
            CategoryTable.let {
                transaction {
                    it
                        .selectAll()
                        .where { it.name eq "From phone" }
                        .single()[it.id]
                        .value
                }
            }
        assertEquals(listOf(mangaId), CategoryManga.getCategoryMangaList(1, categoryId).map { it.id })
        assertTrue(progressOf(pcChapters[1]).first)
        val typeId = BookmarkRepository.types().single { it.name == "Phone type" }.id
        assertEquals(setOf(typeId), BookmarkRepository.bookmarks(1, listOf(mangaId)).single().typeIds)
        assertEquals("Written on the phone", note(mangaId, 4.5))
        assertEquals(listOf(BookmarkTarget(mangaId, 4.5)), CollectionRepository.collections(1).single { it.name == "Phone list" }.targets)
        val image = MemoryRepository.images(1, listOf(mangaId)).single()
        assertEquals(ImageCrop(0.1, 0.0, 1.0, 0.9), image.crop)
        assertTrue(image.isFlipped)
        assertEquals(2, image.page)
        assertEquals(added, image.createdAt)
        assertContentEquals(imageBytes, ImageStore.file(image.fileName)!!.readBytes())
        val match = PornhwaDbMatchRepository.get(mangaId)!!
        assertEquals(4202L, match.seriesId)
        assertEquals(
            "Made-up Rival",
            match.details!!
                .characters
                .single()
                .name,
        )

        // the phone doesn't get its own changes back; another phone gets all of them
        val echoed = phone.pull()
        assertTrue(echoed.none { it.kind == "note" || it.kind == "bookmark" || it.kind == "image" }, echoed.toString())
        val other = pairedPhone("Other phone")
        val all = other.pull()
        assertEquals(
            "Written on the phone",
            all
                .ofKind("note")
                .single()
                .value!!
                .string("text"),
        )
        assertEquals(
            syncId,
            all
                .ofKind("image")
                .single()
                .id
                .string("syncId"),
        )
        assertEquals(
            4202L,
            all
                .ofKind("match")
                .single { it.entry!!.source == "77" }
                .value!!
                .long("seriesId"),
        )
        assertTrue(all.ofKind("library").any { it.entry!!.source == "77" && it.value!!.long("addedAt") == added })
        val otherImage = other.getImage(sha)
        assertContentEquals(imageBytes, otherImage.bytes)
    }

    @Test
    fun theConflictRulesApplyWhenThePhonePushes() {
        val (mangaId, ref) = entry("Contested Series")
        val chapterIds = chapters(mangaId, 2)
        transaction { ChapterUserTable.update({ ChapterUserTable.chapter eq chapterIds[0] }) { it[isRead] = true } }
        MemoryRepository.setNote(1, mangaId, 1.0, "PC text")
        val typeId = BookmarkRepository.createType("Kept").second!!.id
        BookmarkRepository.setBookmark(1, BookmarkTarget(mangaId, 2.0), setOf(typeId))
        val image = MemoryRepository.addImage(1, mangaId, 1.0, png(3))
        MemoryRepository.setImageEdit(1, image.id, ImageCrop(0.2, 0.0, 1.0, 1.0), isFlipped = false)

        val phone = pairedPhone()
        val now = System.currentTimeMillis()
        val pulled = phone.pull()
        val syncId =
            pulled
                .ofKind("image")
                .single()
                .id
                .string("syncId")!!
        val result =
            phone.push(
                listOf(
                    // unread on the phone, newer: read wins
                    record(
                        "progress",
                        ref,
                        id = json("chapterUrl" to "1"),
                        value =
                            json(
                                "chapterNumber" to 1,
                                "read" to false,
                                "lastPageRead" to 3,
                                "lastReadAt" to now,
                            ),
                    ),
                    // both changed the note: the older text is kept below the newer
                    record(
                        "note",
                        ref,
                        id = json("chapterNumber" to 1.0),
                        value = json("text" to "Phone text"),
                        updatedAt = now - hour,
                        base = 0,
                    ),
                    // an older removal loses to the PC's add
                    record(
                        "bookmark",
                        ref,
                        id = json("chapterNumber" to 2, "sceneId" to 0, "type" to "Kept"),
                        deleted = true,
                        updatedAt =
                            now - hour,
                    ),
                    // the date added is the earliest
                    record("library", ref, value = json("addedAt" to 1_600_000_000_000)),
                    // a deletion older than the PC's edit loses
                    record("image", ref, id = json("syncId" to syncId), deleted = true, updatedAt = now - hour),
                ),
            )
        assertEquals(emptyList(), result.refused)
        assertTrue(progressOf(chapterIds[0]).first)
        val merged = result.merged.associateBy { it.kind }
        assertEquals(true, merged.getValue("progress").value!!.bool("read"))
        val text = note(mangaId, 1.0)!!
        assertTrue(text.startsWith("PC text\n\nOther version (Phone, "), text)
        assertTrue(text.endsWith("):\nPhone text"), text)
        assertEquals(text, merged.getValue("note").value!!.string("text"))
        assertEquals(setOf(typeId), BookmarkRepository.bookmarks(1, listOf(mangaId)).single().typeIds)
        assertFalse(merged.getValue("bookmark").deleted)
        assertEquals(
            1_600_000_000,
            transaction {
                MangaUserTable.selectAll().where { MangaUserTable.manga eq mangaId }.single()[MangaUserTable.inLibraryAt]
            },
        )
        assertEquals(ImageCrop(0.2, 0.0, 1.0, 1.0), MemoryRepository.image(1, image.id)!!.crop)
        assertFalse(merged.getValue("image").deleted)

        // run again, nothing changes: the merged note isn't merged twice
        val again =
            phone.push(
                listOf(
                    record(
                        "note",
                        ref,
                        id = json("chapterNumber" to 1.0),
                        value = json("text" to "Phone text"),
                        updatedAt =
                            now - hour,
                        base = 0,
                    ),
                ),
            )
        assertEquals(text, note(mangaId, 1.0))
        assertEquals(
            text,
            again.merged
                .single()
                .value!!
                .string("text"),
        )
    }

    @Test
    fun aPhoneWithAWrongClockIsCorrected() {
        val (mangaId, ref) = entry("Clockwork Series")
        MemoryRepository.setNote(1, mangaId, 1.0, "PC version")
        val phone = pairedPhone()
        phone.clock = { System.currentTimeMillis() - 2 * hour }
        val base =
            phone
                .pull()
                .ofKind("note")
                .single()
                .change
        Thread.sleep(5)
        // "just now" by the phone's slow clock is newer than the PC's edit
        phone.push(
            listOf(
                record(
                    "note",
                    ref,
                    id = json("chapterNumber" to 1.0),
                    value = json("text" to "Phone version"),
                    updatedAt = phone.clock(),
                    base = base,
                ),
            ),
        )
        assertEquals("Phone version", note(mangaId, 1.0))
    }

    @Test
    fun aDeletedCategoryComesBackWhenAnEntryWasAddedLater() {
        val (mangaId, ref) = entry("Categorised Series")
        val now = System.currentTimeMillis()
        val reading = Category.createCategory(1, "Reading")
        val unused = Category.createCategory(1, "Unused")
        CategoryManga.addMangaToCategory(1, mangaId, reading)
        transaction {
            CategoryTable.update({ CategoryTable.user eq 1 }) { it[lastModifiedAt] = (now - 2 * hour) / 1000 }
            MangaUserTable.update({ MangaUserTable.manga eq mangaId }) { it[lastModifiedAt] = now / 1000 }
        }
        val phone = pairedPhone()
        phone.pull()
        val result =
            phone.push(
                listOf(
                    record("category", id = json("name" to "Reading"), deleted = true, updatedAt = now - hour),
                    record("category", id = json("name" to "Unused"), deleted = true, updatedAt = now - hour),
                ),
            )
        val names = Category.getCategoryList(1).map { it.name }
        assertTrue("Reading" in names, names.toString())
        assertFalse("Unused" in names, names.toString())
        assertEquals(listOf("category"), result.merged.map { it.kind })
        assertEquals(reading, Category.getCategoryList(1).single { it.name == "Reading" }.id)
        assertTrue(unused > 0)
        // an entry the phone added to a category the PC deleted before brings it back
        phone.push(listOf(record("categoryEntry", ref, id = json("category" to "Unused"), updatedAt = System.currentTimeMillis())))
        assertTrue("Unused" in Category.getCategoryList(1).map { it.name })
    }

    @Test
    fun deletionsArePulledAsTombstonesAndOldPhonesMergeEverything() {
        val (mangaId, ref) = entry("Fading Series")
        MemoryRepository.setNote(1, mangaId, 3.0, "Soon gone")
        val phone = pairedPhone()
        val stale = pairedPhone("Stale phone")
        phone.pull()
        stale.pull()
        MemoryRepository.setNote(1, mangaId, 3.0, "")
        val tombstone = phone.pull().single()
        assertEquals("note", tombstone.kind)
        assertTrue(tombstone.deleted)
        assertNull(tombstone.value)
        assertEquals(ref.copy(title = ref.title), tombstone.entry)
        assertEquals(3.0, tombstone.id.double("chapterNumber"))

        // a year later the tombstone is gone; a phone that didn't pull it merges everything
        val later = System.currentTimeMillis() + DuskreaderSync.YEAR_MILLIS + 24 * hour
        DuskreaderSync.clock = { later }
        assertEquals(emptyList(), phone.pull())
        assertTrue(transaction { DuskreaderSyncRecordTable.selectAll().none { it[DuskreaderSyncRecordTable.deleted] } })
        stale.cursor = 1
        val page = stale.pullPage()
        assertTrue(page.full)
        assertTrue(page.records.isNotEmpty())
    }

    @Test
    fun aRoundCutOffHalfwayCanRunAgain() {
        val (mangaId, ref) = entry("Interrupted Series")
        chapters(mangaId, 2)
        val phone = pairedPhone()
        phone.pull()
        val batch =
            listOf(
                record("note", ref, id = json("chapterNumber" to 2.0), value = json("text" to "Once only")),
                record("bookmark", ref, id = json("chapterNumber" to 2.0, "sceneId" to 0, "type" to "")),
                record(
                    "progress",
                    ref,
                    id = json("chapterUrl" to "2"),
                    value =
                        json(
                            "chapterNumber" to 2,
                            "read" to false,
                            "lastPageRead" to 7,
                            "lastReadAt" to 1_700_000_900_000,
                        ),
                ),
            )
        val cursorBefore = phone.cursor
        phone.push(batch)
        val numbers = changeNumbers()
        // the phone didn't get the answer, so it sends the same again from the same cursor
        phone.cursor = cursorBefore
        val again = phone.push(batch)
        assertEquals(emptyList(), again.merged)
        assertEquals(numbers, changeNumbers())
        assertEquals("Once only", note(mangaId, 2.0))
        assertEquals(1, BookmarkRepository.bookmarks(1, listOf(mangaId)).size)

        // a pull that wasn't stored comes again the same
        MemoryRepository.setNote(1, mangaId, 1.0, "New on the PC")
        val first = phone.pullPage()
        val second = phone.pullPage()
        assertEquals(first.records, second.records)
        assertEquals(1, first.records.size)
        // paging: one record a page until all came
        MemoryRepository.setNote(1, mangaId, 2.0, "Changed on the PC")
        val paged = phone.pull(limit = 1)
        assertEquals(2, paged.size)
    }

    @Test
    fun twoPhonesSeeEachOthersChanges() {
        val (mangaId, ref) = entry("Twin Series")
        val first = pairedPhone("First phone")
        val second = pairedPhone("Second phone")
        first.pull()
        second.pull()
        first.push(listOf(record("bookmark", ref, id = json("chapterNumber" to 5, "sceneId" to 901, "type" to ""))))
        val got = second.pull().ofKind("bookmark").single()
        assertEquals(901L, got.id.long("sceneId"))
        assertEquals(emptyList(), first.pull().ofKind("bookmark"))
        assertEquals(1, BookmarkRepository.bookmarks(1, listOf(mangaId)).size)

        second.push(listOf(record("bookmark", ref, id = json("chapterNumber" to 5, "sceneId" to 901, "type" to ""), deleted = true)))
        assertEquals(emptyList(), BookmarkRepository.bookmarks(1, listOf(mangaId)))
        val removed = first.pull().ofKind("bookmark").single()
        assertTrue(removed.deleted)
        assertEquals(901L, removed.id.long("sceneId"))
        val events = status()["events"] as List<*>
        assertTrue(events.any { (it as Map<*, *>)["type"] == "synced" && it["device"] == "Second phone" })
    }

    @Test
    fun progressForAnUnknownSourceWaitsForItsChapters() {
        val ref = SyncEntryRef("987654321", "/made-up/series", "Made-up Elsewhere")
        val phone = pairedPhone()
        phone.pull()
        val result =
            phone.push(
                listOf(
                    record("library", ref, value = json("addedAt" to 1_650_000_000_000)),
                    record(
                        "progress",
                        ref,
                        id = json("chapterUrl" to "/made-up/ch-3"),
                        value =
                            json(
                                "chapterNumber" to 3,
                                "read" to true,
                                "lastPageRead" to 0,
                                "lastReadAt" to 1_700_000_000_000,
                            ),
                    ),
                    record(
                        "progress",
                        ref,
                        id = json("chapterUrl" to "/other-url/ch-5"),
                        value =
                            json(
                                "chapterNumber" to 5,
                                "read" to false,
                                "lastPageRead" to 4,
                                "lastReadAt" to 1_700_000_000_000,
                            ),
                    ),
                    record("note", ref, id = json("chapterNumber" to 3), value = json("text" to "Shows at once")),
                ),
            )
        assertEquals(emptyList(), result.refused)
        val mangaId =
            transaction {
                MangaTable
                    .selectAll()
                    .where { MangaTable.sourceReference eq 987654321L }
                    .single()[MangaTable.id]
                    .value
            }
        assertEquals("Shows at once", note(mangaId, 3.0))
        val waiting = status()
        assertEquals(2, waiting["pending"])
        val sources = (waiting["sourcesToInstall"] as List<*>).map { it as Map<*, *> }
        assertTrue(
            sources.any { it["sourceId"] == "987654321" && (it["titles"] as List<*>).contains("Made-up Elsewhere") },
            sources.toString(),
        )

        // the source lists its chapters (with other urls for chapter 5): the progress is applied at the next round
        val chapterIds = chapters(mangaId, 5, urlPrefix = "/made-up/ch-")
        phone.pull()
        assertTrue(progressOf(chapterIds[2]).first)
        assertEquals(4, progressOf(chapterIds[4]).second)
        assertEquals(0, status()["pending"])
    }

    @Test
    fun badImageFilesAreRefused() {
        val (_, ref) = entry("Picture Series")
        val phone = pairedPhone()
        phone.pull()
        val good = png(4)
        val sha = SyncKeys.sha256(good)
        phone.push(
            listOf(
                record(
                    "image",
                    ref,
                    id = json("syncId" to UUID.randomUUID().toString()),
                    value =
                        json(
                            "sha256" to sha,
                            "chapterNumber" to 1,
                            "crop" to json("left" to 0, "top" to 0, "right" to 1, "bottom" to 1),
                            "flipped" to false,
                        ),
                ),
            ),
        )
        assertEquals("wrong-hash", phone.putImage(sha, png(5)).error())
        assertEquals(400, phone.putImage(sha, png(5)).status)
        val notImage = "not an image at all".toByteArray()
        assertEquals("not-an-image", phone.putImage(SyncKeys.sha256(notImage), notImage).error())
        val huge = ByteArray(ImageStore.MAX_BYTES + 1).also { png(6).copyInto(it) }
        val tooLarge = phone.putImage(SyncKeys.sha256(huge), huge)
        assertEquals(413, tooLarge.status)
        val unexpected = png(7)
        assertEquals(409, phone.putImage(SyncKeys.sha256(unexpected), unexpected).status)
        assertEquals(0, transaction { DuskreaderChapterImageTable.selectAll().count() })
        assertEquals(204, phone.putImage(sha, good).status)
        assertEquals(1, transaction { DuskreaderChapterImageTable.selectAll().count() })
        // a crop outside the image is refused
        val refused =
            phone.push(
                listOf(
                    record(
                        "image",
                        ref,
                        id = json("syncId" to UUID.randomUUID().toString()),
                        value =
                            json(
                                "sha256" to sha,
                                "chapterNumber" to 1,
                                "crop" to json("left" to 0.9, "top" to 0, "right" to 0.1, "bottom" to 1),
                            ),
                    ),
                    record("nonsense", ref),
                    record("note", null, id = json("chapterNumber" to 1), value = json("text" to "No entry")),
                ),
            )
        assertEquals(listOf("bad-crop", "unknown-kind", "no-entry"), refused.refused.map { it.reason })
        val events = (status()["events"] as List<*>).map { (it as Map<*, *>)["type"] }
        assertTrue("image-refused" in events)
    }

    @Test
    fun noUserSeesAnotherUsersData() {
        val otherId = createTestUser("made-up-second-${System.nanoTime()}")
        val other = UserType.User(otherId, emptyList())
        val (mangaId, ref) = entry("Private Series")
        MemoryRepository.setNote(1, mangaId, 1.0, "The first user's note")
        BookmarkRepository.setBookmark(1, BookmarkTarget(mangaId, 1.0), setOf(BookmarkRepository.favoriteTypeId()))
        val imageBytes = png(8)
        MemoryRepository.addImage(1, mangaId, 1.0, imageBytes)
        val mine = pairedPhone("First user's phone")
        mine.pull()

        val theirs = pairedPhone("Second user's phone", user = other)
        val pulled = theirs.pull()
        assertTrue(pulled.none { it.kind in setOf("note", "bookmark", "image", "library", "progress") }, pulled.toString())
        assertEquals(404, theirs.getImage(SyncKeys.sha256(imageBytes)).status)
        assertEquals(listOf(SyncKeys.sha256(imageBytes)), theirs.missing(listOf(SyncKeys.sha256(imageBytes))))
        // a note of their own on the same series leaves the first user's alone
        theirs.push(listOf(record("note", ref, id = json("chapterNumber" to 1.0), value = json("text" to "The second user's note"))))
        assertEquals("The first user's note", note(mangaId, 1.0))
        assertEquals("The second user's note", note(mangaId, 1.0, otherId))
        assertEquals(emptyList(), mine.pull().ofKind("note"))
        val theirDevices = gql("{ duskreaderSyncDevices { name } }", user = other).dataPath("duskreaderSyncDevices") as List<*>
        assertEquals(listOf("Second user's phone"), theirDevices.map { (it as Map<*, *>)["name"] })
        // a file the first user has can't be claimed by the second user's records
        val claimed =
            theirs.push(
                listOf(
                    record(
                        "image",
                        ref,
                        id = json("syncId" to UUID.randomUUID().toString()),
                        value = json("sha256" to SyncKeys.sha256(imageBytes), "chapterNumber" to 1, "flipped" to false),
                    ),
                ),
            )
        assertEquals(listOf(SyncKeys.sha256(imageBytes)), claimed.needFiles)
        assertEquals(emptyList(), MemoryRepository.images(otherId))
    }

    @Test
    fun theFirstRoundOnlyAddsAndUpdatesAfterABackup() {
        val (mangaId, ref) = entry("Careful Series")
        MemoryRepository.setNote(1, mangaId, 1.0, "Kept through the first round")
        MemoryRepository.setNote(1, mangaId, 2.0, "Deleted before the phone came")
        MemoryRepository.setNote(1, mangaId, 2.0, "")
        val older = pairedPhone("Older phone")
        older.pull()
        val phone = pairedPhone("New phone", firstRoundDone = false)
        // a first pull gets no tombstones
        val pulled = phone.pull()
        assertTrue(pulled.none { it.deleted }, pulled.toString())
        assertEquals(listOf(1.0), pulled.ofKind("note").map { it.id.double("chapterNumber") })
        val backups =
            SyncBackups.directory
                .listFiles()
                .orEmpty()
                .map { it.name }
        val first =
            phone.push(
                listOf(
                    record("note", ref, id = json("chapterNumber" to 1.0), deleted = true),
                    record("note", ref, id = json("chapterNumber" to 3.0), value = json("text" to "Added in the first round")),
                ),
            )
        assertEquals(listOf(SyncRefused(0, "first-round")), first.refused)
        assertEquals("Kept through the first round", note(mangaId, 1.0))
        assertEquals("Added in the first round", note(mangaId, 3.0))
        // the backup was made before: Suwayomi's and ours
        val made =
            SyncBackups.directory
                .listFiles()
                .orEmpty()
                .map { it.name } - backups.toSet()
        assertTrue(made.any { it.startsWith("suwayomi-user1-") && it.endsWith(".tachibk") }, made.toString())
        val ours = made.single { it.startsWith("duskreader-user1-") }
        assertTrue(File(SyncBackups.directory, ours).readText().contains("Kept through the first round"))
        // from the second round on, deletions count
        phone.push(listOf(record("note", ref, id = json("chapterNumber" to 1.0), deleted = true)))
        assertNull(note(mangaId, 1.0))
        assertTrue(older.pull().ofKind("note").any { it.deleted && it.id.double("chapterNumber") == 1.0 })
    }

    @Test
    fun recordsCarryWhatThePhoneNeedsToFindThem() {
        val (mangaId, _) = entry("Shape Series")
        MemoryRepository.setNote(1, mangaId, 7.1, "Seven point one")
        val phone = pairedPhone()
        val note = phone.pull().ofKind("note").single()
        val raw = syncJson.encodeToString(SyncRecordDto.serializer(), note)
        assertTrue(raw.contains("\"source\":\"1\""), raw)
        assertEquals(7.1, note.id.double("chapterNumber"))
        assertEquals(SyncKeys.key(suwayomi.tachidesk.duskreader.sync.SyncKind.NOTE, note.entry, note.id), note.key)
    }
}
