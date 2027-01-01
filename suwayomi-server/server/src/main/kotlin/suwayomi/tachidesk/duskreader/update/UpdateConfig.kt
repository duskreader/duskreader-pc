/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.update

import android.app.Application
import android.content.Context
import android.content.SharedPreferences
import uy.kohesive.injekt.Injekt
import uy.kohesive.injekt.api.get
import java.io.File

object UpdateConfig {
    const val BASE_URL_PROPERTY = "duskreader.update.baseUrl"
    const val BASE_URL_ENV = "DUSKREADER_UPDATE_BASE_URL"
    const val DEFAULT_BASE_URL = "https://api.github.com"
    const val REPOSITORY = "duskreader/duskreader-pc"

    /** Set by Start-DuskreaderPC.ps1 to the folder it runs from, the one an update replaces. */
    const val APP_DIR_PROPERTY = "duskreader.appDir"

    const val SERVER_JAR_NAME = "Duskreader-PC-Server.jar"
    const val START_SCRIPT_NAME = "Start-DuskreaderPC.ps1"
    const val UPDATER_SCRIPT_NAME = "Update-DuskreaderPC.ps1"
    const val VERSION_FILE_NAME = "version.txt"

    /** Read on every call, so tests and the fake release server can change it. Never GitHub in tests. */
    fun baseUrl(): String =
        (
            System.getProperty(BASE_URL_PROPERTY)?.takeIf { it.isNotBlank() }
                ?: System.getenv(BASE_URL_ENV)?.takeIf { it.isNotBlank() }
                ?: DEFAULT_BASE_URL
        ).trim().trimEnd('/')

    fun isDefaultBaseUrl(): Boolean = baseUrl() == DEFAULT_BASE_URL

    fun releasesUrl(): String = "${baseUrl()}/repos/$REPOSITORY/releases"

    /** The page people can open in a browser when the app can't update itself. */
    const val RELEASES_PAGE = "https://github.com/$REPOSITORY/releases"

    /**
     * This build's version, from `duskreader/version.txt` in the jar. The release workflow refuses a tag that doesn't
     * match it, so the version a release says is the version its jar says.
     */
    val currentVersion: String by lazy {
        UpdateConfig::class.java
            .getResource("/duskreader/$VERSION_FILE_NAME")
            ?.readText()
            ?.trim()
            ?.takeIf { UpdateLogic.isVersion(it) }
            ?: "0.0.0"
    }

    fun appDir(): File? = System.getProperty(APP_DIR_PROPERTY)?.takeIf { it.isNotBlank() }?.let { File(it) }

    /** The jar this server runs from, or null when it doesn't run from a jar (as in the tests). */
    fun runningJar(): File? =
        try {
            UpdateConfig::class.java.protectionDomain
                ?.codeSource
                ?.location
                ?.toURI()
                ?.let { File(it) }
                ?.takeIf { it.isFile && it.name.endsWith(".jar") }
        } catch (e: Exception) {
            null
        }

    fun isWindows(): Boolean = System.getProperty("os.name").orEmpty().startsWith("Windows", ignoreCase = true)
}

/** The update settings and what the last check found, for the whole server (only admins update). */
interface UpdateSettingsStore {
    /** On by default: check once a day and tell admins. It never downloads or installs by itself. */
    var autoCheck: Boolean

    /** A version the admin chose not to be told about again ("Skip this version"). */
    var skippedVersion: String?

    /** When GitHub was last asked (ms), so a restart doesn't ask again before a day has passed. */
    var lastCheckAt: Long

    /** The releases the last check found, as GitHub sent them (JSON), so the notice survives a restart. */
    var lastReleasesJson: String?
}

object UpdatePreferences : UpdateSettingsStore {
    private const val PREFERENCES_NAME = "duskreader_update"
    private const val AUTO_CHECK = "autoCheck"
    private const val SKIPPED_VERSION = "skippedVersion"
    private const val LAST_CHECK_AT = "lastCheckAt"
    private const val LAST_RELEASES = "lastReleases"

    private val preferences: SharedPreferences by lazy {
        Injekt.get<Application>().getSharedPreferences(PREFERENCES_NAME, Context.MODE_PRIVATE)
    }

    override var autoCheck: Boolean
        get() = preferences.getBoolean(AUTO_CHECK, true)
        set(value) = preferences.edit().putBoolean(AUTO_CHECK, value).apply()

    override var skippedVersion: String?
        get() = preferences.getString(SKIPPED_VERSION, null)?.takeIf { it.isNotBlank() }
        set(value) = preferences.edit().putString(SKIPPED_VERSION, value).apply()

    override var lastCheckAt: Long
        get() = preferences.getLong(LAST_CHECK_AT, 0)
        set(value) = preferences.edit().putLong(LAST_CHECK_AT, value).apply()

    override var lastReleasesJson: String?
        get() = preferences.getString(LAST_RELEASES, null)
        set(value) = preferences.edit().putString(LAST_RELEASES, value).apply()
}
