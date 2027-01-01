/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.update

import eu.kanade.tachiyomi.network.await
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerializationException
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import okhttp3.CacheControl
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

/** Why asking for releases or downloading failed. */
sealed class ReleaseException(
    message: String,
    cause: Throwable? = null,
) : Exception(message, cause) {
    /** GitHub (or the release server) can't be reached, or sent something unreadable. */
    class Offline(
        message: String,
        cause: Throwable? = null,
    ) : ReleaseException(message, cause)

    /** GitHub limits requests without an account to 60 an hour for each address; [retryAt] is when it allows more (ms). */
    class RateLimited(
        val retryAt: Long,
    ) : ReleaseException("GitHub is limiting requests")

    /** The file is larger than it may be. */
    class TooLarge : ReleaseException("The file is larger than expected")
}

/** Where releases come from, so tests can use a fake server. */
interface ReleaseSource {
    suspend fun releases(): List<GitHubRelease>

    /** A small text file, like the checksum file. */
    suspend fun text(
        url: String,
        maxBytes: Long,
    ): String

    /**
     * Downloads [url] to [target], at most [maxBytes], telling [onProgress] how far it got. Returns the file's SHA-256
     * in lower-case hex, worked out while downloading.
     */
    suspend fun download(
        url: String,
        target: File,
        maxBytes: Long,
        onProgress: (downloaded: Long, total: Long?) -> Unit,
    ): String
}

/**
 * Reads the releases of duskreader/duskreader-pc from GitHub's REST API, without an account. The client is our own,
 * without Suwayomi's request logging, and sends nothing about the user: only the app's name and version as the user
 * agent, which GitHub asks every client to send.
 */
class GitHubReleaseClient(
    private val client: OkHttpClient = sharedClient,
    private val releasesUrl: () -> String = UpdateConfig::releasesUrl,
    private val now: () -> Long = System::currentTimeMillis,
) : ReleaseSource {
    private val json =
        Json {
            ignoreUnknownKeys = true
            coerceInputValues = true
        }

    override suspend fun releases(): List<GitHubRelease> {
        val request =
            request("${releasesUrl()}?per_page=$PAGE_SIZE")
                .newBuilder()
                .header("Accept", "application/vnd.github+json")
                .header("X-GitHub-Api-Version", "2022-11-28")
                .build()
        return execute(request).use { response ->
            try {
                json.decodeFromString(ListSerializer(GitHubRelease.serializer()), readText(response, MAX_LIST_BYTES))
            } catch (e: SerializationException) {
                throw ReleaseException.Offline("The release list could not be read", e)
            } catch (e: IllegalArgumentException) {
                throw ReleaseException.Offline("The release list could not be read", e)
            }
        }
    }

    override suspend fun text(
        url: String,
        maxBytes: Long,
    ): String = execute(request(url)).use { readText(it, maxBytes) }

    override suspend fun download(
        url: String,
        target: File,
        maxBytes: Long,
        onProgress: (downloaded: Long, total: Long?) -> Unit,
    ): String {
        val response = execute(request(url).newBuilder().header("Accept", "application/octet-stream").build())
        return response.use {
            val total = it.body.contentLength().takeIf { length -> length >= 0 }
            if (total != null && total > maxBytes) throw ReleaseException.TooLarge()
            val digest = MessageDigest.getInstance("SHA-256")
            withContext(Dispatchers.IO) {
                try {
                    target.parentFile?.mkdirs()
                    it.body.byteStream().use { input ->
                        target.outputStream().use { output ->
                            val buffer = ByteArray(64 * 1024)
                            var downloaded = 0L
                            var lastReported = 0L
                            while (true) {
                                ensureActive()
                                val count = input.read(buffer)
                                if (count < 0) break
                                downloaded += count
                                if (downloaded > maxBytes) throw ReleaseException.TooLarge()
                                digest.update(buffer, 0, count)
                                output.write(buffer, 0, count)
                                if (downloaded - lastReported >= PROGRESS_STEP) {
                                    lastReported = downloaded
                                    onProgress(downloaded, total)
                                }
                            }
                            onProgress(downloaded, total)
                        }
                    }
                } catch (e: IOException) {
                    throw ReleaseException.Offline("The download stopped: ${e.message}", e)
                }
            }
            digest.digest().joinToString("") { byte -> "%02x".format(byte) }
        }
    }

    private fun request(url: String): Request =
        Request
            .Builder()
            .url(url)
            .header("User-Agent", "DuskreaderPC/${UpdateConfig.currentVersion}")
            .cacheControl(CacheControl.FORCE_NETWORK)
            .build()

    private suspend fun execute(request: Request): Response {
        val response =
            try {
                withContext(Dispatchers.IO) { client.newCall(request).await() }
            } catch (e: IOException) {
                throw ReleaseException.Offline("The release server could not be reached: ${e.message}", e)
            } catch (e: IllegalArgumentException) {
                throw ReleaseException.Offline("The release address is not valid", e)
            }
        if (response.isSuccessful) return response
        response.close()
        // GitHub answers 403 (or 429) with no requests left, and says when the window ends
        val remaining = response.header("X-RateLimit-Remaining")?.toLongOrNull()
        val resetAt = response.header("X-RateLimit-Reset")?.toLongOrNull()
        val retryAfter = response.header("Retry-After")?.toLongOrNull()
        if (response.code == 429 || (response.code == 403 && (remaining == 0L || retryAfter != null))) {
            val retryAt =
                when {
                    retryAfter != null -> now() + retryAfter.coerceIn(1, MAX_WAIT_SECONDS) * 1000
                    resetAt != null -> (resetAt * 1000).coerceIn(now() + 1000, now() + MAX_WAIT_SECONDS * 1000)
                    else -> now() + 60_000
                }
            throw ReleaseException.RateLimited(retryAt)
        }
        throw ReleaseException.Offline("The release server answered ${response.code}")
    }

    private suspend fun readText(
        response: Response,
        maxBytes: Long,
    ): String =
        withContext(Dispatchers.IO) {
            try {
                val source = response.body.source()
                if (source.request(maxBytes + 1)) throw ReleaseException.TooLarge()
                source.buffer.readUtf8()
            } catch (e: IOException) {
                throw ReleaseException.Offline("The answer could not be read: ${e.message}", e)
            }
        }

    companion object {
        private const val PAGE_SIZE = 30
        private const val MAX_LIST_BYTES = 4L * 1024 * 1024
        private const val PROGRESS_STEP = 256L * 1024
        private const val MAX_WAIT_SECONDS = 3_600L

        fun newHttpClient(): OkHttpClient =
            OkHttpClient
                .Builder()
                .connectTimeout(15, TimeUnit.SECONDS)
                .readTimeout(60, TimeUnit.SECONDS)
                // GitHub's download addresses redirect to its file host
                .followRedirects(true)
                .followSslRedirects(false)
                .build()

        val sharedClient: OkHttpClient by lazy { newHttpClient() }
    }
}
