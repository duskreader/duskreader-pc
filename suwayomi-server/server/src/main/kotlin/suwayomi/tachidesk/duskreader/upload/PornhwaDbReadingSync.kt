/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.upload

// Feature 12. Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.domain.pornhwadb.interactor.SyncReadingProgress await, called by ReaderViewModel.updateTrackChapterRead and
// SetReadStatus.syncProgress).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import io.github.oshai.kotlinlogging.KotlinLogging
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import suwayomi.tachidesk.duskreader.PornhwaDbException
import suwayomi.tachidesk.duskreader.PornhwaDbLibraryException
import suwayomi.tachidesk.duskreader.PornhwaDbMatchRepository
import suwayomi.tachidesk.server.user.UserPermission
import suwayomi.tachidesk.server.user.hasPermission

/**
 * Sends the latest chapter read to the PornhwaDB library after the user marks chapters as read, in the reader or in the
 * chapter list, when they turned that on. Only a user who manages the settings can turn it on, because the changes go
 * to the account of the server's API key.
 */
object PornhwaDbReadingSync {
    private val logger = KotlinLogging.logger {}

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    /**
     * Called by Suwayomi's chapter mutation after [chapterIds] were marked as read. Returns at once; the request runs in
     * the background and a failure is only logged, like the Android app, so reading is never held up.
     */
    fun chaptersRead(
        userId: Int,
        chapterIds: List<Int>,
    ) {
        if (chapterIds.isEmpty()) return
        scope.launch {
            try {
                sync(userId, chapterIds)
            } catch (e: CancellationException) {
                throw e
            } catch (e: PornhwaDbException) {
                logger.info { "PornhwaDB: the chapter read could not be sent: ${e.message}" }
            } catch (e: PornhwaDbLibraryException) {
                logger.info { "PornhwaDB: the chapter read could not be sent: ${e.message}" }
            } catch (e: Exception) {
                logger.warn(e) { "PornhwaDB: the chapter read could not be sent" }
            }
        }
    }

    /** Sends, for each entry of [chapterIds] that is matched, the highest chapter read among them. */
    internal suspend fun sync(
        userId: Int,
        chapterIds: List<Int>,
    ) {
        val settings = PornhwaDbUploadRepository.settings(userId)
        if (!settings.sendReadChapters) return
        val deps = PornhwaDbUploads.dependencies
        val apiKey = deps.keyStore.get() ?: return
        // The setting could have been turned on before the user lost the permission
        if (!hasPermission(userId, UserPermission.MANAGE_SETTINGS)) return

        PornhwaDbUploadRepository.latestReadNumbers(userId, chapterIds).forEach { (mangaId, chapterNumber) ->
            val seriesId = PornhwaDbMatchRepository.get(mangaId)?.seriesId ?: return@forEach
            val remote = deps.api.getProgress(apiKey, seriesId)
            val update = PornhwaDbUploadLogic.readSoFar(remote, chapterNumber, settings.keepNewEntriesPrivate) ?: return@forEach
            deps.api.setProgress(apiKey, seriesId, update)
        }
    }
}
