/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.update

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (tachiyomi.domain.release.interactor.GetApplicationRelease, tachiyomi.data.release.GitLabRelease).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/** A release as GitHub's REST API lists it (only the fields we read). */
@Serializable
data class GitHubRelease(
    @SerialName("tag_name")
    val tagName: String,
    val name: String? = null,
    val body: String? = null,
    val draft: Boolean = false,
    val prerelease: Boolean = false,
    @SerialName("html_url")
    val htmlUrl: String = "",
    @SerialName("published_at")
    val publishedAt: String? = null,
    val assets: List<GitHubAsset> = emptyList(),
)

@Serializable
data class GitHubAsset(
    val name: String,
    val size: Long = 0,
    @SerialName("browser_download_url")
    val downloadUrl: String,
)

/** Why a release can't be downloaded from inside the app. */
enum class AssetProblem {
    NO_WINDOWS_FILE,
    NO_CHECKSUM,
}

data class AssetPick(
    val zip: GitHubAsset?,
    val sums: GitHubAsset?,
    val problem: AssetProblem?,
)

/**
 * The rules of updating, without any input or output, so they can be tested on their own. The web interface repeats
 * the version and file rules in Updates.logic.ts for its explanations; both are tested with the same cases.
 */
object UpdateLogic {
    /** The file that holds the checksums of a release, in the format sha256sum writes. */
    const val CHECKSUM_ASSET_NAME = "SHA256SUMS.txt"

    /** The folder inside the zip that holds the app. */
    const val PACKAGE_FOLDER = "DuskreaderPC"

    fun windowsAssetName(version: String): String = "DuskreaderPC-windows-${stripV(version)}.zip"

    fun stripV(version: String): String = version.trim().removePrefix("v").removePrefix("V")

    /**
     * [command] in a window of its own. Java hides the window of a program it starts when it has none itself, as under
     * "Duskreader PC.exe", and the updater's has to be seen. Quoted, so cmd leaves characters like & in paths alone.
     */
    fun inNewWindow(command: List<String>): List<String> = listOf("cmd.exe", "/c", "start", "\"Duskreader\"") + command.map { "\"$it\"" }

    private val VERSION = Regex("""^(\d{1,6}(?:\.\d{1,6}){0,3})(?:-([0-9A-Za-z.-]{1,40}))?$""")

    private data class Parsed(
        val numbers: List<Int>,
        val suffix: String,
    )

    private fun parse(version: String): Parsed? {
        val match = VERSION.matchEntire(stripV(version)) ?: return null
        return Parsed(match.groupValues[1].split('.').map { it.toInt() }, match.groupValues[2])
    }

    fun isVersion(version: String): Boolean = parse(version) != null

    /**
     * Negative when [a] is older than [b], positive when newer, 0 when the same; null when either isn't a version.
     * Missing parts count as 0, like the Android app; "0.2.0-beta.1" comes before "0.2.0".
     */
    fun compare(
        a: String,
        b: String,
    ): Int? {
        val left = parse(a) ?: return null
        val right = parse(b) ?: return null
        for (index in 0 until maxOf(left.numbers.size, right.numbers.size)) {
            val l = left.numbers.getOrElse(index) { 0 }
            val r = right.numbers.getOrElse(index) { 0 }
            if (l != r) return l.compareTo(r)
        }
        return when {
            left.suffix == right.suffix -> 0
            left.suffix.isEmpty() -> 1
            right.suffix.isEmpty() -> -1
            else -> left.suffix.compareTo(right.suffix).coerceIn(-1, 1)
        }
    }

    fun isNewer(
        candidate: String,
        current: String,
    ): Boolean = (compare(candidate, current) ?: 0) > 0

    /** Published releases newer than [current], newest first. Drafts, pre-releases and tags that aren't versions are left out. */
    fun newerReleases(
        releases: List<GitHubRelease>,
        current: String,
    ): List<GitHubRelease> =
        releases
            .filter { !it.draft && !it.prerelease && isNewer(it.tagName, current) }
            .sortedWith { a, b -> compare(b.tagName, a.tagName) ?: 0 }

    /** The Windows zip and the checksum file of [release], by their exact names. */
    fun pickAssets(release: GitHubRelease): AssetPick {
        val zip = release.assets.firstOrNull { it.name == windowsAssetName(release.tagName) }
        val sums = release.assets.firstOrNull { it.name == CHECKSUM_ASSET_NAME }
        return AssetPick(
            zip,
            sums,
            when {
                zip == null -> AssetProblem.NO_WINDOWS_FILE
                sums == null -> AssetProblem.NO_CHECKSUM
                else -> null
            },
        )
    }

    private val SUM_LINE = Regex("""^([0-9a-fA-F]{64}) [ *](.+)$""")

    /** File name to lower-case SHA-256, from a sha256sum file. Lines in any other form are skipped. */
    fun parseSha256Sums(text: String): Map<String, String> =
        text
            .lineSequence()
            .mapNotNull { SUM_LINE.matchEntire(it.trim()) }
            .associate { it.groupValues[2].trim() to it.groupValues[1].lowercase() }

    /**
     * Whether a download address may be used. GitHub's are https (and redirect to its file host, also https). A plain
     * http address is only accepted when the owner of the computer pointed the app at another release server, like the
     * fake one of the tests.
     */
    fun isAllowedDownloadUrl(
        url: String,
        baseUrlIsDefault: Boolean,
    ): Boolean {
        val lower = url.lowercase()
        return lower.startsWith("https://") || (!baseUrlIsDefault && lower.startsWith("http://"))
    }

    /**
     * Whether [path] (a zip entry's name) stays inside the folder it is extracted to: no absolute paths, drive letters,
     * or ".." steps.
     */
    fun isSafeEntryName(path: String): Boolean {
        val name = path.replace('\\', '/')
        if (name.isEmpty() || name.startsWith("/") || name.contains(':') || name.contains('\u0000')) return false
        return name.split('/').none { it == ".." }
    }
}
