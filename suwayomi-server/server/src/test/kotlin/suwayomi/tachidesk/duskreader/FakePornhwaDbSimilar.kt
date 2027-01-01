/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

// Feature 8: the similar series of the in-JVM stand-in PornhwaDB, with made-up data.

object FakePornhwaDbSimilar {
    private const val REQUEST_ID = "00000000-0000-4000-8000-000000000008"

    /**
     * Moonlit Workshop's similar series: the series itself (PornhwaDB can list it, and it must be left out), one with
     * the same author, one with the same artist, one with only shared tags, and one the catalogue search doesn't know.
     */
    val moonlitWorkshopSimilar =
        """
        {"data":[
          {"id":101,"title":"Moonlit Workshop","coverImage":"/images/covers/101.svg","authors":["Ada Stone"],"artists":[],
           "sharedTags":9,"hasSharedAuthor":true,"hasSharedArtist":false,"matchScore":10},
          {"id":102,"title":"Harbor Lights","coverImage":"/images/covers/102.svg","authors":["Ada Stone"],
           "artists":["Ada Stone","Ben Marsh"],"sharedTags":3,"hasSharedAuthor":true,"hasSharedArtist":true,"matchScore":7.5},
          {"id":108,"title":"Stone Bridge","coverImage":"https://images.example/covers/108.svg","authors":["Cleo Fern"],
           "artists":["Ben Marsh"],"sharedTags":2,"hasSharedAuthor":false,"hasSharedArtist":true,"matchScore":5},
          {"id":105,"title":"Twin Rivers","coverImage":null,"authors":["Dara Vale"],"artists":null,
           "sharedTags":1,"hasSharedAuthor":false,"hasSharedArtist":false,"matchScore":1},
          {"id":909,"title":"Lanterns Over Nowhere","authors":[],"sharedTags":0,"matchScore":0.5}
        ],"requestId":"$REQUEST_ID"}
        """.trimIndent()

    private val similarPath = Regex("/api/v1/pornhwa/(\\d+)/similar")

    /** Answers /api/v1/pornhwa/{id}/similar, or returns null for every other request. */
    fun reply(request: FakePornhwaDbServer.RecordedRequest): FakePornhwaDbServer.Reply? {
        val match = similarPath.matchEntire(request.path) ?: return null
        if (request.apiKey != FakePornhwaDbServer.VALID_KEY) {
            return FakePornhwaDbServer.Reply(401, FakePornhwaDbServer.error("INVALID_API_KEY", "Invalid API key"))
        }
        return when (match.groupValues[1]) {
            "101" -> FakePornhwaDbServer.Reply(200, moonlitWorkshopSimilar)
            "102", "105", "106", "108" -> FakePornhwaDbServer.Reply(200, """{"data":[],"requestId":"$REQUEST_ID"}""")
            else -> FakePornhwaDbServer.Reply(404, FakePornhwaDbServer.error("NOT_FOUND", "Pornhwa not found"))
        }
    }
}
