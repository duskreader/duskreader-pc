/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

import android.app.Application
import android.content.Context
import android.content.SharedPreferences
import uy.kohesive.injekt.Injekt
import uy.kohesive.injekt.api.get
import java.io.File

/** Where the server settings of our features are kept. Tests replace it with [InMemoryDuskreaderSettingsStore]. */
interface DuskreaderSettingsStore {
    fun get(key: String): String?

    /** Null removes the setting. */
    fun set(
        key: String,
        value: String?,
    )
}

/** The server's own preference store in its data folder, like the API key's; not in server.conf. */
object PreferencesDuskreaderSettingsStore : DuskreaderSettingsStore {
    private const val PREFERENCES_NAME = "duskreader_server"

    private val preferences: SharedPreferences by lazy {
        Injekt.get<Application>().getSharedPreferences(PREFERENCES_NAME, Context.MODE_PRIVATE)
    }

    override fun get(key: String): String? = preferences.getString(key, null)

    override fun set(
        key: String,
        value: String?,
    ) {
        preferences.edit().apply { if (value == null) remove(key) else putString(key, value) }.apply()
    }
}

class InMemoryDuskreaderSettingsStore : DuskreaderSettingsStore {
    private val values = mutableMapOf<String, String>()

    override fun get(key: String): String? = values[key]

    override fun set(
        key: String,
        value: String?,
    ) {
        if (value == null) values.remove(key) else values[key] = value
    }
}

enum class SetImagesFolderResult {
    /** The folder is used from now on. */
    DONE,

    /** The default folder in the server's data folder is used again. */
    RESET,
    NOT_ABSOLUTE,
    NOT_FOUND,
    NOT_A_FOLDER,
    NOT_READABLE,
}

/** Settings of our features that belong to the server, not to one user. */
object DuskreaderServerSettings {
    private const val IMAGES_FOLDER_KEY = "imagesFolder"
    private const val EARLIER_IMAGES_FOLDERS_KEY = "earlierImagesFolders"
    private const val MAX_EARLIER_FOLDERS = 10

    /** Set by tests. */
    var store: DuskreaderSettingsStore = PreferencesDuskreaderSettingsStore

    /**
     * The folder on the server's computer chosen for the images users keep for chapters, such as a copy of the Android
     * app's images folder, or null for the default one in the server's data folder.
     */
    fun imagesFolder(): File? = store.get(IMAGES_FOLDER_KEY)?.takeIf { it.isNotBlank() }?.let(::File)

    /**
     * The folders chosen before, the last one first. Images are still looked for there, so an image added while another
     * folder was chosen keeps showing; its file is never moved.
     */
    fun earlierImagesFolders(): List<File> =
        store
            .get(EARLIER_IMAGES_FOLDERS_KEY)
            .orEmpty()
            .lines()
            .filter { it.isNotBlank() }
            .map(::File)

    /**
     * Uses [path] as the images folder, or the default one when it is empty. The folder has to exist already, so a
     * mistyped path doesn't create folders on the server's computer; it is kept as its canonical path.
     */
    fun setImagesFolder(path: String): SetImagesFolderResult {
        val trimmed = path.trim()
        if (trimmed.isEmpty()) {
            rememberCurrentFolder()
            store.set(IMAGES_FOLDER_KEY, null)
            return SetImagesFolderResult.RESET
        }
        val folder = File(trimmed)
        return when {
            !folder.isAbsolute -> {
                SetImagesFolderResult.NOT_ABSOLUTE
            }

            !folder.exists() -> {
                SetImagesFolderResult.NOT_FOUND
            }

            !folder.isDirectory -> {
                SetImagesFolderResult.NOT_A_FOLDER
            }

            !folder.canRead() -> {
                SetImagesFolderResult.NOT_READABLE
            }

            else -> {
                rememberCurrentFolder()
                store.set(IMAGES_FOLDER_KEY, folder.canonicalPath)
                SetImagesFolderResult.DONE
            }
        }
    }

    private fun rememberCurrentFolder() {
        val current = imagesFolder() ?: return
        val earlier = (listOf(current) + earlierImagesFolders()).distinctBy { it.path }.take(MAX_EARLIER_FOLDERS)
        store.set(EARLIER_IMAGES_FOLDERS_KEY, earlier.joinToString("\n") { it.path })
    }
}
