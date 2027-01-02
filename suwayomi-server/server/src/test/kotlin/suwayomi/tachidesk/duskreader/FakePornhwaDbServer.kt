/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

import com.sun.net.httpserver.HttpServer
import java.net.InetSocketAddress
import java.util.concurrent.CopyOnWriteArrayList

/** A stand-in PornhwaDB inside the test JVM, with made-up data. */
class FakePornhwaDbServer : AutoCloseable {
    data class RecordedRequest(
        val path: String,
        val query: String?,
        val apiKey: String?,
        val method: String = "GET",
        /** The request body as text, empty when there was none. */
        val body: String = "",
    )

    data class Reply(
        val status: Int,
        val body: String,
        val headers: Map<String, String> = emptyMap(),
    )

    val requests = CopyOnWriteArrayList<RecordedRequest>()

    /** The made-up user's PornhwaDB library, with their ratings and favourites (feature 9). */
    val library = FakePornhwaDbLibrary()

    /** Similar series (feature 8), the user's library (feature 9), then the catalogue. */
    fun standard(request: RecordedRequest): Reply = FakePornhwaDbSimilar.reply(request) ?: library.reply(request) ?: catalogue(request)

    /** Answers a request; replace it to change what the server says. */
    @Volatile
    var handler: (RecordedRequest) -> Reply = this::standard

