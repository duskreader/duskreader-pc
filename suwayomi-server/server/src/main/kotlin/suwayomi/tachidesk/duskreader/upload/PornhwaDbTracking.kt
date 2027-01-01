/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.upload

// Feature 12, uploading the library and reading progress. Adapted from Duskreader for Android,
// https://github.com/duskreader/duskreader
// (mihon.data.pornhwadb.PornhwaDbServiceImpl getAllReadingProgress, getReadingProgress and setReadingProgress,
// mihon.data.pornhwadb.PornhwaDbDto ReadingProgressDto, mihon.domain.pornhwadb.model.ReadingProgress).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import suwayomi.tachidesk.duskreader.IdDto
import suwayomi.tachidesk.duskreader.LibraryItemUpdateDto
import suwayomi.tachidesk.duskreader.PornhwaDbAccess
import suwayomi.tachidesk.duskreader.PornhwaDbFeatureRequests

/** A series in the user's PornhwaDB library, with the reading progress Duskreader needs. */
@Serializable
internal data class TrackingEntryDto(
    val pornhwa: IdDto,
    val status: String,
    val currentChapter: Int? = null,
    val isPrivate: Boolean = false,
)

/**
 * The user's reading progress of a series on PornhwaDB.
 *
 * @param status the API's value, such as reading or plan_to_read. Kept as text, so a status this version doesn't know
 * is sent back unchanged instead of being replaced.
 * @param currentChapter the latest chapter read, or null when none is set.
 * @param isPrivate whether the series is hidden from the user's public profile.
 */
data class PornhwaDbReadingProgress(
    val status: String,
    val currentChapter: Int?,
    val isPrivate: Boolean,
)

/** What uploading needs from PornhwaDB's /me/tracking, so that it can be replaced in tests. */
interface PornhwaDbTrackingApi {
    /** The reading progress of every series in the user's library, by series id. Needs library:read. */
    suspend fun getAllProgress(apiKey: String): Map<Long, PornhwaDbReadingProgress>

    /** The reading progress of one series, or null when it isn't in the user's library. Needs library:read. */
    suspend fun getProgress(
        apiKey: String,
        seriesId: Long,
    ): PornhwaDbReadingProgress?

    /** Adds the series to the user's library, or changes it there. Needs library:write. */
    suspend fun setProgress(
        apiKey: String,
        seriesId: Long,
        progress: PornhwaDbReadingProgress,
    )
}

/**
 * Reads and changes the user's PornhwaDB library through [PornhwaDbFeatureRequests] of features 8 and 9, so every
 * request goes through the first version's client (the key header, its limit of 90 a minute, the rate gate, offline and
 * 429 handling), changes also keep the limit of 28 a minute, and a 403 says which permission is missing.
 */
class PornhwaDbTrackingClient(
    private val client: PornhwaDbFeatureRequests = PornhwaDbFeatureRequests.shared,
) : PornhwaDbTrackingApi {
    override suspend fun getAllProgress(apiKey: String): Map<Long, PornhwaDbReadingProgress> {
        val entries = mutableListOf<TrackingEntryDto>()
        for (page in 1..MAX_PAGES) {
            val url =
                client
                    .libraryUrl()
                    .addQueryParameter("limit", PAGE_SIZE.toString())
                    .addQueryParameter("page", page.toString())
                    .build()
            val pageEntries = client.get(url, apiKey, ListSerializer(TrackingEntryDto.serializer()), PornhwaDbAccess.LIBRARY_READ)
            entries += pageEntries
            // Like the Android app: a page that isn't full is the last one
            if (pageEntries.size < PAGE_SIZE) break
        }
        return entries.associate { it.pornhwa.id to it.toProgress() }
    }

    override suspend fun getProgress(
        apiKey: String,
        seriesId: Long,
    ): PornhwaDbReadingProgress? {
        val url = client.libraryUrl().addQueryParameter("ids", seriesId.toString()).build()
        return client
            .get(url, apiKey, ListSerializer(TrackingEntryDto.serializer()), PornhwaDbAccess.LIBRARY_READ)
            .firstOrNull { it.pornhwa.id == seriesId }
            ?.toProgress()
    }

    override suspend fun setProgress(
        apiKey: String,
        seriesId: Long,
        progress: PornhwaDbReadingProgress,
    ) {
        val update =
            LibraryItemUpdateDto(
                status = progress.status,
                currentChapter = progress.currentChapter,
                isPrivate = progress.isPrivate,
            )
        val body = client.json.encodeToString(LibraryItemUpdateDto.serializer(), update)
        client.send("PUT", client.libraryUrl().addPathSegment(seriesId.toString()).build(), apiKey, body)
    }

    private fun TrackingEntryDto.toProgress() = PornhwaDbReadingProgress(status, currentChapter, isPrivate)

    companion object {
        /** The largest page the API gives. */
        const val PAGE_SIZE = 100

        /** The API gives at most 1,000 pages. */
        const val MAX_PAGES = 1000
    }
}
