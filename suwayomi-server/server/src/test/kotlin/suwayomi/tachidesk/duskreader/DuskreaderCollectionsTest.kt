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
import suwayomi.tachidesk.duskreader.saved.DuskreaderCollectionItemTable
import suwayomi.tachidesk.duskreader.saved.DuskreaderCollectionTable
import suwayomi.tachidesk.duskreader.saved.DuskreaderUserSettingTable
import suwayomi.tachidesk.manga.model.table.ChapterTable
import suwayomi.tachidesk.manga.model.table.MangaTable
import suwayomi.tachidesk.server.user.UserType
import suwayomi.tachidesk.test.GraphQLTest
import suwayomi.tachidesk.test.clearTables
import suwayomi.tachidesk.test.createChapters
import suwayomi.tachidesk.test.createLibraryManga
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** Collections of bookmarked chapters and scenes through the GraphQL API, with made-up entries. */
class DuskreaderCollectionsTest : GraphQLTest() {
    private var mangaId = 0
    private var otherMangaId = 0

    @BeforeEach
    fun createEntries() {
        mangaId = createLibraryManga("Moonlit Workshop")
        createChapters(mangaId, 5, read = false)
        otherMangaId = createLibraryManga("Harbor Lights")
        createChapters(otherMangaId, 3, read = false)
        // chapter numbers 1 to n, in source order
        transaction {
            listOf(mangaId, otherMangaId).forEach { manga ->
                ChapterTable
                    .select(ChapterTable.id)
                    .where { ChapterTable.manga eq manga }
                    .orderBy(ChapterTable.sourceOrder)
                    .map { it[ChapterTable.id].value }
                    .forEachIndexed { index, id ->
                        ChapterTable.update({ ChapterTable.id eq id }) { it[chapter_number] = (index + 1).toFloat() }
                    }
            }
        }
    }

    @AfterEach
    fun cleanUp() {
        transaction {
            DuskreaderCollectionItemTable.deleteAll()
            DuskreaderCollectionTable.deleteAll()
            DuskreaderBookmarkTable.deleteAll()
            DuskreaderUserSettingTable.deleteAll()
            DuskreaderBookmarkTypeTable.deleteWhere { DuskreaderBookmarkTypeTable.name neq "" }
        }
        clearTables(ChapterTable, MangaTable)
    }

    // --- helpers ------------------------------------------------------------------------------------------------------

    private fun target(
        chapterNumber: Double,
        sceneId: String? = null,
        manga: Int = mangaId,
    ) = mapOf("mangaId" to manga, "chapterNumber" to chapterNumber, "sceneId" to sceneId)

    private fun call(
        query: String,
        variables: Map<String, Any?>,
        field: String,
        user: UserType = admin,
    ): Map<*, *> {
        val response = graphql(query, variables, user = user)
        response.assertNoErrors()
        return response.dataPath(field) as Map<*, *>
    }

    private fun create(
        name: String,
        targets: List<Map<String, Any?>> = emptyList(),
        user: UserType = admin,
    ): Map<*, *> =
        call(
            """
            mutation(${'$'}name: String!, ${'$'}targets: [DuskreaderBookmarkTargetInput!]) {
                createDuskreaderCollection(input: { name: ${'$'}name, targets: ${'$'}targets }) {
                    result
                    collection { id name }
                    saved { mangaId bookmarks { chapterNumber sceneId typeIds } }
                }
            }
            """.trimIndent(),
            mapOf("name" to name, "targets" to targets),
            "createDuskreaderCollection",
            user,
        )

    private fun createId(name: String): Int = (create(name)["collection"] as Map<*, *>)["id"] as Int

    private fun rename(
        id: Int,
        name: String,
        user: UserType = admin,
    ): String =
        call(
            """
            mutation(${'$'}id: Int!, ${'$'}name: String!) {
                renameDuskreaderCollection(input: { id: ${'$'}id, name: ${'$'}name }) { result }
            }
            """.trimIndent(),
            mapOf("id" to id, "name" to name),
            "renameDuskreaderCollection",
            user,
        )["result"] as String

