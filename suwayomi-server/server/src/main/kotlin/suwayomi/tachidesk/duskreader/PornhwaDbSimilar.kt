/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

// Feature 8, similar series. Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.data.pornhwadb.PornhwaDbServiceImpl.getSimilarSeries, SimilarSeriesDto,
// mihon.domain.pornhwadb.interactor.GetSimilarSeries and GetLibrarySeries).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import io.github.oshai.kotlinlogging.KotlinLogging
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.leftJoin
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import suwayomi.tachidesk.manga.model.table.MangaTable
import suwayomi.tachidesk.manga.model.table.MangaUserTable

@Serializable
internal data class SimilarSeriesDto(
    val id: Long,
    val title: String,
    val coverImage: String? = null,
    val authors: List<String>? = null,
    val artists: List<String>? = null,
    val sharedTags: Int = 0,
    val hasSharedAuthor: Boolean = false,
    val hasSharedArtist: Boolean = false,
)

/** A series suggested for what it has in common with another one. */
data class PornhwaDbSimilarSeriesData(
    val id: Long,
    val title: String,
    val coverUrl: String?,
    val creators: List<String>,
    val sharedTags: Int,
    val hasSharedAuthor: Boolean,
    val hasSharedArtist: Boolean,
)

/** What similar series need from PornhwaDB, so that it can be replaced in tests. */
interface PornhwaDbSimilarApi {
    /** What to read after a series, the one with the most in common first. */
    suspend fun getSimilarSeries(
        apiKey: String,
        seriesId: Long,
    ): List<PornhwaDbSimilarSeriesData>
}

/** Asks for similar series through [requests], so the request limits and error handling are the first version's. */
class PornhwaDbSimilarClient(
    private val requests: PornhwaDbFeatureRequests = PornhwaDbFeatureRequests.shared,
) : PornhwaDbSimilarApi {
    override suspend fun getSimilarSeries(
        apiKey: String,
        seriesId: Long,
    ): List<PornhwaDbSimilarSeriesData> {
        val url =
            requests
                .seriesUrl(seriesId)
                .addPathSegment("similar")
                .addQueryParameter("limit", MAX_SIMILAR_SERIES.toString())
                .build()
        return requests.get(url, apiKey, ListSerializer(SimilarSeriesDto.serializer())).map {
            PornhwaDbSimilarSeriesData(
                id = it.id,
                title = it.title,
                coverUrl = requests.absoluteUrl(it.coverImage),
                creators = (it.authors.orEmpty() + it.artists.orEmpty()).distinct(),
                sharedTags = it.sharedTags.coerceAtLeast(0),
                hasSharedAuthor = it.hasSharedAuthor,
                hasSharedArtist = it.hasSharedArtist,
            )
        }
    }

    companion object {
        /** As many as the Android app asks for. */
        const val MAX_SIMILAR_SERIES = 30
    }
}

/**
 * An entry of a user's library. [hasMatch] is true when it has a row in the match table, also when the user removed
 * the match, in which case [seriesId] is null.
 */
data class PornhwaDbLibraryEntry(
    val mangaId: Int,
    val title: String,
    val seriesId: Long?,
    val hasMatch: Boolean,
)

object PornhwaDbLibraryRepository {
    /** The entries in [userId]'s library, with the PornhwaDB series each is matched with. */
    fun entries(userId: Int): List<PornhwaDbLibraryEntry> =
        transaction {
            MangaTable
                .leftJoin(MangaUserTable, onColumn = { MangaTable.id }, otherColumn = { MangaUserTable.manga })
                .leftJoin(PornhwaDbMatchTable, onColumn = { MangaTable.id }, otherColumn = { PornhwaDbMatchTable.manga })
                .select(MangaTable.id, MangaTable.title, PornhwaDbMatchTable.manga, PornhwaDbMatchTable.seriesId)
                .where { (MangaUserTable.user eq userId) and (MangaUserTable.inLibrary eq true) }
                .orderBy(MangaTable.id)
                .map {
                    PornhwaDbLibraryEntry(
                        mangaId = it[MangaTable.id].value,
                        title = it[MangaTable.title],
                        seriesId = it.getOrNull(PornhwaDbMatchTable.seriesId),
                        hasMatch = it.getOrNull(PornhwaDbMatchTable.manga) != null,
                    )
                }
        }
}

