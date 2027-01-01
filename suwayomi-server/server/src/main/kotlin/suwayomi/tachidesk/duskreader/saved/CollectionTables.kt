/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.saved

// The tables follow Duskreader for Android, https://github.com/duskreader/duskreader
// (data/src/main/sqldelight/tachiyomi/data/collection.sq).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import org.jetbrains.exposed.v1.core.ReferenceOption
import org.jetbrains.exposed.v1.core.Table
import org.jetbrains.exposed.v1.core.dao.id.IntIdTable
import suwayomi.tachidesk.global.model.table.UserAccountTable
import suwayomi.tachidesk.manga.model.table.MangaTable

/**
 * A user's list of bookmarked chapters and scenes from any series. Names are unique for each user, ignoring case; the
 * repository checks that, and the index only catches the exact same name.
 */
object DuskreaderCollectionTable : IntIdTable("duskreader_collection") {
    val user = reference("user_id", UserAccountTable, onDelete = ReferenceOption.CASCADE)
    val name = varchar("name", MAX_NAME_LENGTH)

    /** The user's order, from 0. */
    val sort = integer("sort")

    init {
        uniqueIndex("duskreader_collection_name", user, name)
    }

    const val MAX_NAME_LENGTH = 100
}

/**
 * What is in a collection, told apart like a bookmark: by series, chapter number and scene (0 for the chapter itself).
 * [user] is the collection's user, so a bookmark's items in all of the user's collections are found at once.
 */
object DuskreaderCollectionItemTable : Table("duskreader_collection_item") {
    val collection = reference("collection_id", DuskreaderCollectionTable, onDelete = ReferenceOption.CASCADE)
    val user = reference("user_id", UserAccountTable, onDelete = ReferenceOption.CASCADE)
    val manga = reference("manga_id", MangaTable, onDelete = ReferenceOption.CASCADE)
    val chapterNumber = double("chapter_number")
    val sceneId = long("scene_id")

    /** The user's order within the collection, from 0. */
    val sort = integer("sort")

    init {
        uniqueIndex("duskreader_collection_item_unique", collection, manga, chapterNumber, sceneId)
        index("duskreader_collection_item_manga", false, manga)
        index("duskreader_collection_item_user", false, user)
    }
}