    private fun add(
        id: Int,
        targets: List<Map<String, Any?>>,
        user: UserType = admin,
    ): Map<*, *> =
        call(
            """
            mutation(${'$'}id: Int!, ${'$'}targets: [DuskreaderBookmarkTargetInput!]!) {
                addToDuskreaderCollection(input: { id: ${'$'}id, targets: ${'$'}targets }) {
                    added
                    saved { mangaId bookmarks { chapterNumber sceneId typeIds } }
                }
            }
            """.trimIndent(),
            mapOf("id" to id, "targets" to targets),
            "addToDuskreaderCollection",
            user,
        )

    private fun reorderItems(
        id: Int,
        targets: List<Map<String, Any?>>,
    ) {
        call(
            """
            mutation(${'$'}id: Int!, ${'$'}targets: [DuskreaderBookmarkTargetInput!]!) {
                reorderDuskreaderCollectionItems(input: { id: ${'$'}id, targets: ${'$'}targets }) { clientMutationId }
            }
            """.trimIndent(),
            mapOf("id" to id, "targets" to targets),
            "reorderDuskreaderCollectionItems",
        )
    }

    /** name → its items as "mangaId/chapter/scene", in the user's order. */
    private fun collections(user: UserType = admin): List<Pair<String, List<String>>> {
        val response = graphql("{ duskreaderCollections { id name items { mangaId chapterNumber sceneId } } }", user = user)
        response.assertNoErrors()
        return (response.dataPath("duskreaderCollections") as List<*>).map { collection ->
            collection as Map<*, *>
            collection["name"] as String to
                (collection["items"] as List<*>).map { item ->
                    item as Map<*, *>
                    "${if (item["mangaId"] == mangaId) "M" else "H"}/${item["chapterNumber"]}/${item["sceneId"]}"
                }
        }
    }

    private fun typeIds(): Pair<Int, Int> {
        val response = graphql("{ duskreaderBookmarkTypes { lastTypeId types { id isFavorite } } }")
        response.assertNoErrors()
        val favorite =
            (response.dataPath("duskreaderBookmarkTypes", "types") as List<*>)
                .map { it as Map<*, *> }
                .first { it["isFavorite"] == true }["id"] as Int
        return favorite to response.dataPath("duskreaderBookmarkTypes", "lastTypeId") as Int
    }

    private fun createType(name: String): Int {
        val response =
            graphql(
                "mutation(${'$'}name: String!) { createDuskreaderBookmarkType(input: { name: ${'$'}name }) { type { id } } }",
                mapOf("name" to name),
            )
        response.assertNoErrors()
        return response.dataPath("createDuskreaderBookmarkType", "type", "id") as Int
    }

    private fun setBookmark(
        target: Map<String, Any?>,
        typeIds: List<Int>,
        pickedTypeId: Int? = null,
        user: UserType = admin,
    ) {
        graphql(
            """
            mutation(${'$'}target: DuskreaderBookmarkTargetInput!, ${'$'}types: [Int!]!, ${'$'}picked: Int) {
                setDuskreaderBookmark(input: { target: ${'$'}target, typeIds: ${'$'}types, pickedTypeId: ${'$'}picked }) { lastTypeId }
            }
            """.trimIndent(),
            mapOf("target" to target, "types" to typeIds, "picked" to pickedTypeId),
            user = user,
        ).assertNoErrors()
    }

    private fun bookmarkTypesOf(
        chapterNumber: Double,
        sceneId: String = "0",
        user: UserType = admin,
    ): List<*>? {
        val response =
            graphql(
                "query(${'$'}id: Int!) { duskreaderSaved(mangaId: ${'$'}id) { bookmarks { chapterNumber sceneId typeIds } } }",
                mapOf("id" to mangaId),
                user = user,
            )
        response.assertNoErrors()
        return (response.dataPath("duskreaderSaved", "bookmarks") as List<*>)
            .map { it as Map<*, *> }
            .find { it["chapterNumber"] == chapterNumber && it["sceneId"] == sceneId }
            ?.get("typeIds") as List<*>?
    }

    private fun otherUser(): UserType = UserType.User(createTestUser("other-${System.nanoTime()}"), emptyList())

    // --- tests --------------------------------------------------------------------------------------------------------

