/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

// Feature 12: uploading the library and sending the chapters read, end to end through GraphQL, against the stand-in
// PornhwaDB inside the test JVM. Made-up data only.

import kotlinx.coroutines.runBlocking
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.neq
import org.jetbrains.exposed.v1.jdbc.deleteAll
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.insertAndGetId
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import org.jetbrains.exposed.v1.jdbc.update
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeAll
import org.junit.jupiter.api.BeforeEach
import suwayomi.tachidesk.duskreader.saved.DuskreaderUserSettingTable
import suwayomi.tachidesk.duskreader.upload.DuskreaderPornhwaDbUploadRunTable
import suwayomi.tachidesk.duskreader.upload.PornhwaDbReadingSync
import suwayomi.tachidesk.duskreader.upload.PornhwaDbServiceMatcher
import suwayomi.tachidesk.duskreader.upload.PornhwaDbTrackingClient
import suwayomi.tachidesk.duskreader.upload.PornhwaDbUploadPhase
import suwayomi.tachidesk.duskreader.upload.PornhwaDbUploadRepository
import suwayomi.tachidesk.duskreader.upload.PornhwaDbUploadRun
import suwayomi.tachidesk.duskreader.upload.PornhwaDbUploads
import suwayomi.tachidesk.manga.impl.Category
import suwayomi.tachidesk.manga.model.table.CategoryMangaTable
import suwayomi.tachidesk.manga.model.table.CategoryTable
import suwayomi.tachidesk.manga.model.table.ChapterTable
import suwayomi.tachidesk.manga.model.table.ChapterUserTable
import suwayomi.tachidesk.manga.model.table.MangaTable
import suwayomi.tachidesk.server.user.UserType
import suwayomi.tachidesk.test.GraphQLTest
import suwayomi.tachidesk.test.clearTables
import suwayomi.tachidesk.test.createChapters
import suwayomi.tachidesk.test.createLibraryManga
import suwayomi.tachidesk.test.ensureDefaultCategory
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.milliseconds

class PornhwaDbUploadGraphQLTest : GraphQLTest() {
    private val server = FakePornhwaDbServer()
    private val tracking = FakePornhwaDbTracking()
    private var previousBaseUrl: String? = null
    private val originalDependencies = PornhwaDbUploads.dependencies

    /**
     * Its own network client, so neither the limit of 90 requests a minute nor the limit on changes is shared with the
     * other test classes (they use the first version's shared client), and quick retries.
     */
    private val httpClient = PornhwaDbClient.newHttpClient()

    /** Matches titles and stores matches as the series page does, on this class's own client. */
    private val service = PornhwaDbService(PornhwaDbClient(client = httpClient), PornhwaDbApiKeyStore)

    /** Title → manga id of the made-up library. */
    private val ids = mutableMapOf<String, Int>()

    @BeforeAll
    fun pointAtTheStandIn() {
        previousBaseUrl = System.getProperty(PornhwaDbConfig.BASE_URL_PROPERTY)
        System.setProperty(PornhwaDbConfig.BASE_URL_PROPERTY, server.baseUrl)
        server.handler = { tracking.reply(it) ?: FakePornhwaDbServer.catalogue(it) }
        PornhwaDbUploads.dependencies =
            originalDependencies.copy(
                api =
                    PornhwaDbTrackingClient(
                        PornhwaDbFeatureRequests(PornhwaDbClient(client = httpClient), PornhwaDbFeatureRequests.withWriteLimit(httpClient)),
                    ),
                matcher = PornhwaDbServiceMatcher { service },
                connectionRetryDelay = 50.milliseconds,
            )
        // jobs made before keep the dependencies they were made with
        runBlocking { PornhwaDbUploads.clear() }
        PornhwaDbApiKeyStore.remove()
    }

    @AfterAll
    fun stopTheStandIn() {
        server.close()
        PornhwaDbApiKeyStore.remove()
        PornhwaDbUploads.dependencies = originalDependencies
        previousBaseUrl?.let { System.setProperty(PornhwaDbConfig.BASE_URL_PROPERTY, it) }
            ?: System.clearProperty(PornhwaDbConfig.BASE_URL_PROPERTY)
    }

