/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

// Features 8 and 9 (similar series, ratings and reviews). Adapted from Duskreader for Android,
// https://github.com/duskreader/duskreader (mihon.data.pornhwadb.PornhwaDbServiceImpl: its trackingClient and the
// handling of INSUFFICIENT_SCOPE answers).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import eu.kanade.tachiyomi.network.interceptor.rateLimit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import kotlin.time.Duration.Companion.minutes

/**
 * What a request asks the key to do, which decides what a 403 answer means and which request limit applies. The scope
 * names are the ones PornhwaDB gives in INSUFFICIENT_SCOPE answers.
 */
enum class PornhwaDbAccess(
    val scope: String,
) {
    /** The catalogue: series, characters, scenes, similar series and reviews. */
    CATALOGUE("catalogue:read"),

    /** Reading the user's own library: reading status, rating and favourite. */
    LIBRARY_READ("library:read"),

    /** Changing the user's own library. At most [PornhwaDbFeatureRequests.WRITES_PER_MINUTE] are sent a minute. */
    LIBRARY_WRITE("library:write"),
}

/**
 * Why a request to the user's own PornhwaDB library was refused (403). Kept apart from [PornhwaDbException], whose
 * cases the first version's code lists in full, so the first version's code needs no change. None carry the API key.
 */
sealed class PornhwaDbLibraryException(
    message: String,
) : Exception(message) {
    /**
     * The key works, but lacks the permission the request needs, such as library:write. [scope] is the permission
     * PornhwaDB named, or the one the request needs when it named none. Catalogue requests still count a 403 as
     * [PornhwaDbException.KeyRejected], so features that need nothing more keep working with such a key.
     */
    class PermissionMissing(
        val scope: String,
    ) : PornhwaDbLibraryException("The PornhwaDB API key lacks the $scope permission")

    /**
     * PornhwaDB refused a change although the key may make it, for example because new accounts have to wait a day
     * before they can rate. [code] is PornhwaDB's error code, if any.
     */
    class NotAllowed(
        val code: String? = null,
    ) : PornhwaDbLibraryException("PornhwaDB didn't allow the change" + (code?.let { " ($it)" } ?: ""))
}

/**
 * Sends the requests of later features through [client], the first version's client, so the X-API-Key header, the
 * shared limit of 90 requests a minute, the rate gate (X-RateLimit headers and 429 answers), the offline handling
 * and 401 answers are exactly the same for them.
 *
 * Changes to the user's library go through [writeClient], which adds a limit of [WRITES_PER_MINUTE] a minute to the 90
 * a minute all requests share, like the Android app's trackingClient (PornhwaDB allows 30 such changes a minute). With
 * a [client] built on another OkHttp client than the shared one (in tests), pass [withWriteLimit] of that client.
 */
