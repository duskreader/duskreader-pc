/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

// Adapted from Duskreader for Android (mihon.data.pornhwadb.PornhwaDbServiceImpl).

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
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.time.Duration
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds

/** Why a request to PornhwaDB failed. None of these carry the API key. */
sealed class PornhwaDbException(
    message: String,
    cause: Throwable? = null,
) : Exception(message, cause) {
    /** The key was refused (401 or 403), or can't be sent in a header at all. */
    class KeyRejected(
        cause: Throwable? = null,
    ) : PornhwaDbException("PornhwaDB rejected the API key", cause)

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
    private val baseUrl: () -> String = PornhwaDbConfig::baseUrl,
) : PornhwaDbApi {
    private val json =
        Json {
            ignoreUnknownKeys = true
            coerceInputValues = true
        }

    private fun seriesUrl(): HttpUrl = "${baseUrl()}/api/v1/pornhwa".toHttpUrl()

    private fun trackingUrl(): HttpUrl = "${baseUrl()}/api/v1/me/tracking".toHttpUrl()

    override suspend fun checkApiKey(apiKey: String) {
        listOf(seriesUrl(), trackingUrl()).forEach {
            val url = it.newBuilder().addQueryParameter("limit", "1").build()
            execute(url, apiKey).close()
        }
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
                .addQueryParameter("limit", "50")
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
                .addQueryParameter("includes", "characters,chapters")
                .build()
        val series = get(url, apiKey, SeriesDto.serializer())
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
                series.chapters
                    .orEmpty()
                    .map {
                        PornhwaDbSceneData(
                            id = it.id,
                            chapterStart = it.chapterStart,
                            chapterEnd = it.chapterEnd,
                            description = it.description?.ifBlank { null },
                            tags = it.tags.orEmpty(),
                            characterIds = it.characters.orEmpty().map { character -> character.id },
                        )
                    }.sortedBy { it.chapterStart },
        )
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
    ): T =
        execute(url, apiKey).use { response ->
            try {
                val body = withContext(Dispatchers.IO) { response.body.string() }
                json.decodeFromString(PornhwaDbResponse.serializer(serializer), body).data
            } catch (e: SerializationException) {
                throw PornhwaDbException.Offline("PornhwaDB sent an unexpected answer", e)
            } catch (e: IllegalArgumentException) {
                throw PornhwaDbException.Offline("PornhwaDB sent an unexpected answer", e)
            } catch (e: IOException) {
                throw PornhwaDbException.Offline("PornhwaDB could not be reached", e)
            }
        }

    private suspend fun execute(
        url: HttpUrl,
        apiKey: String,
    ): okhttp3.Response {
        val headers =
            try {
                Headers.Builder().add(API_KEY_HEADER, apiKey).build()
            } catch (e: IllegalArgumentException) {
                // Headers can't hold every character, so a key with others is never a valid one. The message of the
                // original exception can contain the key, so it isn't kept.
                throw PornhwaDbException.KeyRejected()
            }
        val request =
            Request
                .Builder()
                .url(url)
                .headers(headers)
                .cacheControl(CacheControl.FORCE_NETWORK)
                .build()
        val response =
            try {
                withContext(Dispatchers.IO) { client.newCall(request).await() }
            } catch (e: IOException) {
                throw PornhwaDbException.Offline("PornhwaDB could not be reached: ${e.message}", e)
            }
        if (response.isSuccessful) return response
        response.close()
        throw when (response.code) {
            401, 403 -> {
                PornhwaDbException.KeyRejected()
            }

            404 -> {
                PornhwaDbException.NotFound()
            }

            HTTP_TOO_MANY_REQUESTS -> {
                PornhwaDbException.RateLimited(response.header("Retry-After")?.toIntOrNull()?.seconds ?: 1.minutes)
            }

            else -> {
                PornhwaDbException.Offline("PornhwaDB answered with HTTP ${response.code}")
            }
        }
    }

    companion object {
        const val API_KEY_HEADER = "X-API-Key"
        private const val MAX_QUERY_LENGTH = 200
        private const val HTTP_TOO_MANY_REQUESTS = 429

        /** Builds a client with no logging interceptor. The API allows 100 requests a minute. */
        fun newHttpClient(): OkHttpClient =
            OkHttpClient
                .Builder()
                .connectTimeout(15, TimeUnit.SECONDS)
                .readTimeout(30, TimeUnit.SECONDS)
                .callTimeout(1, TimeUnit.MINUTES)
                .rateLimit(permits = 90, period = 1.minutes)
                .build()

        val sharedClient: OkHttpClient by lazy { newHttpClient() }
    }
}
