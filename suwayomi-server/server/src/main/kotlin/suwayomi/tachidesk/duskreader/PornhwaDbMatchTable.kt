/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

import org.jetbrains.exposed.v1.core.ReferenceOption
import org.jetbrains.exposed.v1.core.Table
import org.jetbrains.exposed.v1.jdbc.SchemaUtils
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import suwayomi.tachidesk.duskreader.saved.BookmarkRepository
import suwayomi.tachidesk.duskreader.saved.DuskreaderBookmarkTable
import suwayomi.tachidesk.duskreader.saved.DuskreaderBookmarkTypeTable
import suwayomi.tachidesk.duskreader.saved.DuskreaderChapterImageTable
import suwayomi.tachidesk.duskreader.saved.DuskreaderChapterNoteTable
import suwayomi.tachidesk.duskreader.saved.DuskreaderCollectionItemTable
import suwayomi.tachidesk.duskreader.saved.DuskreaderCollectionTable
import suwayomi.tachidesk.duskreader.saved.DuskreaderUserSettingTable
import suwayomi.tachidesk.duskreader.sync.DuskreaderSyncDeviceTable
import suwayomi.tachidesk.duskreader.sync.DuskreaderSyncImageTable
import suwayomi.tachidesk.duskreader.sync.DuskreaderSyncPairCodeTable
import suwayomi.tachidesk.duskreader.sync.DuskreaderSyncPendingTable
import suwayomi.tachidesk.duskreader.sync.DuskreaderSyncRecordTable
import suwayomi.tachidesk.duskreader.upload.DuskreaderPornhwaDbUploadRunTable
import suwayomi.tachidesk.duskreader.upload.PornhwaDbUploadRepository
import suwayomi.tachidesk.manga.model.table.MangaTable

/**
 * The PornhwaDB series each library entry is matched with, and its stored details.
 *
 * A row whose [seriesId] is null means the user removed the match, so the entry isn't matched by title again until
 * they pick a series themselves.
 */
object PornhwaDbMatchTable : Table("duskreader_pornhwadb_match") {
    val manga = reference("manga_id", MangaTable, onDelete = ReferenceOption.CASCADE)
    val seriesId = long("series_id").nullable()

    /** [PornhwaDbDetails] as JSON, or null when they haven't been fetched yet. */
    val details = text("details").nullable()

    /** When [details] were fetched, in milliseconds since the epoch, or 0. */
    val fetchedAt = long("fetched_at").default(0)

    override val primaryKey = PrimaryKey(manga)
}

object DuskreaderDatabase {
    /**
     * Creates our tables when they are missing. Runs at start-up after Suwayomi's own migrations, so a new migration
     * from Suwayomi never clashes with ours.
     */
    fun createTables() {
        transaction {
            SchemaUtils.create(
                PornhwaDbMatchTable,
                DuskreaderBookmarkTypeTable,
                DuskreaderBookmarkTable,
                DuskreaderUserSettingTable,
                DuskreaderChapterNoteTable,
                DuskreaderChapterImageTable,
                DuskreaderCollectionTable,
                DuskreaderCollectionItemTable,
                // Feature 12
                DuskreaderPornhwaDbUploadRunTable,
                // Feature 15
                DuskreaderSyncDeviceTable,
                DuskreaderSyncPairCodeTable,
                DuskreaderSyncRecordTable,
                DuskreaderSyncImageTable,
                DuskreaderSyncPendingTable,
            )
        }
        BookmarkRepository.ensureFavoriteType()
        // Feature 12: an upload that ran when the server stopped
        PornhwaDbUploadRepository.markInterrupted()
    }
}
