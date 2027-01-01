/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.graphql

// Feature 12, uploading the library and reading progress to PornhwaDB.

import com.expediagroup.graphql.generator.annotations.GraphQLDescription
import suwayomi.tachidesk.duskreader.PornhwaDbLibraryStatus
import suwayomi.tachidesk.duskreader.PornhwaDbRequestStatus
import suwayomi.tachidesk.duskreader.upload.PornhwaDbReadingProgress
import suwayomi.tachidesk.duskreader.upload.PornhwaDbUploadCategory
import suwayomi.tachidesk.duskreader.upload.PornhwaDbUploadChoice
import suwayomi.tachidesk.duskreader.upload.PornhwaDbUploadEntry
import suwayomi.tachidesk.duskreader.upload.PornhwaDbUploadLibraryEntry
import suwayomi.tachidesk.duskreader.upload.PornhwaDbUploadLogic
import suwayomi.tachidesk.duskreader.upload.PornhwaDbUploadPhase
import suwayomi.tachidesk.duskreader.upload.PornhwaDbUploadSettings
import suwayomi.tachidesk.duskreader.upload.PornhwaDbUploadState
import suwayomi.tachidesk.duskreader.upload.PornhwaDbUploadTitle

data class PornhwaDbUploadSettingsPayload(
    @GraphQLDescription(
        "Whether the user may upload and change these settings: the changes go to the account of the server's API " +
            "key, so it takes the permission to manage the settings",
    )
    val canUpload: Boolean,
    val hasApiKey: Boolean,
    @GraphQLDescription("Whether the latest chapter read is sent to PornhwaDB after reading. Off by default.")
    val sendReadChapters: Boolean,
    @GraphQLDescription("Whether series added to the PornhwaDB library from here are hidden from the public profile")
    val keepNewEntriesPrivate: Boolean,
    @GraphQLDescription("The user's categories with entries that have read chapters")
    val categories: List<PornhwaDbUploadCategoryNode>,
    @GraphQLDescription("Entries in the library with read chapters")
    val totalCount: Int,
    @GraphQLDescription("Of those, the entries in at least one category that isn't left out")
    val includedCount: Int,
) {
    companion object {
        fun of(
            canUpload: Boolean,
            hasApiKey: Boolean,
            settings: PornhwaDbUploadSettings,
            entries: List<PornhwaDbUploadLibraryEntry>,
            categories: List<PornhwaDbUploadCategory>,
        ) = PornhwaDbUploadSettingsPayload(
            canUpload = canUpload,
            hasApiKey = hasApiKey,
            sendReadChapters = settings.sendReadChapters,
            keepNewEntriesPrivate = settings.keepNewEntriesPrivate,
            categories = categories.map { PornhwaDbUploadCategoryNode(it.id, it.name, it.isDefault, it.count, it.isIncluded) },
            totalCount = entries.size,
            includedCount = entries.count { PornhwaDbUploadLogic.isIncluded(it.categoryIds, settings.excludedCategoryIds) },
        )
    }
}

data class PornhwaDbUploadCategoryNode(
    val id: Int,
    val name: String,
    @GraphQLDescription("The default category, which holds the entries in no other category")
    val isDefault: Boolean,
    val count: Int,
    val isIncluded: Boolean,
)

data class PornhwaDbUploadEntryNode(
    val mangaId: Int,
    val title: String,
    val thumbnailUrl: String?,
) {
    companion object {
        fun of(entry: PornhwaDbUploadEntry) = PornhwaDbUploadEntryNode(entry.mangaId, entry.title, entry.thumbnailUrl)
    }
}

data class PornhwaDbUploadProgressNode(
    @GraphQLDescription("Null when PornhwaDB gave a status this version doesn't know; it is sent back unchanged")
    val status: PornhwaDbLibraryStatus?,
    val currentChapter: Int?,
    val isPrivate: Boolean,
) {
    companion object {
        fun of(progress: PornhwaDbReadingProgress?) =
            progress?.let { PornhwaDbUploadProgressNode(PornhwaDbLibraryStatus.fromApi(it.status), it.currentChapter, it.isPrivate) }
    }
}

data class PornhwaDbUploadSeriesNode(
    val seriesId: Long,
    @GraphQLDescription("The title on PornhwaDB, so the user can tell a wrong match")
    val seriesTitle: String,
    @GraphQLDescription("The library entries matched with the series")
    val entries: List<PornhwaDbUploadEntryNode>,
    @GraphQLDescription("The latest chapter read according to PornhwaDB")
    val remoteChapter: Int?,
    @GraphQLDescription("The latest chapter read here")
    val readChapter: Int,
    @GraphQLDescription("The last chapter here")
    val lastChapter: Int,
    @GraphQLDescription("What \"Read so far\" sends, or null when PornhwaDB is already there")
    val readSoFar: PornhwaDbUploadProgressNode?,
    @GraphQLDescription("What \"Completed\" sends, or null when it is completed there already")
    val completed: PornhwaDbUploadProgressNode?,
    val choices: List<PornhwaDbUploadChoice>,
    val choice: PornhwaDbUploadChoice,
) {
    companion object {
        fun of(title: PornhwaDbUploadTitle) =
            PornhwaDbUploadSeriesNode(
                seriesId = title.seriesId,
                seriesTitle = title.seriesTitle,
                entries = title.entries.map(PornhwaDbUploadEntryNode::of),
                remoteChapter = title.remoteChapter,
                readChapter = title.readChapter,
                lastChapter = title.lastChapter,
                readSoFar = PornhwaDbUploadProgressNode.of(title.readSoFar),
                completed = PornhwaDbUploadProgressNode.of(title.completed),
                choices = title.choices,
                choice = title.choice,
            )
    }
}

data class PornhwaDbUploadStatePayload(
    val phase: PornhwaDbUploadPhase,
    @GraphQLDescription("Entries matched so far while finding, changes sent so far while uploading")
    val current: Int,
    val total: Int,
    val uploadedCount: Int,
    val failedCount: Int,
    @GraphQLDescription(
        "While uploading, when PornhwaDB takes changes again after asking to wait more than a minute, in " +
            "milliseconds since the epoch",
    )
    val pausedUntil: Long?,
    @GraphQLDescription("Why it failed. Null with phase FAILED means an unexpected error, which the server log describes.")
    val status: PornhwaDbRequestStatus?,
    val missingPermission: String?,
    @GraphQLDescription("Whether a match picked by the user is being stored, during which nothing can be uploaded")
    val isMatching: Boolean,
    @GraphQLDescription("While reviewing: the series to upload, those with something read since first")
    val titles: List<PornhwaDbUploadSeriesNode>,
    @GraphQLDescription("While reviewing: the entries without a match, which are left out until the user finds their series")
    val unmatched: List<PornhwaDbUploadEntryNode>,
    @GraphQLDescription("How many changes an upload would send now, or sends")
    val uploadCount: Int,
) {
    companion object {
        fun of(state: PornhwaDbUploadState) =
            PornhwaDbUploadStatePayload(
                phase = state.phase,
                current = state.current,
                total = state.total,
                uploadedCount = state.uploadedCount,
                failedCount = state.failedCount,
                pausedUntil = state.pausedUntil,
                status = state.problem?.status,
                missingPermission = state.problem?.missingPermission,
                isMatching = state.isMatching,
                titles = state.titles.map(PornhwaDbUploadSeriesNode::of),
                unmatched = state.unmatched.map(PornhwaDbUploadEntryNode::of),
                uploadCount = state.pendingUploads.size,
            )
    }
}
