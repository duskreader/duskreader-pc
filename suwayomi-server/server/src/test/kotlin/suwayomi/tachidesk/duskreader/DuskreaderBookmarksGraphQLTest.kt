/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.neq
import org.jetbrains.exposed.v1.jdbc.deleteAll
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import org.jetbrains.exposed.v1.jdbc.update
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import suwayomi.tachidesk.duskreader.saved.DuskreaderBookmarkTable
import suwayomi.tachidesk.duskreader.saved.DuskreaderBookmarkTypeTable
import suwayomi.tachidesk.duskreader.saved.DuskreaderUserSettingTable
import suwayomi.tachidesk.duskreader.saved.normalizeChapterNumber
import suwayomi.tachidesk.manga.model.table.ChapterTable
import suwayomi.tachidesk.manga.model.table.MangaTable
import suwayomi.tachidesk.server.user.UserType
import suwayomi.tachidesk.test.GraphQLTest
import suwayomi.tachidesk.test.clearTables
import suwayomi.tachidesk.test.createChapters
import suwayomi.tachidesk.test.createLibraryManga
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** Bookmarks and bookmark types through the GraphQL API, with made-up entries. */
class DuskreaderBookmarksGraphQLTest : GraphQLTest() {
    private var mangaId = 0

    @BeforeEach
    fun createEntry() {
        mangaId = createLibraryManga("Moonlit Workshop")
        createChapters(mangaId, 5, read = false)
        // chapter numbers 1 to 5, and the third one is 7.1 (a 32-bit float in Suwayomi)
        transaction {
            ChapterTable.selectAllOf(mangaId).forEachIndexed { index, id ->
                ChapterTable.update({ ChapterTable.id eq id }) {
                    it[chapter_number] = if (index == 2) 7.1f else (index + 1).toFloat()
                }
            }
        }
    }

    @AfterEach
    fun cleanUp() {
        transaction {
            DuskreaderBookmarkTable.deleteAll()
            DuskreaderUserSettingTable.deleteAll()
            DuskreaderBookmarkTypeTable.deleteWhere { DuskreaderBookmarkTypeTable.name neq "" }
        }
        clearTables(ChapterTable, MangaTable)
    }

    private fun ChapterTable.selectAllOf(mangaId: Int): List<Int> =
        select(id)
            .where { manga eq mangaId }
            .orderBy(sourceOrder)
            .map { it[id].value }

    private fun types(user: UserType = admin): Map<*, *> {
        val response = graphql("{ duskreaderBookmarkTypes { lastTypeId types { id name isFavorite } } }", user = user)
        response.assertNoErrors()
        return response.dataPath("duskreaderBookmarkTypes") as Map<*, *>
    }

    private fun favoriteId(): Int = ((types()["types"] as List<*>).first() as Map<*, *>)["id"] as Int

    private fun setBookmark(
        chapterNumber: Double,
        sceneId: String?,
        typeIds: List<Int>,
        pickedTypeId: Int? = null,
        user: UserType = admin,
    ): Map<*, *> {
        val response =
            graphql(
                """
                mutation(${'$'}target: DuskreaderBookmarkTargetInput!, ${'$'}types: [Int!]!, ${'$'}picked: Int) {
                    setDuskreaderBookmark(input: { target: ${'$'}target, typeIds: ${'$'}types, pickedTypeId: ${'$'}picked }) {
                        lastTypeId
                        saved { mangaId bookmarks { chapterNumber sceneId typeIds } }
                    }
                }
                """.trimIndent(),
                mapOf(
                    "target" to mapOf("mangaId" to mangaId, "chapterNumber" to chapterNumber, "sceneId" to sceneId),
                    "types" to typeIds,
                    "picked" to pickedTypeId,
                ),
                user = user,
            )
        response.assertNoErrors()
        return response.dataPath("setDuskreaderBookmark") as Map<*, *>
    }