    /**
     * Harbor Lights (read 2 of 3), Moonlit Workshop (5 of 10), Quiet Garden (1 of 2, unknown to PornhwaDB), Twin Rivers
     * (1 of 2, two series share the title) and Stone Bridge (nothing read, so left out).
     */
    @BeforeEach
    fun createLibrary() {
        ensureDefaultCategory(1)
        entry("Harbor Lights", chapters = 3, read = 2)
        entry("Moonlit Workshop", chapters = 10, read = 5)
        entry("Quiet Garden", chapters = 2, read = 1)
        entry("Twin Rivers", chapters = 2, read = 1)
        entry("Stone Bridge", chapters = 2, read = 0)
        setKey()
        server.requests.clear()
    }

    @AfterEach
    fun cleanUp() {
        runBlocking { PornhwaDbUploads.clear() }
        server.handler = { tracking.reply(it) ?: FakePornhwaDbServer.catalogue(it) }
        server.requests.clear()
        tracking.reset()
        PornhwaDbClient.sharedRateGate.clear()
        PornhwaDbApiKeyStore.remove()
        transaction {
            PornhwaDbMatchTable.deleteAll()
            DuskreaderPornhwaDbUploadRunTable.deleteAll()
            DuskreaderUserSettingTable.deleteAll()
            CategoryMangaTable.deleteAll()
            CategoryTable.deleteWhere { CategoryTable.isDefaultCategory neq true }
        }
        clearTables(ChapterTable, MangaTable)
        ids.clear()
    }

    private fun entry(
        title: String,
        chapters: Int,
        read: Int,
    ) {
        val mangaId = createLibraryManga(title)
        ids[title] = mangaId
        createChapters(mangaId, chapters, read = false)
        transaction {
            ChapterTable
                .select(ChapterTable.id, ChapterTable.sourceOrder)
                .where { ChapterTable.manga eq mangaId }
                .forEach { row ->
                    val number = row[ChapterTable.sourceOrder]
                    ChapterTable.update({ ChapterTable.id eq row[ChapterTable.id] }) { it[chapter_number] = number.toFloat() }
                    if (number <= read) {
                        ChapterUserTable.update({ ChapterUserTable.chapter eq row[ChapterTable.id] }) { it[isRead] = true }
                    }
                }
        }
    }

    private fun chapterId(
        title: String,
        number: Int,
    ): Int =
        transaction {
            ChapterTable
                .select(ChapterTable.id)
                .where { (ChapterTable.manga eq ids.getValue(title)) and (ChapterTable.sourceOrder eq number) }
                .first()[ChapterTable.id]
                .value
        }

    private fun setKey() {
        // stored directly: checking it would count against the 90 requests a minute every test of this class shares
        PornhwaDbApiKeyStore.set(FakePornhwaDbServer.VALID_KEY)
    }

    private val stateFields =
        """
        phase current total uploadedCount failedCount pausedUntil status missingPermission isMatching uploadCount
        titles {
            seriesId seriesTitle remoteChapter readChapter lastChapter choice choices
            readSoFar { status currentChapter isPrivate } completed { status currentChapter isPrivate }
            entries { mangaId title }
        }
        unmatched { mangaId title }
        """.trimIndent()

    private fun state(user: UserType = admin): Map<*, *> {
        val response = graphql("query { pornhwaDbUpload { $stateFields } }", user = user)
        response.assertNoErrors()
        assertFalse(response.toString().contains(FakePornhwaDbServer.VALID_KEY))
        return response.dataPath("pornhwaDbUpload") as Map<*, *>
    }

    private fun mutate(
        name: String,
        extraInput: String = "",
        variables: Map<String, Any?> = emptyMap(),
        declarations: String = "",
        user: UserType = admin,
    ) = graphql(
        """mutation$declarations { $name(input: { clientMutationId: "test" $extraInput }) { accepted upload { $stateFields } } }""",
        variables,
        user,
    )

    private fun accepted(
        name: String,
        extraInput: String = "",
        variables: Map<String, Any?> = emptyMap(),
        declarations: String = "",
    ): Map<*, *> {
        val response = mutate(name, extraInput, variables, declarations)
        response.assertNoErrors()
        assertEquals(true, response.dataPath(name, "accepted"), "$name wasn't accepted")
        return response.dataPath(name, "upload") as Map<*, *>
    }

