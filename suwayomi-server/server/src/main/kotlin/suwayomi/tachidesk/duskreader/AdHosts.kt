/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

// Adapted from Duskreader for Android (mihon.data.adblock.AdHostRepositoryImpl and mihon.domain.adblock.model.AdHosts).

import io.github.oshai.kotlinlogging.KotlinLogging
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.time.Duration.Companion.days

/** Hosts that only serve ads, along with everything below them. */
class AdHosts(
    private val hosts: Set<String>,
) {
    operator fun contains(host: String): Boolean =
        generateSequence(host.lowercase()) { it.substringAfter('.', "").ifEmpty { null } }.any { it in hosts }

    companion object {
        // Rules with any other option only apply to some websites or some kinds of requests
        private val hostRule = Regex("""\|\|([a-z0-9.-]+)\^(\$(third-party|popup)(,(third-party|popup))?)?""")

        /** The hosts that [filterList], in the format of Adblock Plus, blocks completely. */
        fun parse(filterList: Sequence<String>): Set<String> =
            filterList.mapNotNullTo(HashSet()) { hostRule.matchEntire(it)?.groupValues?.get(1) }
    }
}

/** Keeps the ad hosts of EasyList in [file], and downloads them again once they are a week old. */
class AdHostStore(
    private val file: File,
    private val now: () -> Long = System::currentTimeMillis,
    private val listUrl: () -> String = ::configuredListUrl,
) {
    private val logger = KotlinLogging.logger {}

    // The gallery waits for this, and an old list is better than a long wait
    private val client by lazy { OkHttpClient.Builder().callTimeout(10, TimeUnit.SECONDS).build() }

    @Synchronized
    fun get(): AdHosts {
        if (now() - file.lastModified() > MAX_AGE_MS) download()
        return AdHosts(if (file.exists()) file.readLines().toHashSet() else emptySet())
    }

    private fun download() {
        try {
            val request = Request.Builder().url(listUrl()).build()
            val hosts =
                client.newCall(request).execute().use { response ->
                    if (!response.isSuccessful) throw IOException("HTTP ${response.code}")
                    response.body.charStream().useLines { AdHosts.parse(it) }
                }
            if (hosts.isEmpty()) return
            file.parentFile?.mkdirs()
            file.writeText(hosts.joinToString("\n"))
        } catch (e: IOException) {
            logger.warn { "The list of ad hosts could not be updated: ${e.message}" }
        }
    }

    companion object {
        const val LIST_URL_PROPERTY = "duskreader.adHosts.listUrl"
        private const val DEFAULT_LIST_URL = "https://easylist.to/easylist/easylist.txt"
        private val MAX_AGE_MS = 7.days.inWholeMilliseconds

        /** Can be changed for the browser tests. */
        private fun configuredListUrl(): String = System.getProperty(LIST_URL_PROPERTY)?.takeIf { it.isNotBlank() } ?: DEFAULT_LIST_URL
    }
}