/**
 * Finds the library entry of a PornhwaDB series, like the Android app's LibrarySeries: by the series an entry is
 * matched with, or, for entries never opened and so not matched yet, by a title that is the same once case,
 * punctuation and bracketed notes such as "(Uncensored)" are ignored. An entry whose match the user removed isn't
 * found by its title, since the user said it isn't that series.
 */
class PornhwaDbLibraryLinks(
    entries: List<PornhwaDbLibraryEntry>,
) {
    private val mangaIdsBySeries: Map<Long, Int> =
        entries
            .mapNotNull { entry -> entry.seriesId?.let { it to entry.mangaId } }
            .reversed()
            .toMap()

    private val mangaIdsByTitle: Map<String, Int> =
        entries
            .filter { !it.hasMatch }
            .flatMap { entry ->
                comparableTitles(listOf(entry.title, entry.title.withoutBracketedNotes())).map { it to entry.mangaId }
            }.reversed()
            .toMap()

    /** The first entry (lowest id) for the series, or null when it isn't in the library. */
    fun findMangaId(
        seriesId: Long,
        title: String,
    ): Int? = mangaIdsBySeries[seriesId] ?: title.toComparableTitle()?.let(mangaIdsByTitle::get)
}

data class PornhwaDbSimilarItem(
    val series: PornhwaDbSimilarSeriesData,
    /** The library entry of the series, when it is in the user's library. */
    val libraryMangaId: Int?,
)

data class PornhwaDbSimilarState(
    val status: PornhwaDbRequestStatus,
    val series: List<PornhwaDbSimilarItem> = emptyList(),
)

class PornhwaDbSimilarService(
    private val api: PornhwaDbSimilarApi,
    private val keyStore: PornhwaDbKeyStore,
    private val libraryEntries: (userId: Int) -> List<PornhwaDbLibraryEntry> = PornhwaDbLibraryRepository::entries,
) {
    private val logger = KotlinLogging.logger {}

    /**
     * The series similar to the one the entry is matched with, without that series itself, each with its entry in
     * [userId]'s library if it has one. The series page matches the entry first, so an entry that isn't matched yet
     * is NO_MATCH.
     */
    suspend fun similar(
        userId: Int,
        mangaId: Int,
    ): PornhwaDbSimilarState {
        PornhwaDbMatchRepository.mangaTitle(mangaId) ?: throw IllegalArgumentException("No manga with id $mangaId")
        val apiKey = keyStore.get() ?: return PornhwaDbSimilarState(PornhwaDbRequestStatus.NO_API_KEY)
        val seriesId =
            PornhwaDbMatchRepository.get(mangaId)?.seriesId
                ?: return PornhwaDbSimilarState(PornhwaDbRequestStatus.NO_MATCH)

        val similar =
            try {
                api.getSimilarSeries(apiKey, seriesId).filter { it.id != seriesId }.distinctBy { it.id }
            } catch (e: Exception) {
                val problem = pornhwaDbProblemOf(e) ?: throw e
                logger.info { "Similar series could not be read from PornhwaDB: ${e.message}" }
                return PornhwaDbSimilarState(problem.status)
            }

        val links = PornhwaDbLibraryLinks(libraryEntries(userId))
        return PornhwaDbSimilarState(
            status = PornhwaDbRequestStatus.OK,
            series = similar.map { PornhwaDbSimilarItem(it, links.findMangaId(it.id, it.title)) },
        )
    }

    companion object {
        val instance: PornhwaDbSimilarService by lazy {
            PornhwaDbSimilarService(PornhwaDbSimilarClient(), PornhwaDbApiKeyStore)
        }
    }
}