    private fun waitForPhase(
        vararg phases: PornhwaDbUploadPhase,
        timeoutMs: Long = 30_000,
    ): Map<*, *> {
        val names = phases.map { it.name }
        val end = System.currentTimeMillis() + timeoutMs
        while (true) {
            val current = state()
            if (current["phase"] in names) return current
            check(System.currentTimeMillis() < end) { "Still ${current["phase"]} instead of $names: $current" }
            Thread.sleep(50)
        }
    }

    private fun settings(user: UserType = admin): Map<*, *> {
        val response =
            graphql(
                """
                query {
                    pornhwaDbUploadSettings {
                        canUpload hasApiKey sendReadChapters keepNewEntriesPrivate totalCount includedCount
                        categories { id name isDefault count isIncluded }
                    }
                }
                """.trimIndent(),
                user = user,
            )
        response.assertNoErrors()
        return response.dataPath("pornhwaDbUploadSettings") as Map<*, *>
    }

    private fun setSettings(input: String) =
        graphql("""mutation { setPornhwaDbUploadSettings(input: { $input }) { settings { includedCount sendReadChapters } } }""")
            .also { it.assertNoErrors() }
            .dataPath("setPornhwaDbUploadSettings", "settings") as Map<*, *>

    private fun titlesOf(state: Map<*, *>) = state["titles"] as List<*>

    private fun titleOf(
        state: Map<*, *>,
        seriesId: Long,
    ) = titlesOf(state).map { it as Map<*, *> }.single { it["seriesId"].toString() == seriesId.toString() }

    private fun unmatchedTitles(state: Map<*, *>) = (state["unmatched"] as List<*>).map { (it as Map<*, *>)["title"] }

    private fun findMatches(): Map<*, *> {
        accepted("startPornhwaDbUploadMatching")
        return waitForPhase(PornhwaDbUploadPhase.REVIEW, PornhwaDbUploadPhase.FAILED)
    }

    @Test
    fun nothingIsSentToPornhwaDbUntilTheUserStarts() {
        val settings = settings()
        assertEquals(true, settings["canUpload"])
        assertEquals(false, settings["sendReadChapters"], "sending the chapters read is off by default")
        assertEquals(true, settings["keepNewEntriesPrivate"])
        assertEquals(4, settings["totalCount"], "Stone Bridge has nothing read")
        assertEquals("IDLE", state()["phase"])
        assertTrue(server.requests.isEmpty(), "asked PornhwaDB: ${server.requests}")
    }

    @Test
    fun theMatchesAreFoundAndWhatWasReadSoFarIsChosen() {
        val review = findMatches()

        assertEquals("REVIEW", review["phase"])
        assertEquals(listOf("102", "101"), titlesOf(review).map { (it as Map<*, *>)["seriesId"].toString() })
        val harbor = titleOf(review, 102)
        assertEquals("Harbor Lights", harbor["seriesTitle"])
        assertEquals(listOf(1, 2, 3), listOf(harbor["remoteChapter"], harbor["readChapter"], harbor["lastChapter"]))
        assertEquals("READ_SO_FAR", harbor["choice"])
        assertEquals(listOf("COMPLETED", "READ_SO_FAR", "NONE"), harbor["choices"])
        assertEquals(mapOf("status" to "READING", "currentChapter" to 2, "isPrivate" to false), harbor["readSoFar"])
        val moonlit = titleOf(review, 101)
        assertNull(moonlit["remoteChapter"])
        assertEquals(mapOf("status" to "READING", "currentChapter" to 5, "isPrivate" to true), moonlit["readSoFar"])
        assertEquals(mapOf("status" to "COMPLETED", "currentChapter" to 10, "isPrivate" to true), moonlit["completed"])
        assertEquals(listOf("Quiet Garden", "Twin Rivers"), unmatchedTitles(review))
        assertEquals(2, review["uploadCount"])
        assertTrue(tracking.puts.isEmpty(), "nothing is changed on PornhwaDB while finding")
        assertFalse(server.requests.any { it.query.orEmpty().contains("Stone") }, "an entry with nothing read is never sent")
        assertEquals(101L, PornhwaDbMatchRepository.get(ids.getValue("Moonlit Workshop"))?.seriesId, "matches are stored")
    }

