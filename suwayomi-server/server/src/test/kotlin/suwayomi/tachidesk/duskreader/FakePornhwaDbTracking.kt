/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

// Feature 12: the made-up user's reading progress on the in-JVM stand-in PornhwaDB. It answers the whole
// /me/tracking list (paged), /me/tracking?ids= and PUT /me/tracking/{id}, keeping the chapter, and can answer 429
// after some changes like PornhwaDB's limit of 30 a minute. Use it in front of the other answers:
// server.handler = { tracking.reply(it) ?: FakePornhwaDbServer.catalogue(it) }

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicInteger

class FakePornhwaDbTracking {
    data class Item(
        val status: String,
        val currentChapter: Int?,
        val isPrivate: Boolean,
    )

    /** The library by series id. */
    val items = ConcurrentHashMap<Long, Item>()

    /** The changes in the order they came: series id and what was sent. */
    val puts = CopyOnWriteArrayList<Pair<Long, Item>>()

    /** The permissions of the key. */
    @Volatile
    var scopes = ALL_SCOPES

    /** After this many changes, the next one answers 429 once with Retry-After 1; null for no limit. */
    @Volatile
    var writesBeforeLimit: Int? = null

    /** Series whose change answers 500, to test a change that fails. */
    val failingSeries: MutableSet<Long> = ConcurrentHashMap.newKeySet()

    private val writes = AtomicInteger()

    init {
        reset()
    }

    fun reset() {
        items.clear()
        puts.clear()
        failingSeries.clear()
        writes.set(0)
        writesBeforeLimit = null
        scopes = ALL_SCOPES
        // Harbor Lights is read to chapter 1 there, publicly; the rest isn't in the library
        items[102] = Item("reading", 1, false)
    }

    private fun itemJson(
        id: Long,
        item: Item,
    ) = """{"pornhwa":{"id":$id,"title":"Series $id"},"status":"${item.status}","currentChapter":${item.currentChapter},""" +
        """"isPrivate":${item.isPrivate},"startedAt":null}"""

    private fun missingScope(scope: String) =
        FakePornhwaDbServer.Reply(
            403,
            FakePornhwaDbServer.error("INSUFFICIENT_SCOPE", "Missing scope", ""","details":{"requiredScope":"$scope"}"""),
        )

    /** Answers the list and PUT requests, or returns null for every other request. */
    fun reply(request: FakePornhwaDbServer.RecordedRequest): FakePornhwaDbServer.Reply? {
        val item = itemPath.matchEntire(request.path)
        val isList = request.path == "/api/v1/me/tracking"
        if (!isList && item == null) return null
        if (request.apiKey != FakePornhwaDbServer.VALID_KEY) {
            return FakePornhwaDbServer.Reply(401, FakePornhwaDbServer.error("INVALID_API_KEY", "Invalid API key"))
        }

        if (isList) {
            if (request.method != "GET") return FakePornhwaDbServer.Reply(405, FakePornhwaDbServer.error("METHOD_NOT_ALLOWED"))
            if (LIBRARY_READ !in scopes) return missingScope(LIBRARY_READ)
            val params = FakePornhwaDbServer.parameters(request.query)
            val ids = params["ids"]?.single()?.split(',')?.mapNotNull { it.toLongOrNull() }
            val all = items.entries.sortedBy { it.key }.filter { ids == null || it.key in ids }
            val page = params["page"]?.single()?.toInt() ?: 1
            val limit = params["limit"]?.single()?.toInt() ?: 20
            val data = all.drop((page - 1) * limit).take(limit)
            return FakePornhwaDbServer.Reply(
                200,
                """{"data":[${data.joinToString(",") { itemJson(it.key, it.value) }}],"pagination":{"page":$page,""" +
                    """"limit":$limit,"total":${all.size},"hasMore":${page * limit < all.size}},"requestId":"$REQUEST_ID"}""",
            )
        }

        if (request.method != "PUT") return null
        if (LIBRARY_WRITE !in scopes) return missingScope(LIBRARY_WRITE)
        val id = item!!.groupValues[1].toLong()
        val limit = writesBeforeLimit
        if (limit != null && writes.get() >= limit) {
            writesBeforeLimit = null
            return FakePornhwaDbServer.Reply(
                429,
                FakePornhwaDbServer.error("RATE_LIMITED", "Too many library changes", ""","retryAfter":1"""),
                mapOf("Retry-After" to "1"),
            )
        }
        writes.incrementAndGet()
        if (id in failingSeries) return FakePornhwaDbServer.Reply(500, FakePornhwaDbServer.error("INTERNAL_ERROR"))
        val body = Json.parseToJsonElement(request.body.ifEmpty { "{}" }).jsonObject
        val status = body["status"]?.jsonPrimitive?.content
        val isPrivate = body["isPrivate"]?.jsonPrimitive?.booleanOrNull
        if (status == null || status !in STATUSES || isPrivate == null) {
            return FakePornhwaDbServer.Reply(400, FakePornhwaDbServer.error("VALIDATION_ERROR"))
        }
        val stored = Item(status, body["currentChapter"]?.jsonPrimitive?.intOrNull, isPrivate)
        items[id] = stored
        puts += id to stored
        return FakePornhwaDbServer.Reply(200, """{"data":${itemJson(id, stored)},"requestId":"$REQUEST_ID"}""")
    }

    companion object {
        private const val REQUEST_ID = "00000000-0000-4000-8000-000000000012"
        const val LIBRARY_READ = "library:read"
        const val LIBRARY_WRITE = "library:write"
        val ALL_SCOPES = setOf("catalogue:read", LIBRARY_READ, LIBRARY_WRITE)
        val STATUSES = setOf("reading", "completed", "dropped", "plan_to_read", "on_hold", "re_reading")
        private val itemPath = Regex("/api/v1/me/tracking/(\\d+)")
    }
}
