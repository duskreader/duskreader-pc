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

/**
 * Keeps the PornhwaDB API key in the server's own preference store in its data folder, not in server.conf and not in
 * backups. The key never leaves the server except in requests to PornhwaDB.
 */
interface PornhwaDbKeyStore {
    fun get(): String?

    fun set(apiKey: String)

    fun remove()

    fun hasKey(): Boolean = get() != null
}

object PornhwaDbApiKeyStore : PornhwaDbKeyStore {
    private const val PREFERENCES_NAME = "duskreader_pornhwadb"
    private const val API_KEY = "apiKey"

    private val preferences: SharedPreferences by lazy {
        Injekt.get<Application>().getSharedPreferences(PREFERENCES_NAME, Context.MODE_PRIVATE)
    }

    override fun get(): String? = preferences.getString(API_KEY, null)?.takeIf { it.isNotBlank() }

    override fun set(apiKey: String) {
        preferences.edit().putString(API_KEY, apiKey).apply()
    }

    override fun remove() {
        preferences.edit().remove(API_KEY).apply()
    }
}