    @Test
    fun theUserChoosesCorrectsAMatchAndUploads() {
        findMatches()
        accepted("choosePornhwaDbUpload", ", seriesId: \"102\", choice: COMPLETED")
        accepted("choosePornhwaDbUpload", ", seriesId: \"101\", choice: NONE")
        // Twin Rivers isn't matched, as two series share its title; the user picks the first
        val matched =
            accepted(
                "matchPornhwaDbUploadEntries",
                ", mangaIds: [\$mangaId], seriesId: \"105\"",
                mapOf("mangaId" to ids.getValue("Twin Rivers")),
                "(\$mangaId: Int!)",
            )
        assertEquals(listOf("105", "102", "101"), titlesOf(matched).map { (it as Map<*, *>)["seriesId"].toString() })
        assertEquals(listOf("Quiet Garden"), unmatchedTitles(matched))
        assertEquals(2, matched["uploadCount"], "Twin Rivers and Harbor Lights")
        assertEquals(105L, PornhwaDbMatchRepository.get(ids.getValue("Twin Rivers"))?.seriesId, "stored like the series page's")

        accepted("startPornhwaDbUpload")
        val done = waitForPhase(PornhwaDbUploadPhase.DONE, PornhwaDbUploadPhase.FAILED)

        assertEquals(listOf("DONE", 2, 0, 2), listOf(done["phase"], done["uploadedCount"], done["failedCount"], done["total"]))
        assertEquals(FakePornhwaDbTracking.Item("completed", 3, false), tracking.items[102])
        assertEquals(FakePornhwaDbTracking.Item("reading", 1, true), tracking.items[105])
        assertNull(tracking.items[101], "Moonlit Workshop was chosen to send nothing")
    }

    @Test
    fun choosingForAllAndMatchingAnEntryWithASeriesAlreadyListedMergesThem() {
        findMatches()
        val all = accepted("choosePornhwaDbUpload", ", choice: COMPLETED")
        assertEquals(listOf("COMPLETED", "COMPLETED"), titlesOf(all).map { (it as Map<*, *>)["choice"] })
        val merged =
            accepted(
                "matchPornhwaDbUploadEntries",
                ", mangaIds: [\$mangaId], seriesId: \"101\"",
                mapOf("mangaId" to ids.getValue("Quiet Garden")),
                "(\$mangaId: Int!)",
            )
        val moonlit = titleOf(merged, 101)
        assertEquals(listOf("Moonlit Workshop", "Quiet Garden"), (moonlit["entries"] as List<*>).map { (it as Map<*, *>)["title"] })
        assertEquals(10, moonlit["lastChapter"], "the chapters of both entries count")
    }

    @Test
    fun onlyTheChosenCategoriesAreUploaded() {
        val finished =
            transaction {
                CategoryTable
                    .insertAndGetId {
                        it[name] = "Finished"
                        it[order] = 1
                        it[user] = 1
                    }.value
            }
        transaction {
            CategoryMangaTable.insert {
                it[category] = finished
                it[manga] = ids.getValue("Harbor Lights")
                it[user] = 1
            }
        }
        val defaultId = Category.getDefaultCategoryId(1)!!
        val categories = settings()["categories"] as List<*>
        assertEquals(listOf("Default" to 3, "Finished" to 1), categories.map { (it as Map<*, *>)["name"] to it["count"] })

        assertEquals(1, setSettings("excludedCategoryIds: [$defaultId]")["includedCount"])
        val review = findMatches()

        assertEquals(listOf("102"), titlesOf(review).map { (it as Map<*, *>)["seriesId"].toString() })
        assertTrue((review["unmatched"] as List<*>).isEmpty())
        assertFalse(server.requests.any { it.query.orEmpty().contains("Moonlit") }, "titles of left-out categories aren't sent")
    }

