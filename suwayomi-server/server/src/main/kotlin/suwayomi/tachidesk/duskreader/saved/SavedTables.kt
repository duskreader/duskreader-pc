/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.saved

// The tables follow Duskreader for Android, https://github.com/duskreader/duskreader
// (data/src/main/sqldelight/tachiyomi/data/saved.sq).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import org.jetbrains.exposed.v1.core.ReferenceOption
import org.jetbrains.exposed.v1.core.Table
import org.jetbrains.exposed.v1.core.dao.id.IntIdTable
import suwayomi.tachidesk.global.model.table.UserAccountTable
import suwayomi.tachidesk.manga.model.table.MangaTable

/**
 * A kind of bookmark. The one with an empty name is the favourite, which the app names and which can't be deleted.
 * The types are shared by all users of the server, like the Android app's on one phone.
 */
object DuskreaderBookmarkTypeTable : IntIdTable("duskreader_bookmark_type") {
    val name = varchar("name", MAX_TYPE_NAME_LENGTH).uniqueIndex("duskreader_bookmark_type_name")

    const val MAX_TYPE_NAME_LENGTH = 100
    const val FAVORITE_NAME = ""
}

/**
 * The user's bookmarks. Chapters are told apart by number, so a bookmark stays when a source replaces a chapter.
 * [sceneId] is 0 when the chapter itself is bookmarked, otherwise the PornhwaDB scene that starts in it.
 */
object DuskreaderBookmarkTable : Table("duskreader_bookmark") {
    val user = reference("user_id", UserAccountTable, onDelete = ReferenceOption.CASCADE)
    val manga = reference("manga_id", MangaTable, onDelete = ReferenceOption.CASCADE)
    val chapterNumber = double("chapter_number")
    val sceneId = long("scene_id")
    val type = reference("type_id", DuskreaderBookmarkTypeTable, onDelete = ReferenceOption.CASCADE)

    init {
        uniqueIndex("duskreader_bookmark_unique", user, manga, chapterNumber, sceneId, type)
        index("duskreader_bookmark_manga", false, manga)
    }
}

/** Small per-user settings of our features, such as the bookmark type used last. */
object DuskreaderUserSettingTable : Table("duskreader_user_setting") {
    val user = reference("user_id", UserAccountTable, onDelete = ReferenceOption.CASCADE)
    val key = varchar("key", 64)
    val value = text("value")

    override val primaryKey = PrimaryKey(user, key)
}

/** The user's note on a chapter, like the Android app's chapter_note. */
object DuskreaderChapterNoteTable : Table("duskreader_chapter_note") {
    val user = reference("user_id", UserAccountTable, onDelete = ReferenceOption.CASCADE)
    val manga = reference("manga_id", MangaTable, onDelete = ReferenceOption.CASCADE)
    val chapterNumber = double("chapter_number")
    val text = text("text")

    init {
        uniqueIndex("duskreader_chapter_note_unique", user, manga, chapterNumber)
    }
}

/**
 * An image the user keeps for a chapter, like the Android app's chapter_screenshot. The file is in the images folder;
 * [page] and [pageOffset] say where in the chapter it was taken, and are null for an image the user added. The crop is
 * relative to the size of the image, so the file itself never changes.
 */
object DuskreaderChapterImageTable : IntIdTable("duskreader_chapter_image") {
    val user = reference("user_id", UserAccountTable, onDelete = ReferenceOption.CASCADE)
    val manga = reference("manga_id", MangaTable, onDelete = ReferenceOption.CASCADE)
    val chapterNumber = double("chapter_number")
    val fileName = varchar("file_name", 200)
    val page = integer("page").nullable()
    val pageOffset = double("page_offset").nullable()
    val cropLeft = double("crop_left").default(0.0)
    val cropTop = double("crop_top").default(0.0)
    val cropRight = double("crop_right").default(1.0)
    val cropBottom = double("crop_bottom").default(1.0)
    val isFlipped = bool("is_flipped").default(false)

    /** Milliseconds since the epoch. */
    val createdAt = long("created_at")

    init {
        index("duskreader_chapter_image_manga", false, manga)
    }
}
