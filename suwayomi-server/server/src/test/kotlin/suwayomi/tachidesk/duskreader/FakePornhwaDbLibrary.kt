/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

// Feature 9: the made-up user's library, ratings, favourites and the reviews of the in-JVM stand-in PornhwaDB.

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.time.LocalDate
import java.util.concurrent.ConcurrentHashMap

class FakePornhwaDbLibrary {
    /** Reading status by series id. Harbor Lights is in the library at first, Moonlit Workshop isn't. */
    val statuses = ConcurrentHashMap<Long, String>()
    val privacy = ConcurrentHashMap<Long, Boolean>()
    val ratings = ConcurrentHashMap<Long, Double>()
    val pendingRatings = ConcurrentHashMap<Long, Double>()
    val favorites: MutableSet<Long> = ConcurrentHashMap.newKeySet()

    /** The permissions of the key. Take some away to test a key made with fewer. */
    @Volatile
    var scopes = ALL_SCOPES

    /** False for a new account, which may not rate yet: rating answers 403 without naming a permission. */
    @Volatile
    var canRate = true

    /** True to have new ratings wait for a moderator. */
    @Volatile
    var moderateRatings = false

    init {
        reset()
    }

    fun reset() {
        statuses.clear()
        privacy.clear()
        ratings.clear()
        pendingRatings.clear()
        favorites.clear()
        statuses[102] = "reading"
        privacy[102] = false
        ratings[102] = 4.0
        favorites += 102
        scopes = ALL_SCOPES
        canRate = true
        moderateRatings = false
    }

    private fun ok(data: String) = FakePornhwaDbServer.Reply(200, """{"data":$data,"requestId":"$REQUEST_ID"}""")

    private fun missingScope(scope: String) =
        FakePornhwaDbServer.Reply(
            403,
            FakePornhwaDbServer.error("INSUFFICIENT_SCOPE", "Missing scope", ""","details":{"requiredScope":"$scope"}"""),
        )

    private fun bodyOf(request: FakePornhwaDbServer.RecordedRequest) = Json.parseToJsonElement(request.body.ifEmpty { "{}" }).jsonObject

    private fun ratingJson(id: Long) = """{"rating":${ratings[id] ?: "null"},"pendingRating":${pendingRatings[id] ?: "null"}}"""