    @Test
    fun aMissingLibraryPermissionStopsBeforeAnyTitleIsSent() {
        tracking.scopes = setOf("catalogue:read")
        val failed = findMatches()
        assertEquals(
            listOf("FAILED", "PERMISSION_MISSING", "library:read"),
            listOf(failed["phase"], failed["status"], failed["missingPermission"]),
        )
        assertEquals(listOf("/api/v1/me/tracking"), server.requests.map { it.path })
    }

    @Test
    fun withoutAKeyNothingStarts() {
        PornhwaDbApiKeyStore.remove()
        val failed = findMatches()
        assertEquals("NO_API_KEY", failed["status"])
        assertEquals(false, settings()["hasApiKey"])
        assertTrue(server.requests.isEmpty())
    }

    @Test
    fun aFailedChangeIsCountedAndTheRestGoOnWhileTooManyChangesOnlyWait() {
        findMatches()
        tracking.failingSeries += 102
        tracking.writesBeforeLimit = 0
        accepted("startPornhwaDbUpload")
        val done = waitForPhase(PornhwaDbUploadPhase.DONE, PornhwaDbUploadPhase.FAILED)
        assertEquals(listOf("DONE", 1, 1), listOf(done["phase"], done["uploadedCount"], done["failedCount"]))
        assertEquals(FakePornhwaDbTracking.Item("reading", 5, true), tracking.items[101])
        assertNull(done["pausedUntil"], "a wait under a minute isn't shown")
    }

    @Test
    fun aMissingWritePermissionStopsTheUpload() {
        findMatches()
        tracking.scopes = setOf("catalogue:read", "library:read")
        accepted("startPornhwaDbUpload")
        val failed = waitForPhase(PornhwaDbUploadPhase.DONE, PornhwaDbUploadPhase.FAILED)
        assertEquals(
            listOf("FAILED", "PERMISSION_MISSING", "library:write"),
            listOf(failed["phase"], failed["status"], failed["missingPermission"]),
        )
        assertEquals(1, server.requests.count { it.method == "PUT" }, "the other change isn't tried")
    }

    @Test
    fun cancellingWhileFindingGoesBackToTheCategories() {
        server.handler = { request ->
            if (request.path == "/api/v1/pornhwa") Thread.sleep(400)
            tracking.reply(request) ?: FakePornhwaDbServer.catalogue(request)
        }
        accepted("startPornhwaDbUploadMatching")
        val end = System.currentTimeMillis() + 10_000
        while (state()["current"] == 0 && System.currentTimeMillis() < end) Thread.sleep(20)
        val cancelled = accepted("cancelPornhwaDbUpload")
        assertEquals("IDLE", cancelled["phase"])
        assertEquals(false, mutate("startPornhwaDbUpload").dataPath("startPornhwaDbUpload", "accepted"), "nothing to upload")
    }

    @Test
    fun anUploadRunningWhenTheServerStoppedIsShownAsStopped() {
        runBlocking { PornhwaDbUploads.clear() }
        PornhwaDbUploadRepository.saveRun(1, PornhwaDbUploadRun(PornhwaDbUploadPhase.UPLOADING, 5, 2, 0, null, null))
        // what the server does at start-up, before any job exists
        PornhwaDbUploadRepository.markInterrupted()
        val stopped = state()
        assertEquals(listOf("STOPPED", 2, 5), listOf(stopped["phase"], stopped["uploadedCount"], stopped["total"]))
        assertEquals("IDLE", accepted("resetPornhwaDbUpload")["phase"])
    }

    @Test
    fun usersWithoutTheSettingsPermissionCanOnlyLook() {
        val reader = UserType.User(createTestUser("upload-reader"), emptyList())
        assertEquals(false, settings(reader)["canUpload"])
        assertEquals("IDLE", state(reader)["phase"])
        mutate("startPornhwaDbUploadMatching", user = reader).assertHasError()
        graphql("""mutation { setPornhwaDbUploadSettings(input: { sendReadChapters: true }) { clientMutationId } }""", user = reader)
            .assertHasError()
        assertTrue(server.requests.isEmpty())
    }

