/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.data.pornhwadb.PornhwaDbServiceImpl), and checked against PornhwaDB's API
// reference (v1.4.0).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import eu.kanade.tachiyomi.network.await
import eu.kanade.tachiyomi.network.interceptor.rateLimit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import okhttp3.CacheControl
import okhttp3.Headers
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody // Duskreader pc-features
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds

/** Why a request to PornhwaDB failed. None of these carry the API key. */
sealed class PornhwaDbException(
    message: String,
    cause: Throwable? = null,
) : Exception(message, cause) {
    /**
     * The key was refused (401), may not be used for the catalogue (403: suspended account, missing catalogue:read
     * permission, or a disabled key), or can't be sent in a header at all. [code] is PornhwaDB's error code, if any.
     */
    class KeyRejected(
        val code: String? = null,
        cause: Throwable? = null,
    ) : PornhwaDbException("PornhwaDB rejected the API key" + (code?.let { " ($it)" } ?: ""), cause)

    /** Too many requests (429). */
    class RateLimited(
        val retryAfter: Duration,
    ) : PornhwaDbException("PornhwaDB is limiting requests, retry after $retryAfter")

    /** The series doesn't exist (404). */
    class NotFound : PornhwaDbException("PornhwaDB doesn't know this series")

    /** PornhwaDB can't be reached, or answered with a server error or something unreadable. */
    class Offline(
        message: String,
        cause: Throwable? = null,
    ) : PornhwaDbException(message, cause)
}

/** What the rest of our code needs from PornhwaDB, so that it can be replaced in tests. */
interface PornhwaDbApi {
    /** Throws [PornhwaDbException] unless PornhwaDB accepts [apiKey]. */
    suspend fun checkApiKey(apiKey: String)

    suspend fun search(
        apiKey: String,
        query: String,
    ): List<PornhwaDbSearchResult>

    suspend fun getAlternativeTitles(
        apiKey: String,
        seriesId: Long,
    ): List<String>

    suspend fun getDetails(
        apiKey: String,
        seriesId: Long,
    ): PornhwaDbDetails

    /** Whether the website has images of a series, which its details don't say. */
    suspend fun hasGallery(
        apiKey: String,
        seriesId: Long,
        title: String,
    ): Boolean
}

/**
 * Remembers when PornhwaDB said to wait (a 429 answer, or no requests left in the current minute), so that no request
 * is sent before then. PornhwaDB counts requests per key in fixed one-minute windows.
 */
class PornhwaDbRateGate(
    private val now: () -> Long = System::currentTimeMillis,
) {
    @Volatile
    private var blockedUntil = 0L

    /** How long to wait before the next request, or null if one can be sent now. */
    fun waitTime(): Duration? = (blockedUntil - now()).takeIf { it > 0 }?.milliseconds

    fun blockFor(duration: Duration) {
        val until = now() + duration.inWholeMilliseconds
        if (until > blockedUntil) blockedUntil = until
    }

    /** Reads the rate limit headers of an accepted request. */
    fun update(headers: Headers) {
        val remaining = headers[RATE_LIMIT_REMAINING]?.toLongOrNull() ?: return
        if (remaining > 0) return
        val resetAt = headers[RATE_LIMIT_RESET]?.toLongOrNull() ?: return
        // The window is a minute long, so a later reset time means the clocks differ; never wait longer than that.
        blockFor((resetAt * 1000 - now()).milliseconds.coerceIn(Duration.ZERO, 1.minutes))
    }

    internal fun clear() {
        blockedUntil = 0
    }

    companion object {
        const val RATE_LIMIT_REMAINING = "X-RateLimit-Remaining"
        const val RATE_LIMIT_RESET = "X-RateLimit-Reset"
    }
}

object PornhwaDbConfig {
    const val BASE_URL_PROPERTY = "duskreader.pornhwadb.baseUrl"
    const val BASE_URL_ENV = "DUSKREADER_PORNHWADB_BASE_URL"
    const val DEFAULT_BASE_URL = "https://pornhwadb.com"

