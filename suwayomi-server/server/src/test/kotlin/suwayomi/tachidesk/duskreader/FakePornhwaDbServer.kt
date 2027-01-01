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
    )

    data class Reply(
        val status: Int,
        val body: String,
        val headers: Map<String, String> = emptyMap(),
    )

    val requests = CopyOnWriteArrayList<RecordedRequest>()

    /** Answers a request; replace it to change what the server says. */
    @Volatile
    var handler: (RecordedRequest) -> Reply = ::catalogue

    private val server =
        HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/") { exchange ->
                val request =
                    RecordedRequest(
                        path = exchange.requestURI.path,
                        query = exchange.requestURI.query,
                        apiKey = exchange.requestHeaders.getFirst("X-API-Key"),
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
        handler = ::catalogue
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

        fun searchResult(
            id: Long,
            title: String,
        ) =
            """{"id":$id,"title":"$title","coverImage":"/images/covers/$id.svg","authors":["Ada Stone"],"artists":["Ada Stone","Ben Marsh"]}"""

        val moonlitWorkshopDetails =
            """
            {"data":{"id":101,"slug":"moonlit-workshop","title":"Moonlit Workshop","extraField":true,
              "characters":[
                {"id":1001,"name":"Mira Vale","image":"https://images.example/1001.svg","role":"Main","description":"A carpenter."},
                {"id":1003,"name":"Elda Finch","image":null,"role":"Supporting","description":"  "}
              ],
              "chapters":[
                {"id":2003,"chapterStart":7.5,"description":"A short interlude by the window","tags":["rain"],"characters":[{"id":1003}]},
                {"id":2001,"chapterStart":1,"description":"A quiet talk in the library","tags":["drama","rain"],"characters":[{"id":1001},{"id":1003}]},
                {"id":2002,"chapterStart":3,"chapterEnd":5,"description":"The storm over the workshop","tags":null}
              ]}}
            """.trimIndent()

        /** Behaves like PornhwaDB for a tiny made-up catalogue: exact-phrase search on titles and alternative titles. */
        fun catalogue(request: RecordedRequest): Reply {
            if (request.apiKey != VALID_KEY) return Reply(401, """{"error":"Invalid API key"}""")
            val params =
                request.query
                    ?.split('&')
                    ?.associate { it.substringBefore('=') to java.net.URLDecoder.decode(it.substringAfter('='), "UTF-8") }
                    .orEmpty()
            return when {
                request.path == "/api/v1/me/tracking" -> {
                    Reply(200, """{"data":[]}""")
                }

                request.path == "/api/v1/pornhwa" -> {
                    val search = params["search"]?.lowercase()
                    val found =
                        series.filter { (_, title, alternatives) ->
                            search == null || (alternatives + title).any { it.lowercase().contains(search) }
                        }
                    Reply(200, """{"data":[${found.joinToString(",") { searchResult(it.first, it.second) }}]}""")
                }

                request.path.startsWith("/api/v1/pornhwa/") -> {
                    val id = request.path.substringAfterLast('/').toLong()
                    val found = series.find { it.first == id } ?: return Reply(404, """{"error":"Not found"}""")
                    if (params["fields"] == "alternativeTitles") {
                        val titles = found.third.joinToString(",") { "\"$it\"" }
                        Reply(200, """{"data":{"id":$id,"alternativeTitles":[$titles]}}""")
                    } else if (id == 101L) {
                        Reply(200, moonlitWorkshopDetails)
                    } else {
                        val slug = found.second.lowercase().replace(' ', '-')
                        Reply(200, """{"data":{"id":$id,"slug":"$slug","title":"${found.second}","characters":[],"chapters":[]}}""")
                    }
                }

                else -> {
                    Reply(404, """{"error":"Not found"}""")
                }
            }
        }
    }
}