class PornhwaDbFeatureRequests(
    private val client: PornhwaDbClient = PornhwaDbClient(),
    private val writeClient: OkHttpClient = sharedWriteClient,
) {
    internal val json =
        Json {
            ignoreUnknownKeys = true
            coerceInputValues = true
        }

    /** /api/v1/pornhwa/{seriesId}. */
    fun seriesUrl(seriesId: Long): HttpUrl.Builder =
        "${client.baseUrl()}/api/v1/pornhwa"
            .toHttpUrl()
            .newBuilder()
            .addPathSegment(seriesId.toString())

    /** /api/v1/me/tracking, the user's own library. */
    fun libraryUrl(): HttpUrl.Builder = "${client.baseUrl()}/api/v1/me/tracking".toHttpUrl().newBuilder()

    /** Images may be given relative to the website. */
    fun absoluteUrl(url: String?): String? {
        if (url.isNullOrBlank()) return null
        return client
            .baseUrl()
            .toHttpUrl()
            .resolve(url)
            ?.toString() ?: url
    }

    /** Reads the data of an answer. */
    internal suspend fun <T> get(
        url: HttpUrl,
        apiKey: String,
        serializer: KSerializer<T>,
        access: PornhwaDbAccess = PornhwaDbAccess.CATALOGUE,
    ): T = read(url, apiKey, PornhwaDbResponse.serializer(serializer), access, "GET", null).data

    /**
     * Sends a change to the user's library ([PornhwaDbAccess.LIBRARY_WRITE]) with [method] and the JSON [body], and
     * reads the data of the answer. A null [body] sends none, which the API wants for DELETE.
     */
    internal suspend fun <T> send(
        method: String,
        url: HttpUrl,
        apiKey: String,
        body: String?,
        serializer: KSerializer<T>,
    ): T = read(url, apiKey, PornhwaDbResponse.serializer(serializer), PornhwaDbAccess.LIBRARY_WRITE, method, body).data

    /** Like [send], for answers whose body isn't needed (such as 204 No Content). */
    internal suspend fun send(
        method: String,
        url: HttpUrl,
        apiKey: String,
        body: String?,
    ) {
        execute(url, apiKey, PornhwaDbAccess.LIBRARY_WRITE, method, body).close()
    }

    private suspend fun <T> read(
        url: HttpUrl,
        apiKey: String,
        serializer: KSerializer<T>,
        access: PornhwaDbAccess,
        method: String,
        body: String?,
    ): T =
        execute(url, apiKey, access, method, body).use { response ->
            try {
                val text = withContext(Dispatchers.IO) { response.body.string() }
                json.decodeFromString(serializer, text)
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
        access: PornhwaDbAccess,
        method: String,
        body: String?,
    ): okhttp3.Response =
        client.execute(
            url = url,
            apiKey = apiKey,
            method = method,
            body = body?.toRequestBody(JSON_MEDIA_TYPE),
            httpClient = if (access == PornhwaDbAccess.LIBRARY_WRITE) writeClient else null,
        ) { httpCode, error -> rejected(access, httpCode, error) }

    companion object {
        /** Changes to the user's library a minute. PornhwaDB allows 30; the Android app sends at most 28. */
        const val WRITES_PER_MINUTE = 28

        private const val INSUFFICIENT_SCOPE = "INSUFFICIENT_SCOPE"
        private val SCOPE = Regex("[a-z]{1,32}:[a-z]{1,32}")
        private val JSON_MEDIA_TYPE = "application/json; charset=utf-8".toMediaType()

        /** [client] with the extra limit for changes to the user's library; its own limits still count them too. */
        fun withWriteLimit(client: OkHttpClient): OkHttpClient =
            client
                .newBuilder()
                .rateLimit(permits = WRITES_PER_MINUTE, period = 1.minutes)
                .build()

        /** The first version's shared client with the extra limit, so both limits are shared by every change. */
        val sharedWriteClient: OkHttpClient by lazy { withWriteLimit(PornhwaDbClient.sharedClient) }

        /** The instance the services of features 8 and 9 use. */
        val shared: PornhwaDbFeatureRequests by lazy { PornhwaDbFeatureRequests() }

        /**
         * The permission an INSUFFICIENT_SCOPE answer names in details.requiredScope, such as library:write, if it
         * looks like one. Other answers may hold details of any shape, which are left alone.
         */
        internal fun requiredScopeOf(details: JsonElement?): String? =
            ((details as? JsonObject)?.get("requiredScope") as? JsonPrimitive)
                ?.takeIf { it.isString }
                ?.content
                ?.takeIf { SCOPE.matches(it) }

        /**
         * What a 401 or 403 means. A 401 is always a rejected key. For the catalogue a 403 is too (the first version's
         * behaviour), so a key without catalogue:read is rejected. For the user's library it is a missing permission,
         * or, for a change whose permission PornhwaDB doesn't say is missing, a refusal such as a new account that
         * can't rate yet. Only a value that looks like a permission name is taken from the answer.
         */
        internal fun rejected(
            access: PornhwaDbAccess,
            httpCode: Int,
            error: ErrorDto?,
        ): Exception {
            val requiredScope = requiredScopeOf(error?.details)
            return when {
                httpCode != 403 || access == PornhwaDbAccess.CATALOGUE -> PornhwaDbException.KeyRejected(error?.code)
                error?.code == INSUFFICIENT_SCOPE -> PornhwaDbLibraryException.PermissionMissing(requiredScope ?: access.scope)
                access == PornhwaDbAccess.LIBRARY_WRITE -> PornhwaDbLibraryException.NotAllowed(error?.code)
                else -> PornhwaDbLibraryException.PermissionMissing(access.scope)
            }
        }
    }
}