    private fun createType(name: String): Map<*, *> {
        val response =
            graphql(
                """
                mutation(${'$'}name: String!) {
                    createDuskreaderBookmarkType(input: { name: ${'$'}name }) { result type { id name } types { types { name } } }
                }
                """.trimIndent(),
                mapOf("name" to name),
            )
        response.assertNoErrors()
        return response.dataPath("createDuskreaderBookmarkType") as Map<*, *>
    }

    private fun chapterBookmarkFlags(user: UserType = admin): List<Boolean> {
        val response =
            graphql(
                "query(${'$'}id: Int!) { chapters(condition: { mangaId: ${'$'}id }, order: [{ by: SOURCE_ORDER }]) { nodes { isBookmarked } } }",
                mapOf("id" to mangaId),
                user = user,
            )
        response.assertNoErrors()
        @Suppress("UNCHECKED_CAST")
        return (response.dataPath("chapters", "nodes") as List<Map<String, Any>>).map { it["isBookmarked"] as Boolean }
    }

    @Test
    fun theFavoriteTypeExistsAndIsTheFirstLastType() {
        val types = types()
        val list = types["types"] as List<*>
        assertEquals(mapOf("id" to favoriteId(), "name" to "", "isFavorite" to true), list.first())
        assertEquals(favoriteId(), types["lastTypeId"])
    }

    @Test
    fun bookmarkingAChapterSetsSuwayomisFlagAndRemovingClearsIt() {
        val favorite = favoriteId()
        val result = setBookmark(2.0, null, listOf(favorite))
        assertEquals(
            listOf(mapOf("chapterNumber" to 2.0, "sceneId" to "0", "typeIds" to listOf(favorite))),
            (result["saved"] as Map<*, *>)["bookmarks"],
        )
        assertEquals(listOf(false, true, false, false, false), chapterBookmarkFlags())

        setBookmark(2.0, null, emptyList())
        assertEquals(listOf(false, false, false, false, false), chapterBookmarkFlags())
    }

    @Test
    fun aChapterIsFoundByNumberDespiteFloatRounding() {
        setBookmark(7.1, null, listOf(favoriteId()))
        assertEquals(listOf(false, false, true, false, false), chapterBookmarkFlags())
        assertEquals(7.1, normalizeChapterNumber(7.1f.toDouble()))
    }

    @Test
    fun scenesAreBookmarkedWithoutTouchingTheChapter() {
        val result = setBookmark(3.0, "2002", listOf(favoriteId()))
        assertEquals("2002", (((result["saved"] as Map<*, *>)["bookmarks"] as List<*>).single() as Map<*, *>)["sceneId"])
        assertEquals(listOf(false, false, false, false, false), chapterBookmarkFlags())
    }

    @Test
    fun aPickedTypeBecomesTheLastType() {
        val created = createType("Funny")
        assertEquals("CREATED", created["result"])
        val funny = (created["type"] as Map<*, *>)["id"] as Int
        val result = setBookmark(1.0, null, listOf(favoriteId(), funny), pickedTypeId = funny)
        assertEquals(funny, result["lastTypeId"])
        assertEquals(funny, types()["lastTypeId"])
        // a picked type that isn't given isn't remembered
        val other = (createType("Sad")["type"] as Map<*, *>)["id"] as Int
        assertEquals(funny, setBookmark(1.0, null, listOf(favoriteId()), pickedTypeId = other)["lastTypeId"])
    }

    @Test
    fun typeNamesAreUniqueIgnoringCaseAndMustNotBeBlank() {
        assertEquals("CREATED", createType(" Funny ")["result"])
        assertEquals("EXISTS", createType("funny")["result"])
        assertEquals("INVALID", createType("   ")["result"])
        assertEquals(
            listOf("", "Funny"),
            ((createType("x")["types"] as Map<*, *>)["types"] as List<*>).map { (it as Map<*, *>)["name"] }.take(2),
        )
    }

