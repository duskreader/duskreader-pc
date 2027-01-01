/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.backup

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (eu.kanade.tachiyomi.data.backup.models: Backup, BackupManga, BackupSaved, BackupSeriesDetails).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import kotlinx.serialization.Serializable
import kotlinx.serialization.protobuf.ProtoNumber

/*
 * Only the parts of an Android Duskreader backup that Suwayomi's own restore doesn't read. The field numbers are the
 * Android app's; ProtoBuf skips every other field, so the same file can also be given to Suwayomi's restore.
 */

/** The whole backup. */
@Serializable
class DuskreaderBackup(
    @ProtoNumber(1) val backupManga: List<DuskreaderBackupManga> = emptyList(),
    @ProtoNumber(7100) val backupBookmarkTypes: List<DuskreaderBackupBookmarkType> = emptyList(),
    @ProtoNumber(7101) val backupCollections: List<DuskreaderBackupCollection> = emptyList(),
)

/** An entry, told apart by its source and url like in Suwayomi and the Android app. */
@Serializable
class DuskreaderBackupManga(
    @ProtoNumber(1) val source: Long = 0,
    @ProtoNumber(2) val url: String = "",
    @ProtoNumber(3) val title: String = "",
    @ProtoNumber(7100) val saved: DuskreaderBackupSaved? = null,
    @ProtoNumber(7101) val seriesDetails: DuskreaderBackupSeriesDetails? = null,
)

/** A bookmark type; id 1 with an empty name is the favourite. */
@Serializable
class DuskreaderBackupBookmarkType(
    @ProtoNumber(1) val id: Long = 0,
    @ProtoNumber(2) val name: String = "",
) {
    val isFavorite: Boolean
        get() = id == FAVORITE_ID || name.isEmpty()

    companion object {
        /** Android's BookmarkType.FAVORITE_ID. */
        const val FAVORITE_ID = 1L
    }
}

@Serializable
class DuskreaderBackupCollection(
    @ProtoNumber(1) val name: String = "",
    @ProtoNumber(2) val items: List<DuskreaderBackupCollectionItem> = emptyList(),
)

@Serializable
class DuskreaderBackupCollectionItem(
    @ProtoNumber(1) val source: Long = 0,
    @ProtoNumber(2) val url: String = "",
    @ProtoNumber(3) val chapterNumber: Double = 0.0,
    @ProtoNumber(4) val sceneId: Long = 0,
)

/** What the user saved for the chapters of an entry. */
@Serializable
class DuskreaderBackupSaved(
    @ProtoNumber(1) val bookmarks: List<DuskreaderBackupBookmark> = emptyList(),
    @ProtoNumber(2) val notes: List<DuskreaderBackupChapterNote> = emptyList(),
    @ProtoNumber(3) val images: List<DuskreaderBackupImage> = emptyList(),
)

/** [sceneId] 0 is the chapter itself; [typeIds] are the ids of the backup's own bookmark types. */
@Serializable
class DuskreaderBackupBookmark(
    @ProtoNumber(1) val chapterNumber: Double = 0.0,
    @ProtoNumber(2) val sceneId: Long = 0,
    @ProtoNumber(3) val typeIds: List<Long> = emptyList(),
)

@Serializable
class DuskreaderBackupChapterNote(
    @ProtoNumber(1) val chapterNumber: Double = 0.0,
    @ProtoNumber(2) val text: String = "",
)

/**
 * Where an image belongs. The file itself isn't in the backup: it is in the images folder of the Android app's storage
 * location, under [fileName]. [page] is null for an image the user added; the crop is relative to the image's size.
 */
@Serializable
class DuskreaderBackupImage(
    @ProtoNumber(1) val fileName: String = "",
    @ProtoNumber(2) val chapterNumber: Double = 0.0,
    @ProtoNumber(3) val page: Int? = null,
    @ProtoNumber(4) val pageOffset: Float = 0f,
    @ProtoNumber(5) val cropLeft: Float = 0f,
    @ProtoNumber(6) val cropTop: Float = 0f,
    @ProtoNumber(7) val cropRight: Float = 1f,
    @ProtoNumber(8) val cropBottom: Float = 1f,
    @ProtoNumber(9) val isFlipped: Boolean = false,
)

/** The PornhwaDB series the entry was matched with, and its details as the Android app stored them. */
@Serializable
class DuskreaderBackupSeriesDetails(
    @ProtoNumber(1) val seriesId: Long = 0,
    @ProtoNumber(2) val slug: String = "",
    @ProtoNumber(3) val title: String = "",
    // 4 is hasGallery, which Duskreader PC doesn't use yet
    @ProtoNumber(5) val characters: List<DuskreaderBackupSeriesCharacter> = emptyList(),
    @ProtoNumber(6) val scenes: List<DuskreaderBackupSeriesScene> = emptyList(),
    /** Milliseconds since the epoch. */
    @ProtoNumber(7) val fetchedAt: Long = 0,
)

@Serializable
class DuskreaderBackupSeriesCharacter(
    @ProtoNumber(1) val id: Long = 0,
    @ProtoNumber(2) val name: String = "",
    @ProtoNumber(3) val image: String? = null,
    @ProtoNumber(4) val role: String? = null,
    @ProtoNumber(5) val description: String? = null,
)

@Serializable
class DuskreaderBackupSeriesScene(
    @ProtoNumber(1) val id: Long = 0,
    @ProtoNumber(2) val chapterStart: Double = 0.0,
    @ProtoNumber(3) val chapterEnd: Double? = null,
    @ProtoNumber(4) val description: String? = null,
    @ProtoNumber(5) val tags: List<String> = emptyList(),
    @ProtoNumber(6) val characterIds: List<Long> = emptyList(),
)
