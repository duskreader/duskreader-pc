/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

// The matching and search are adapted from Duskreader for Android (https://github.com/duskreader/duskreader)
// (mihon.domain.pornhwadb.interactor.SyncSeriesDetails, SearchSeries and SetApiKey).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import io.github.oshai.kotlinlogging.KotlinLogging
import kotlinx.coroutines.CancellationException
import kotlin.time.Duration.Companion.days

enum class PornhwaDbSeriesStatus {
    NO_API_KEY,
    KEY_REJECTED,
    NO_MATCH,
    MATCHED,
    OFFLINE,
    RATE_LIMITED,
}

enum class SetPornhwaDbApiKeyResult {
    CONNECTED,
    REJECTED,
    UNCHECKED,
    REMOVED,
}

data class PornhwaDbSeriesState(
    val status: PornhwaDbSeriesStatus,
    val details: PornhwaDbDetails? = null,
    val fetchedAt: Long = 0,
    /** Whether [details] are an older stored copy, shown because PornhwaDB couldn't be asked for them. */
    val isCached: Boolean = false,
)

/** A search couldn't be made, for the reason [status] gives. The message is the status's name. */
class PornhwaDbRequestException(
    val status: PornhwaDbSeriesStatus,
) : Exception(status.name)

class PornhwaDbService(
    private val api: PornhwaDbApi,
    private val keyStore: PornhwaDbKeyStore,
    private val repository: PornhwaDbMatchRepository = PornhwaDbMatchRepository,
    private val now: () -> Long = System::currentTimeMillis,
) {
    private val logger = KotlinLogging.logger {}

    fun hasApiKey(): Boolean = keyStore.hasKey()

    /** Saves [apiKey] unless PornhwaDB rejects it, so also while it can't be reached. A blank key removes it. */
    suspend fun setApiKey(apiKey: String): SetPornhwaDbApiKeyResult {
        val key = apiKey.trim()
        if (key.isEmpty()) {
            keyStore.remove()
            return SetPornhwaDbApiKeyResult.REMOVED
        }
        val result =
            try {
                api.checkApiKey(key)
                SetPornhwaDbApiKeyResult.CONNECTED
            } catch (e: CancellationException) {
                throw e
            } catch (e: PornhwaDbException.KeyRejected) {
                SetPornhwaDbApiKeyResult.REJECTED
            } catch (e: PornhwaDbException) {
                logger.warn { "The PornhwaDB API key could not be checked: ${e.message}" }
                SetPornhwaDbApiKeyResult.UNCHECKED
            }
        if (result != SetPornhwaDbApiKeyResult.REJECTED) keyStore.set(key)
        return result
    }

    /**
     * The details of the series the entry is matched with, matching it by title first if it isn't yet. Stored details
     * are used for [MAX_AGE_MS] unless [refresh] is true.
     */
    suspend fun series(
        mangaId: Int,
        refresh: Boolean,
    ): PornhwaDbSeriesState {
        val title = repository.mangaTitle(mangaId) ?: throw IllegalArgumentException("No manga with id $mangaId")
        val apiKey = keyStore.get() ?: return PornhwaDbSeriesState(PornhwaDbSeriesStatus.NO_API_KEY)
        val stored = repository.get(mangaId)

        if (stored != null && stored.seriesId == null) return PornhwaDbSeriesState(PornhwaDbSeriesStatus.NO_MATCH)
        if (stored?.details != null && !refresh && now() - stored.fetchedAt < MAX_AGE_MS) {
            val details = addGallery(apiKey, mangaId, stored.details, stored.fetchedAt)
            return PornhwaDbSeriesState(PornhwaDbSeriesStatus.MATCHED, details, stored.fetchedAt)
        }

        val seriesId =
            stored?.seriesId
                ?: try {
                    findSeriesId(apiKey, title)
                } catch (e: PornhwaDbException) {
                    return failure(e, stored)
                }
                ?: return PornhwaDbSeriesState(PornhwaDbSeriesStatus.NO_MATCH)

        return fetch(apiKey, mangaId, seriesId, stored)
    }

    /** Matches the entry with the series the user picked and fetches its details. */
    suspend fun link(
        mangaId: Int,
        seriesId: Long,
    ): PornhwaDbSeriesState {
        repository.mangaTitle(mangaId) ?: throw IllegalArgumentException("No manga with id $mangaId")
        val apiKey = keyStore.get() ?: return PornhwaDbSeriesState(PornhwaDbSeriesStatus.NO_API_KEY)
        repository.link(mangaId, seriesId)
        return fetch(apiKey, mangaId, seriesId, repository.get(mangaId))
    }

    /** Removes the match, so the entry isn't matched by title again until the user picks a series. */
    fun removeMatch(mangaId: Int): PornhwaDbSeriesState {
        repository.mangaTitle(mangaId) ?: throw IllegalArgumentException("No manga with id $mangaId")
        repository.removeMatch(mangaId)
        return PornhwaDbSeriesState(PornhwaDbSeriesStatus.NO_MATCH)
    }

    /**
     * Searches for "Find series". The search only finds exact phrases, so parts of the title are tried while nothing
     * is found, and the series that share the most words with the title come first.
     *
     * @throws PornhwaDbRequestException when the search can't be made.
     */
    suspend fun search(query: String): List<PornhwaDbSearchResult> {
        val apiKey = keyStore.get() ?: throw PornhwaDbRequestException(PornhwaDbSeriesStatus.NO_API_KEY)
        try {
            val results =
                PornhwaDbTitleSearch
                    .queriesFor(query)
                    .firstNotNullOfOrNull { api.search(apiKey, it).ifEmpty { null } }
                    .orEmpty()
            return PornhwaDbTitleSearch.sortByRelevance(query, results)
        } catch (e: PornhwaDbException) {
            logger.info { "A PornhwaDB search failed: ${e.message}" }
            throw PornhwaDbRequestException(statusOf(e))
        }
    }

    /** Several series can share a title, so only a single series listed under it is a match. */
    private suspend fun findSeriesId(
        apiKey: String,
        title: String,
    ): Long? {
        val query = title.withoutBracketedNotes()
        if (query.toComparableTitle() == null) return null
        val titles = comparableTitles(listOf(title, query))

        val results =
            query
                .withApostropheVariants()
                .firstNotNullOfOrNull { variant -> api.search(apiKey, variant).ifEmpty { null } }
                .orEmpty()
        return results
            .filter { it.title.toComparableTitle() in titles }
            .ifEmpty {
                results.take(MAX_ALTERNATIVE_LOOKUPS).filter { series ->
                    api.getAlternativeTitles(apiKey, series.id).any { it.toComparableTitle() in titles }
                }
            }.singleOrNull()
            ?.id
    }

    private suspend fun fetch(
        apiKey: String,
        mangaId: Int,
        seriesId: Long,
        stored: PornhwaDbMatch?,
    ): PornhwaDbSeriesState {
        val details =
            try {
                api.getDetails(apiKey, seriesId)
            } catch (e: PornhwaDbException) {
                return failure(e, stored)
            }
        val fetchedAt = now()
        repository.saveDetails(mangaId, details, fetchedAt)
        return PornhwaDbSeriesState(PornhwaDbSeriesStatus.MATCHED, addGallery(apiKey, mangaId, details, fetchedAt), fetchedAt)
    }

    /** Asks whether there is a gallery unless that is known. The details are still good when that fails. */
    private suspend fun addGallery(
        apiKey: String,
        mangaId: Int,
        details: PornhwaDbDetails,
        fetchedAt: Long,
    ): PornhwaDbDetails {
        if (details.hasGallery != null) return details
        val hasGallery =
            try {
                api.hasGallery(apiKey, details.seriesId, details.title)
            } catch (e: PornhwaDbException) {
                logger.info { "PornhwaDB didn't say whether a series has a gallery: ${e.message}" }
                return details
            }
        return details.copy(hasGallery = hasGallery).also { repository.saveDetails(mangaId, it, fetchedAt) }
    }

    /** Shows the stored details, if there are any, when PornhwaDB is offline or limiting requests. */
    private fun failure(
        e: PornhwaDbException,
        stored: PornhwaDbMatch?,
    ): PornhwaDbSeriesState {
        logger.info { "A PornhwaDB request failed: ${e.message}" }
        val status = statusOf(e)
        val details = stored?.details?.takeIf { status == PornhwaDbSeriesStatus.OFFLINE || status == PornhwaDbSeriesStatus.RATE_LIMITED }
        return PornhwaDbSeriesState(status, details, stored?.fetchedAt ?: 0, isCached = details != null)
    }

    private fun statusOf(e: PornhwaDbException): PornhwaDbSeriesStatus =
        when (e) {
            is PornhwaDbException.KeyRejected -> PornhwaDbSeriesStatus.KEY_REJECTED
            is PornhwaDbException.RateLimited -> PornhwaDbSeriesStatus.RATE_LIMITED
            is PornhwaDbException.NotFound -> PornhwaDbSeriesStatus.NO_MATCH
            is PornhwaDbException.Offline -> PornhwaDbSeriesStatus.OFFLINE
        }

    companion object {
        val MAX_AGE_MS = 7.days.inWholeMilliseconds
        private const val MAX_ALTERNATIVE_LOOKUPS = 5

        /** The service the GraphQL API uses. */
        val instance: PornhwaDbService by lazy { PornhwaDbService(PornhwaDbClient(), PornhwaDbApiKeyStore) }
    }
}