    @Test
    fun namesAreUniqueIgnoringCaseAndMustNotBeBlank() {
        assertEquals("DONE", create(" Rainy days ")["result"])
        assertEquals("EXISTS", create("rainy DAYS")["result"])
        assertNull(create("rainy DAYS")["collection"])
        assertEquals("INVALID", create("   ")["result"])
        assertEquals("INVALID", create("x".repeat(101))["result"])

        val festivals = createId("Festivals")
        assertEquals("EXISTS", rename(festivals, "Rainy Days"))
        // its own name in another case is fine
        assertEquals("DONE", rename(festivals, "FESTIVALS"))
        assertEquals(listOf("Rainy days", "FESTIVALS"), collections().map { it.first })
    }

    @Test
    fun collectionsAndTheirItemsKeepTheUsersOrder() {
        val a = createId("A")
        val b = createId("B")
        val c = createId("C")
        assertEquals(listOf("A", "B", "C"), collections().map { it.first })

        call(
            "mutation(${'$'}ids: [Int!]!) { reorderDuskreaderCollections(input: { ids: ${'$'}ids }) { collections { name } } }",
            mapOf("ids" to listOf(c, a, b)),
            "reorderDuskreaderCollections",
        )
        assertEquals(listOf("C", "A", "B"), collections().map { it.first })
        // a collection missing from the list keeps its place after the listed ones
        call(
            "mutation(${'$'}ids: [Int!]!) { reorderDuskreaderCollections(input: { ids: ${'$'}ids }) { collections { name } } }",
            mapOf("ids" to listOf(b)),
            "reorderDuskreaderCollections",
        )
        assertEquals(listOf("B", "C", "A"), collections().map { it.first })
        // a new one goes at the end
        createId("D")
        assertEquals(listOf("B", "C", "A", "D"), collections().map { it.first })

        add(a, listOf(target(3.0), target(1.0, "2001"), target(2.0, manga = otherMangaId)))
        // adding again changes nothing; 2.00001 is chapter 2 after rounding
        add(a, listOf(target(3.0), target(2.00001, manga = otherMangaId)))
        assertEquals(listOf("M/3.0/0", "M/1.0/2001", "H/2.0/0"), collections().first { it.first == "A" }.second)

        reorderItems(a, listOf(target(2.0, manga = otherMangaId), target(3.0), target(1.0, "2001")))
        assertEquals(listOf("H/2.0/0", "M/3.0/0", "M/1.0/2001"), collections().first { it.first == "A" }.second)
    }

    @Test
    fun addingSomethingNotBookmarkedBookmarksItWithTheLastUsedType() {
        val (favorite, _) = typeIds()
        val funny = createType("Funny")
        // picking Funny for chapter 1 makes it the type used last
        setBookmark(target(1.0), listOf(funny), pickedTypeId = funny)
        setBookmark(target(4.0), listOf(favorite))
        val id = createId("Best parts")

        val result = add(id, listOf(target(2.0), target(3.0, "2002"), target(4.0)))
        assertEquals(true, result["added"])
        assertEquals(listOf(funny), bookmarkTypesOf(2.0))
        assertEquals(listOf(funny), bookmarkTypesOf(3.0, "2002"))
        // already bookmarked: its types stay
        assertEquals(listOf(favorite), bookmarkTypesOf(4.0))
        // the payload has the new bookmarks
        val bookmarks = ((result["saved"] as List<*>).single() as Map<*, *>)["bookmarks"] as List<*>
        assertEquals(4, bookmarks.size)
        // a chapter bookmarked this way gets Suwayomi's bookmark too
        val flags =
            graphql(
                """
                query(${'$'}id: Int!) {
                    chapters(condition: { mangaId: ${'$'}id }, order: [{ by: SOURCE_ORDER }]) { nodes { isBookmarked } }
                }
                """.trimIndent(),
                mapOf("id" to mangaId),
            )
        flags.assertNoErrors()
        assertEquals(
            listOf(true, true, false, true, false),
            (flags.dataPath("chapters", "nodes") as List<*>).map { (it as Map<*, *>)["isBookmarked"] },
        )

        // creating a collection with targets bookmarks them the same way
        val created = create("Chapter five", listOf(target(5.0)))
        assertEquals("DONE", created["result"])
        assertEquals(listOf(funny), bookmarkTypesOf(5.0))
        assertEquals(listOf("M/5.0/0"), collections().first { it.first == "Chapter five" }.second)
    }