    @Test
    fun theChapterReadIsSentOnlyWhenTurnedOn() {
        // Moonlit Workshop is matched as by opening its series page
        runBlocking { service.series(ids.getValue("Moonlit Workshop"), refresh = false) }
        val markRead = "mutation(\$ids: [Int!]!) { updateChapters(input: { ids: \$ids, patch: { isRead: true } }) { chapters { id } } }"

        graphql(markRead, mapOf("ids" to listOf(chapterId("Moonlit Workshop", 6)))).assertNoErrors()
        Thread.sleep(500)
        assertTrue(tracking.puts.isEmpty(), "off by default")

        assertEquals(true, setSettings("sendReadChapters: true, keepNewEntriesPrivate: false")["sendReadChapters"])
        graphql(markRead, mapOf("ids" to listOf(chapterId("Moonlit Workshop", 7), chapterId("Moonlit Workshop", 8)))).assertNoErrors()
        val end = System.currentTimeMillis() + 10_000
        while (tracking.items[101] == null && System.currentTimeMillis() < end) Thread.sleep(50)
        assertEquals(FakePornhwaDbTracking.Item("reading", 8, false), tracking.items[101], "the highest chapter marked")
    }

    @Test
    fun readingAChapterWithSendingOffSendsNoRequestToPornhwaDb() {
        // a matched entry with a key saved: everything but the setting is in place
        PornhwaDbMatchRepository.link(ids.getValue("Moonlit Workshop"), 101)
        assertEquals(false, settings()["sendReadChapters"], "off by default")
        server.requests.clear()

        // the reader marks one chapter read on its last page, the chapter list several
        graphql(
            "mutation(\$id: Int!) { updateChapter(input: { id: \$id, patch: { isRead: true } }) { chapter { id } } }",
            mapOf("id" to chapterId("Moonlit Workshop", 6)),
        ).assertNoErrors()
        graphql(
            "mutation(\$ids: [Int!]!) { updateChapters(input: { ids: \$ids, patch: { isRead: true } }) { chapters { id } } }",
            mapOf("ids" to listOf(chapterId("Moonlit Workshop", 7), chapterId("Moonlit Workshop", 8))),
        ).assertNoErrors()
        // the same as the background sending itself, which returns before any request
        runBlocking { PornhwaDbReadingSync.sync(1, listOf(chapterId("Moonlit Workshop", 8))) }
        Thread.sleep(1_000)

        assertTrue(server.requests.isEmpty(), "asked PornhwaDB: ${server.requests}")
        assertTrue(tracking.puts.isEmpty())
    }

    @Test
    fun sendingTheChapterReadNeverGoesBackAndResumesAPlannedSeries() {
        setSettings("sendReadChapters: true")
        val harbor = ids.getValue("Harbor Lights")
        PornhwaDbMatchRepository.link(harbor, 102)
        tracking.items[102] = FakePornhwaDbTracking.Item("on_hold", 2, false)

        runBlocking { PornhwaDbReadingSync.sync(1, listOf(chapterId("Harbor Lights", 1))) }
        assertTrue(tracking.puts.isEmpty(), "chapter 1 is behind chapter 2")

        runBlocking { PornhwaDbReadingSync.sync(1, listOf(chapterId("Harbor Lights", 3))) }
        assertTrue(tracking.puts.isEmpty(), "chapter 3 isn't read")

        transaction { ChapterUserTable.update({ ChapterUserTable.chapter eq chapterId("Harbor Lights", 3) }) { it[isRead] = true } }
        runBlocking { PornhwaDbReadingSync.sync(1, listOf(chapterId("Harbor Lights", 3))) }
        assertEquals(FakePornhwaDbTracking.Item("reading", 3, false), tracking.items[102])
    }

    @Test
    fun theChapterReadOfAUserWithoutTheSettingsPermissionIsNotSent() {
        val readerId = createTestUser("sync-reader")
        PornhwaDbUploadRepository.saveSettings(readerId, PornhwaDbUploadRepository.settings(readerId).copy(sendReadChapters = true))
        PornhwaDbMatchRepository.link(ids.getValue("Harbor Lights"), 102)
        runBlocking { PornhwaDbReadingSync.sync(readerId, listOf(chapterId("Harbor Lights", 2))) }
        assertTrue(server.requests.isEmpty())
    }
}