    /** Read on every call, so that tests and the stand-in server can change it. */
    fun baseUrl(): String =
        (
            System.getProperty(BASE_URL_PROPERTY)?.takeIf { it.isNotBlank() }
                ?: System.getenv(BASE_URL_ENV)?.takeIf { it.isNotBlank() }
                ?: DEFAULT_BASE_URL
        ).trim().trimEnd('/')

    fun galleryPageUrl(
        seriesId: Long,
        slug: String,
    ): String = "${seriesPageUrl(seriesId, slug)}/gallery"

    fun seriesPageUrl(
        seriesId: Long,
        slug: String,
    ): String = "${baseUrl()}/pornhwa/$seriesId/$slug"
}

/**
 * Talks to the PornhwaDB API.
 *
 * The network client is our own, without the request logging Suwayomi's shared client has, so the key sent in the
 * X-API-Key header never reaches a log. It still goes through the JVM's proxy settings.
 */
class PornhwaDbClient(
    private val client: OkHttpClient = sharedClient,
    private val rateGate: PornhwaDbRateGate = sharedRateGate,
    internal val baseUrl: () -> String = PornhwaDbConfig::baseUrl, // Duskreader pc-features: internal
) : PornhwaDbApi {
    private val json =
        Json {
            ignoreUnknownKeys = true
            coerceInputValues = true
        }

    private fun seriesUrl(): HttpUrl = "${baseUrl()}/api/v1/pornhwa".toHttpUrl()

    /**
     * Asks for one series, which needs the catalogue:read permission, the only one this app uses. (The Android app also
     * asks for the tracking list, which needs library:read, because it syncs the reading library.)
     */
    override suspend fun checkApiKey(apiKey: String) {
        val url = seriesUrl().newBuilder().addQueryParameter("limit", "1").build()
        execute(url, apiKey).close()
    }

    override suspend fun search(
        apiKey: String,
        query: String,
    ): List<PornhwaDbSearchResult> {
        val url =
            seriesUrl()
                .newBuilder()
                .addQueryParameter("search", query.take(MAX_QUERY_LENGTH))
                .addQueryParameter("fields", "id,title,coverImage,authors,artists")
                .addQueryParameter("limit", SEARCH_LIMIT.toString())
                .build()
        return get(url, apiKey, listSerializer<SeriesSearchResultDto>()).map {
            PornhwaDbSearchResult(
                id = it.id,
                title = it.title,
                coverUrl = absoluteUrl(it.coverImage),
                creators = (it.authors.orEmpty() + it.artists.orEmpty()).distinct(),
            )
        }
    }

    override suspend fun getAlternativeTitles(
        apiKey: String,
        seriesId: Long,
    ): List<String> {
        val url =
            seriesUrl()
                .newBuilder()
                .addPathSegment(seriesId.toString())
                .addQueryParameter("fields", "alternativeTitles")
                .build()
        return get(url, apiKey, AlternativeTitlesDto.serializer()).alternativeTitles.orEmpty()
    }

    override suspend fun getDetails(
        apiKey: String,
        seriesId: Long,
    ): PornhwaDbDetails {
        val url =
            seriesUrl()
                .newBuilder()
                .addPathSegment(seriesId.toString())
                .addQueryParameter("includes[]", "characters")
                .addQueryParameter("includes[]", "chapters")
                .build()
        val series = get(url, apiKey, SeriesDto.serializer())
        val included = series.chapters.orEmpty()
        val pagination = series.chaptersPagination
        val total = pagination?.total
        val sceneDtos =
            if (total != null && (pagination.included ?: included.size) < total) {
                (included + getAllScenes(apiKey, series.id)).distinctBy { it.id }
            } else {
                included
            }
        return PornhwaDbDetails(
            seriesId = series.id,
            slug = series.slug,
            title = series.title,
            characters =
                series.characters.orEmpty().map {
                    PornhwaDbCharacterData(
                        id = it.id,
                        name = it.name,
                        image = absoluteUrl(it.image),
                        role = it.role?.ifBlank { null },
                        description = it.description?.ifBlank { null },
                    )
                },
            scenes =
                sceneDtos
                    .map {
                        PornhwaDbSceneData(
                            id = it.id,
                            chapterStart = it.chapterStart,
                            chapterEnd = it.chapterEnd,
                            description = it.description?.ifBlank { null },
                            tags = it.tags.orEmpty(),
                            characterIds = it.characters.orEmpty().map { character -> character.id },
                        )
                    }.sortedWith(compareBy({ it.chapterStart }, { it.id })),
        )
    }

    override suspend fun hasGallery(
        apiKey: String,
        seriesId: Long,
        title: String,
    ): Boolean {
        val url =
            seriesUrl()
                .newBuilder()
                .addQueryParameter("search", title.take(MAX_QUERY_LENGTH))
                .addQueryParameter("hasGallery", "true")
                .addQueryParameter("fields", "id")
                .addQueryParameter("limit", GALLERY_SEARCH_LIMIT.toString())
                .build()
        return get(url, apiKey, listSerializer<IdDto>()).any { it.id == seriesId }
    }

    /** Reads a series' scenes page by page, for series with more than the details include. */
    private suspend fun getAllScenes(
        apiKey: String,
        seriesId: Long,
    ): List<SceneDto> {
        val scenes = mutableListOf<SceneDto>()
        for (page in 1..MAX_SCENE_PAGES) {
            val url =
                seriesUrl()
                    .newBuilder()
                    .addPathSegment(seriesId.toString())
                    .addPathSegment("chapters")
                    .addQueryParameter("page", page.toString())
                    .addQueryParameter("limit", SCENE_PAGE_SIZE.toString())
                    .build()
            val response = getPage(url, apiKey, SceneDto.serializer())
            scenes += response.data
            if (response.pagination?.hasMore != true || response.data.isEmpty()) break
        }
        return scenes
    }

    /** Images may be given relative to the website. */
    private fun absoluteUrl(url: String?): String? {
        if (url.isNullOrBlank()) return null
        return baseUrl().toHttpUrl().resolve(url)?.toString() ?: url
    }

    private inline fun <reified T> listSerializer(): KSerializer<List<T>> = kotlinx.serialization.builtins.ListSerializer(serializer<T>())

    private inline fun <reified T> serializer(): KSerializer<T> = kotlinx.serialization.serializer()

    private suspend fun <T> get(
        url: HttpUrl,
        apiKey: String,
        serializer: KSerializer<T>,
    ): T = read(url, apiKey, PornhwaDbResponse.serializer(serializer)).data

    private suspend fun <T> getPage(
        url: HttpUrl,
        apiKey: String,
        serializer: KSerializer<T>,
    ): PornhwaDbPageResponse<T> = read(url, apiKey, PornhwaDbPageResponse.serializer(serializer))

    private suspend fun <T> read(
        url: HttpUrl,
        apiKey: String,
        serializer: KSerializer<T>,
    ): T =
        execute(url, apiKey).use { response ->
            try {
                val body = withContext(Dispatchers.IO) { response.body.string() }
                json.decodeFromString(serializer, body)
            } catch (e: SerializationException) {
                throw PornhwaDbException.Offline("PornhwaDB sent an unexpected answer", e)
            } catch (e: IllegalArgumentException) {
                throw PornhwaDbException.Offline("PornhwaDB sent an unexpected answer", e)
            } catch (e: IOException) {
                throw PornhwaDbException.Offline("PornhwaDB could not be reached", e)
            }
        }

    // Duskreader pc-features: internal, with a method, a body, another client and what a 401 or 403 means, for the
    // requests of later features (PornhwaDbFeatureRequests.kt)
    internal suspend fun execute(
        url: HttpUrl,
        apiKey: String,
        method: String = "GET", // Duskreader pc-features
        body: RequestBody? = null, // Duskreader pc-features
        httpClient: OkHttpClient? = null, // Duskreader pc-features
        // Duskreader pc-features
        rejected: (Int, ErrorDto?) -> Exception = { _, error -> PornhwaDbException.KeyRejected(error?.code) },
    ): okhttp3.Response {
        val headers =
            try {
                Headers.Builder().add(API_KEY_HEADER, apiKey).build()
            } catch (e: IllegalArgumentException) {
                // Headers can't hold every character, so a key with others is never a valid one. The message of the
                // original exception can contain the key, so it isn't kept.
                throw PornhwaDbException.KeyRejected()
            }
        rateGate.waitTime()?.let { throw PornhwaDbException.RateLimited(it.roundUpToSeconds()) }
        val request =
            Request
                .Builder()
                .url(url)
                .headers(headers)
                .cacheControl(CacheControl.FORCE_NETWORK)
                .method(method, body) // Duskreader pc-features
                .build()
        val response =
            try {
                withContext(Dispatchers.IO) { (httpClient ?: client).newCall(request).await() } // Duskreader pc-features
            } catch (e: IOException) {
                throw PornhwaDbException.Offline("PornhwaDB could not be reached: ${e.message}", e)
            }
        rateGate.update(response.headers)
        if (response.isSuccessful) return response
        val error = response.use { readError(it) }
        val reference = listOfNotNull(error?.code, error?.requestId?.let { "request $it" }).joinToString(", ")
        throw when (response.code) {
            401, 403 -> {
                rejected(response.code, error) // Duskreader pc-features
            }

            404 -> {
                PornhwaDbException.NotFound()
            }

            HTTP_TOO_MANY_REQUESTS -> {
                val retryAfter =
                    (
                        response.header("Retry-After")?.toLongOrNull()?.seconds
                            ?: error?.retryAfter?.seconds
                            ?: 1.minutes
                    ).coerceIn(1.seconds, MAX_RETRY_AFTER)
                rateGate.blockFor(retryAfter)
                PornhwaDbException.RateLimited(retryAfter)
            }

            else -> {
                PornhwaDbException.Offline(
                    "PornhwaDB answered with HTTP ${response.code}" + if (reference.isEmpty()) "" else " ($reference)",
                )
            }
        }
    }

    /**
     * Reads the code and request id of an error answer. Only values that look like a code and an id are kept, so
     * nothing else from the answer reaches a log.
     */
    private suspend fun readError(response: okhttp3.Response): ErrorDto? =
        try {
            val body = withContext(Dispatchers.IO) { response.peekBody(MAX_ERROR_BODY_BYTES).string() }
            val error = json.decodeFromString(ErrorDto.serializer(), body)
            ErrorDto(
                code = error.code?.takeIf { ERROR_CODE.matches(it) },
                requestId = error.requestId?.takeIf { REQUEST_ID.matches(it) },
                retryAfter = error.retryAfter?.takeIf { it > 0 },
                details = error.details, // Duskreader pc-features: checked where it's used
            )
        } catch (e: SerializationException) {
            null
        } catch (e: IllegalArgumentException) {
            null
        } catch (e: IOException) {
            null
        }

    private fun Duration.roundUpToSeconds(): Duration = ((inWholeMilliseconds + 999) / 1000).seconds

    companion object {
        const val API_KEY_HEADER = "X-API-Key"

        /** The longest search the API accepts. */
        private const val MAX_QUERY_LENGTH = 200
        private const val SEARCH_LIMIT = 50
        private const val GALLERY_SEARCH_LIMIT = 100

        /** The largest page the API gives. */
        private const val SCENE_PAGE_SIZE = 100

        /** At most this many pages of scenes (5,000 scenes) are read for one series. */
        private const val MAX_SCENE_PAGES = 50
        private const val HTTP_TOO_MANY_REQUESTS = 429
        private val MAX_RETRY_AFTER = 10.minutes
        private const val MAX_ERROR_BODY_BYTES = 16L * 1024
        private val ERROR_CODE = Regex("[A-Z][A-Z_]{0,63}")
        private val REQUEST_ID = Regex("[0-9A-Za-z-]{1,64}")

        /** Builds a client with no logging interceptor. Keys are allowed 100 requests a minute by default. */
        fun newHttpClient(): OkHttpClient =
            OkHttpClient
                .Builder()
                .connectTimeout(15, TimeUnit.SECONDS)
                .readTimeout(30, TimeUnit.SECONDS)
                .callTimeout(1, TimeUnit.MINUTES)
                .rateLimit(permits = 90, period = 1.minutes)
                .build()

        val sharedClient: OkHttpClient by lazy { newHttpClient() }

        val sharedRateGate = PornhwaDbRateGate()
    }
}