    @Test
    fun deletingATypeRemovesItsBookmarksButNotTheChapterFlagAndNotTheFavorite() {
        val funny = (createType("Funny")["type"] as Map<*, *>)["id"] as Int
        setBookmark(1.0, null, listOf(funny), pickedTypeId = funny)
        setBookmark(4.0, "2007", listOf(funny))
        val response =
            graphql(
                "mutation(${'$'}id: Int!) { deleteDuskreaderBookmarkType(input: { id: ${'$'}id }) { deleted types { lastTypeId } } }",
                mapOf("id" to funny),
            )
        response.assertNoErrors()
        assertEquals(true, response.dataPath("deleteDuskreaderBookmarkType", "deleted"))
        assertEquals(favoriteId(), response.dataPath("deleteDuskreaderBookmarkType", "types", "lastTypeId"))
        assertEquals(emptyList<Any>(), bookmarks())
        // chapter 1 keeps Suwayomi's bookmark, like in the Android app
        assertEquals(listOf(true, false, false, false, false), chapterBookmarkFlags())

        val favorite =
            graphql(
                "mutation(${'$'}id: Int!) { deleteDuskreaderBookmarkType(input: { id: ${'$'}id }) { deleted } }",
                mapOf("id" to favoriteId()),
            )
        assertEquals(false, favorite.dataPath("deleteDuskreaderBookmarkType", "deleted"))
    }

    private fun bookmarks(user: UserType = admin): List<*> {
        val response =
            graphql(
                "query(${'$'}id: Int!) { duskreaderSaved(mangaId: ${'$'}id) { bookmarks { chapterNumber } } }",
                mapOf("id" to mangaId),
                user = user,
            )
        response.assertNoErrors()
        return response.dataPath("duskreaderSaved", "bookmarks") as List<*>
    }

    @Test
    fun eachUserHasTheirOwnBookmarks() {
        val otherId = createTestUser("other-${System.nanoTime()}")
        val other = UserType.User(otherId, emptyList())
        setBookmark(1.0, null, listOf(favoriteId()))
        assertEquals(1, bookmarks().size)
        assertEquals(0, bookmarks(other).size)
    }

    @Test
    fun theSavedEntriesListBookmarkedEntriesWithAllTheirChapters() {
        val otherManga = createLibraryManga("Harbor Lights")
        createChapters(otherManga, 2, read = true)
        setBookmark(3.0, "2002", listOf(favoriteId()))
        // a chapter bookmarked with Suwayomi's own button is listed too
        val flagged = chapterIdOf(otherManga)
        graphql(
            "mutation(${'$'}id: Int!) { updateChapter(input: { id: ${'$'}id, patch: { isBookmarked: true } }) { clientMutationId } }",
            mapOf("id" to flagged),
        ).assertNoErrors()

        val response =
            graphql(
                "{ duskreaderSavedEntries { mangaId title chapters { chapterNumber isBookmarked } bookmarks { sceneId } details { seriesId } } }",
            )
        response.assertNoErrors()
        val entries = response.dataPath("duskreaderSavedEntries") as List<*>
        assertEquals(listOf("Harbor Lights", "Moonlit Workshop"), entries.map { (it as Map<*, *>)["title"] })
        val moonlit = entries[1] as Map<*, *>
        assertEquals(5, (moonlit["chapters"] as List<*>).size)
        assertEquals(listOf(mapOf("sceneId" to "2002")), moonlit["bookmarks"])
        assertTrue((entries[0] as Map<*, *>)["bookmarks"].let { it is List<*> && it.isEmpty() })
        assertFalse(((moonlit["chapters"] as List<*>).first() as Map<*, *>)["isBookmarked"] as Boolean)
    }

    private fun chapterIdOf(mangaId: Int): Int = transaction { ChapterTable.selectAllOf(mangaId).first() }
}