    /** Answers the library and review requests, or returns null for every other request. */
    fun reply(request: FakePornhwaDbServer.RecordedRequest): FakePornhwaDbServer.Reply? {
        val reviews = reviewsPath.matchEntire(request.path)
        val item = itemPath.matchEntire(request.path)
        if (reviews == null && item == null && request.path != "/api/v1/me/tracking") return null
        if (request.apiKey != FakePornhwaDbServer.VALID_KEY) {
            return FakePornhwaDbServer.Reply(401, FakePornhwaDbServer.error("INVALID_API_KEY", "Invalid API key"))
        }
        val isWrite = request.method != "GET"
        val needed =
            if (reviews != null) {
                CATALOGUE
            } else if (isWrite) {
                LIBRARY_WRITE
            } else {
                LIBRARY_READ
            }
        if (needed !in scopes) return missingScope(needed)

        if (reviews != null) return reviewPage(reviews.groupValues[1].toLong(), request)
        if (item == null) {
            val ids =
                FakePornhwaDbServer
                    .parameters(request.query)["ids"]
                    ?.single()
                    .orEmpty()
                    .split(',')
                    .mapNotNull { it.toLongOrNull() }
            val found =
                ids.mapNotNull { id ->
                    statuses[id]?.let {
                        """{"pornhwa":{"id":$id,"title":"Series $id"},"status":"$it","currentChapter":null,"isPrivate":${privacy[id]}}"""
                    }
                }
            return FakePornhwaDbServer.Reply(
                200,
                """{"data":[${found.joinToString(",")}],"pagination":{"page":1,"hasMore":false},"requestId":"$REQUEST_ID"}""",
            )
        }

        val id = item.groupValues[1].toLong()
        return when (item.groupValues[2]) {
            "" -> {
                if (request.method != "PUT") return FakePornhwaDbServer.Reply(405, FakePornhwaDbServer.error("METHOD_NOT_ALLOWED"))
                val body = bodyOf(request)
                statuses[id] = body["status"]!!.jsonPrimitive.content
                privacy[id] = body["isPrivate"]?.jsonPrimitive?.booleanOrNull ?: false
                ok("""{"pornhwa":{"id":$id},"status":"${statuses[id]}","currentChapter":null,"isPrivate":${privacy[id]}}""")
            }

            "/rating" -> {
                when (request.method) {
                    "GET" -> {
                        ok(ratingJson(id))
                    }

                    "PATCH" -> {
                        if (!canRate) return FakePornhwaDbServer.Reply(403, FakePornhwaDbServer.error("FORBIDDEN", "Account too new"))
                        if (!statuses.containsKey(id)) {
                            return FakePornhwaDbServer.Reply(404, FakePornhwaDbServer.error("NOT_FOUND", "Not in library"))
                        }
                        val value = bodyOf(request)["rating"]?.jsonPrimitive?.doubleOrNull
                        if (value == null || value !in 0.5..5.0) {
                            return FakePornhwaDbServer.Reply(400, FakePornhwaDbServer.error("VALIDATION_ERROR"))
                        }
                        if (moderateRatings) pendingRatings[id] = value else ratings[id] = value
                        ok("""{"rating":$value,"moderationStatus":"${if (moderateRatings) "pending" else "accepted"}"}""")
                    }

                    "DELETE" -> {
                        ratings.remove(id)
                        pendingRatings.remove(id)
                        FakePornhwaDbServer.Reply(204, "")
                    }

                    else -> {
                        FakePornhwaDbServer.Reply(405, FakePornhwaDbServer.error("METHOD_NOT_ALLOWED"))
                    }
                }
            }

            else -> {
                when (request.method) {
                    "GET" -> {
                        ok("""{"favorited":${id in favorites}}""")
                    }

                    "PUT" -> {
                        favorites += id
                        ok("""{"favorited":true}""")
                    }

                    "DELETE" -> {
                        // The real API rejects a body here
                        if (request.body.isNotEmpty()) return FakePornhwaDbServer.Reply(400, FakePornhwaDbServer.error("VALIDATION_ERROR"))
                        favorites -= id
                        FakePornhwaDbServer.Reply(204, "")
                    }

                    else -> {
                        FakePornhwaDbServer.Reply(405, FakePornhwaDbServer.error("METHOD_NOT_ALLOWED"))
                    }
                }
            }
        }
    }

    /** Moonlit Workshop has [MOONLIT_REVIEW_COUNT] reviews, the newest first; the other series have none. */
    private fun reviewPage(
        seriesId: Long,
        request: FakePornhwaDbServer.RecordedRequest,
    ): FakePornhwaDbServer.Reply {
        val params = FakePornhwaDbServer.parameters(request.query)
        val page = params["page"]?.single()?.toInt() ?: 1
        val limit = params["limit"]?.single()?.toInt() ?: 20
        val all = if (seriesId == 101L) (MOONLIT_REVIEW_COUNT downTo 1).map { review(it) } else emptyList()
        val data = all.drop((page - 1) * limit).take(limit)
        return FakePornhwaDbServer.Reply(
            200,
            """{"data":[${data.joinToString(",")}],"pagination":{"page":$page,"limit":$limit,"total":${all.size},""" +
                """"hasMore":${page * limit < all.size}},"requestId":"$REQUEST_ID"}""",
        )
    }

    companion object {
        private const val REQUEST_ID = "00000000-0000-4000-8000-000000000009"
        const val CATALOGUE = "catalogue:read"
        const val LIBRARY_READ = "library:read"
        const val LIBRARY_WRITE = "library:write"
        val ALL_SCOPES = setOf(CATALOGUE, LIBRARY_READ, LIBRARY_WRITE)
        const val MOONLIT_REVIEW_COUNT = 45

        private val reviewsPath = Regex("/api/v1/pornhwa/(\\d+)/reviews")
        private val itemPath = Regex("/api/v1/me/tracking/(\\d+)(/rating|/favorite)?")

        /** Review n of Moonlit Workshop: written n days into 2026, every seventh one anonymous, every third unrated. */
        fun review(n: Int): String {
            val name = if (n % 7 == 0) "null" else "\"Reader $n\""
            val rating = if (n % 3 == 0) "null" else ((n % 10) / 2.0 + 0.5).toString()
            val date = LocalDate.of(2026, 1, 1).plusDays(n.toLong())
            return """{"id":${3000 + n},"reviewText":"Made-up review number $n about the clocks.","isEdited":false,""" +
                """"userDisplayName":$name,"userRating":$rating,"createdAt":"${date}T10:00:00Z"}"""
        }
    }
}