    private val server =
        HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/") { exchange ->
                val request =
                    RecordedRequest(
                        path = exchange.requestURI.path,
                        query = exchange.requestURI.query,
                        apiKey = exchange.requestHeaders.getFirst("X-API-Key"),
                        method = exchange.requestMethod,
                        body = exchange.requestBody.use { it.readBytes() }.decodeToString(),
                    )
                requests += request
                val reply = handler(request)
                reply.headers.forEach { (name, value) -> exchange.responseHeaders.add(name, value) }
                exchange.responseHeaders.add("Content-Type", "application/json")
                val bytes = reply.body.toByteArray()
                exchange.sendResponseHeaders(reply.status, if (bytes.isEmpty()) -1 else bytes.size.toLong())
                if (bytes.isNotEmpty()) exchange.responseBody.use { it.write(bytes) }
                exchange.close()
            }
            start()
        }

    val baseUrl: String = "http://127.0.0.1:${server.address.port}"

    override fun close() {
        server.stop(0)
    }

    fun reset() {
        requests.clear()
        library.reset()
        handler = this::standard
    }

    companion object {
        const val VALID_KEY = "fake-test-key-123"

        private val series =
            listOf(
                Triple(101L, "Moonlit Workshop", listOf("The Workshop at Moonrise")),
                Triple(102L, "Harbor Lights", listOf("Lights on the Harbor")),
                Triple(105L, "Twin Rivers", emptyList()),
                Triple(106L, "Twin Rivers", emptyList()),
                Triple(108L, "Stone Bridge", listOf("Bridge of Evening Stones")),
            )

        private val galleries = setOf(101L, 105L)

        fun searchResult(
            id: Long,
            title: String,
        ) =
            """{"id":$id,"title":"$title","coverImage":"/images/covers/$id.svg","authors":["Ada Stone"],"artists":["Ada Stone","Ben Marsh"]}"""

        private const val REQUEST_ID = "00000000-0000-4000-8000-000000000000"

        /** An error body shaped like PornhwaDB's. */
        fun error(
            code: String,
            message: String = "Something went wrong",
            extra: String = "",
        ) = """{"error":"$message","code":"$code","requestId":"$REQUEST_ID"$extra}"""

        private fun character(
            id: Long,
            name: String,
        ) = """{"id":$id,"name":"$name","image":null,"role":null,"tags":[],"alternativeNames":[],"description":null}"""

        private val moonlitScenes =
            listOf(
                """{"id":2001,"chapterStart":1,"chapterEnd":null,"description":"A quiet talk in the library","tags":["drama","rain"],""" +
                    """"characters":[${character(1001, "Mira Vale")},${character(1003, "Elda Finch")}]}""",
                """{"id":2002,"chapterStart":3,"chapterEnd":5,"description":"The storm over the workshop","tags":null,"characters":[]}""",
                """{"id":2003,"chapterStart":7.5,"description":"A short interlude by the window","tags":["rain"],""" +
                    """"characters":[${character(1003, "Elda Finch")}]}""",
                """{"id":2004,"chapterStart":8,"chapterEnd":null,"description":"Letters found in a drawer","tags":["mystery"],"characters":[]}""",
                """{"id":2005,"chapterStart":10,"chapterEnd":null,"description":"The clock tower festival","tags":["festival"],""" +
                    """"characters":[${character(1001, "Mira Vale")}]}""",
            )

        /** Moonlit Workshop's details include 3 of its 5 scenes, out of order, so the rest must be read page by page. */
        val moonlitWorkshopDetails =
            """
            {"data":{"id":101,"slug":"moonlit-workshop","title":"Moonlit Workshop","extraField":true,
              "characters":[
                {"id":1001,"name":"Mira Vale","image":"https://images.example/1001.svg","role":"Main","tags":["Tall"],"alternativeNames":["Mira"],"description":"A carpenter."},
                {"id":1003,"name":"Elda Finch","image":null,"role":"Supporting","alternativeNames":[],"description":"  "}
              ],
              "chaptersPagination":{"total":5,"included":3,"note":"Use the chapters endpoint for the rest"},
              "chapters":[${moonlitScenes[2]},${moonlitScenes[0]},${moonlitScenes[1]}]},
             "requestId":"$REQUEST_ID"}
            """.trimIndent()

        /** The fake gives pages of [SCENE_PAGE_SIZE] whatever limit is asked for, so that several pages are read. */
        const val SCENE_PAGE_SIZE = 2

        fun scenePage(page: Int): String {
            val chunks = moonlitScenes.chunked(SCENE_PAGE_SIZE)
            val data = chunks.getOrElse(page - 1) { emptyList() }
            val hasMore = page < chunks.size
            return """{"data":[${data.joinToString(",")}],"pagination":{"page":$page,"limit":$SCENE_PAGE_SIZE,""" +
                """"total":${moonlitScenes.size},"totalPages":${chunks.size},"hasMore":$hasMore,"truncated":false},""" +
                """"requestId":"$REQUEST_ID"}"""
        }

        /** The query's parameters, each with all of its values, decoded. */
        fun parameters(query: String?): Map<String, List<String>> =
            query
                ?.split('&')
                ?.filter { it.isNotEmpty() }
                ?.groupBy({ it.substringBefore('=') }, { java.net.URLDecoder.decode(it.substringAfter('='), "UTF-8") })
                .orEmpty()

        /** Behaves like PornhwaDB for a tiny made-up catalogue: exact-phrase search on titles and alternative titles. */
        fun catalogue(request: RecordedRequest): Reply {
            if (request.apiKey != VALID_KEY) return Reply(401, error("INVALID_API_KEY", "Invalid API key"))
            val params = parameters(request.query)
            val seriesPath = Regex("/api/v1/pornhwa/(\\d+)(/chapters)?").matchEntire(request.path)
            return when {
                request.path == "/api/v1/pornhwa" -> {
                    val search = params["search"]?.single()?.lowercase()
                    val found =
                        series.filter { (id, title, alternatives) ->
                            (search == null || (alternatives + title).any { it.lowercase().contains(search) }) &&
                                (params["hasGallery"] == null || id in galleries)
                        }
                    Reply(
                        200,
                        """{"data":[${found.joinToString(",") { searchResult(it.first, it.second) }}],""" +
                            """"pagination":{"page":1,"limit":50,"total":${found.size},"totalPages":1,"hasMore":false},""" +
                            """"requestId":"$REQUEST_ID"}""",
                    )
                }

                seriesPath != null -> {
                    val id = seriesPath.groupValues[1].toLong()
                    val found = series.find { it.first == id } ?: return Reply(404, error("NOT_FOUND", "Pornhwa not found"))
                    if (seriesPath.groupValues[2].isNotEmpty()) {
                        val page = params["page"]?.single()?.toInt() ?: 1
                        if (id == 101L) {
                            Reply(200, scenePage(page))
                        } else {
                            Reply(200, """{"data":[],"pagination":{"page":$page,"total":0,"totalPages":0,"hasMore":false}}""")
                        }
                    } else if (params["fields"] == listOf("alternativeTitles")) {
                        val titles = found.third.joinToString(",") { "\"$it\"" }
                        Reply(200, """{"data":{"id":$id,"alternativeTitles":[$titles]},"requestId":"$REQUEST_ID"}""")
                    } else if (id == 101L) {
                        Reply(200, moonlitWorkshopDetails)
                    } else {
                        val slug = found.second.lowercase().replace(' ', '-')
                        Reply(
                            200,
                            """{"data":{"id":$id,"slug":"$slug","title":"${found.second}","characters":[],""" +
                                """"chaptersPagination":{"total":0,"included":0},"chapters":[]}}""",
                        )
                    }
                }

                else -> {
                    Reply(404, error("NOT_FOUND", "Not found"))
                }
            }
        }
    }
}