    @Test
    fun aBookmarkThatLosesItsLastTypeLeavesEveryCollection() {
        val (favorite, _) = typeIds()
        val first = createId("First")
        val second = createId("Second")
        add(first, listOf(target(1.0), target(2.0), target(3.0, "2002")))
        add(second, listOf(target(1.0), target(3.0, "2002")))

        // taking one type away while another stays keeps it in
        val funny = createType("Funny")
        setBookmark(target(1.0), listOf(favorite, funny))
        setBookmark(target(1.0), listOf(funny))
        assertEquals(listOf("M/1.0/0", "M/2.0/0", "M/3.0/2002"), collections()[0].second)

        setBookmark(target(1.0), emptyList())
        graphql(
            """
            mutation(${'$'}t: [DuskreaderBookmarkTargetInput!]!) {
                removeDuskreaderBookmarks(input: { targets: ${'$'}t }) { clientMutationId }
            }
            """.trimIndent(),
            mapOf("t" to listOf(target(3.0, "2002"))),
        ).assertNoErrors()
        assertEquals(listOf("First" to listOf("M/2.0/0"), "Second" to emptyList()), collections())
    }

    @Test
    fun deletingATypeTakesOutScenesLeftWithoutABookmarkButNotChapters() {
        val funny = createType("Funny")
        setBookmark(target(1.0), listOf(funny), pickedTypeId = funny)
        val id = createId("Funny ones")
        // both get Funny, the type used last
        add(id, listOf(target(1.0), target(2.0, "2001")))
        graphql(
            "mutation(${'$'}id: Int!) { deleteDuskreaderBookmarkType(input: { id: ${'$'}id }) { deleted } }",
            mapOf("id" to funny),
        ).assertNoErrors()
        // chapter 1 keeps Suwayomi's bookmark, so it stays
        assertEquals(listOf("Funny ones" to listOf("M/1.0/0")), collections())
    }

    @Test
    fun removingAnItemOrDeletingACollectionKeepsTheBookmarks() {
        val (favorite, _) = typeIds()
        val id = createId("Keep")
        add(id, listOf(target(1.0), target(2.0)))
        call(
            """
            mutation(${'$'}id: Int!, ${'$'}targets: [DuskreaderBookmarkTargetInput!]!) {
                removeFromDuskreaderCollection(input: { id: ${'$'}id, targets: ${'$'}targets }) { collections { name } }
            }
            """.trimIndent(),
            mapOf("id" to id, "targets" to listOf(target(1.0))),
            "removeFromDuskreaderCollection",
        )
        assertEquals(listOf("Keep" to listOf("M/2.0/0")), collections())
        assertEquals(listOf(favorite), bookmarkTypesOf(1.0))

        val deleted =
            call(
                "mutation(${'$'}id: Int!) { deleteDuskreaderCollection(input: { id: ${'$'}id }) { deleted collections { id } } }",
                mapOf("id" to id),
                "deleteDuskreaderCollection",
            )
        assertEquals(true, deleted["deleted"])
        assertEquals(emptyList<Any>(), deleted["collections"])
        assertEquals(listOf(favorite), bookmarkTypesOf(2.0))
    }

    @Test
    fun eachUserHasTheirOwnCollections() {
        val other = otherUser()
        val mine = createId("Rainy days")
        add(mine, listOf(target(1.0)))
        // the same name is fine for someone else
        assertEquals("DONE", create("Rainy days", user = other)["result"])
        assertEquals(listOf("Rainy days" to listOf("M/1.0/0")), collections())
        assertEquals(listOf("Rainy days" to emptyList<String>()), collections(other))

        // nobody else can change a user's collection
        assertEquals(false, add(mine, listOf(target(2.0)), user = other)["added"])
        assertEquals("NOT_FOUND", rename(mine, "Taken over", user = other))
        assertEquals(
            false,
            call(
                "mutation(${'$'}id: Int!) { deleteDuskreaderCollection(input: { id: ${'$'}id }) { deleted } }",
                mapOf("id" to mine),
                "deleteDuskreaderCollection",
                other,
            )["deleted"],
        )
        assertEquals(listOf("Rainy days" to listOf("M/1.0/0")), collections())
        // and the other user's bookmarks were not touched by the refused add
        assertNull(bookmarkTypesOf(2.0, user = other))

        // removing the other user's bookmark doesn't touch this user's collections
        setBookmark(target(1.0), emptyList(), user = other)
        assertEquals(listOf("Rainy days" to listOf("M/1.0/0")), collections())
    }
}
