/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

import io.github.oshai.kotlinlogging.KotlinLogging
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import org.jetbrains.exposed.v1.jdbc.update
import suwayomi.tachidesk.duskreader.sync.SyncKind
import suwayomi.tachidesk.duskreader.sync.SyncTouches
import suwayomi.tachidesk.manga.model.table.MangaTable

data class PornhwaDbMatch(
    val mangaId: Int,
    /** Null when the user removed the match. */
    val seriesId: Long?,
    val details: PornhwaDbDetails?,
    val fetchedAt: Long,
)

object PornhwaDbMatchRepository {
    private val logger = KotlinLogging.logger {}

    private val json = Json { ignoreUnknownKeys = true }

    fun mangaTitle(mangaId: Int): String? =
        transaction {
            MangaTable
                .select(MangaTable.title)
                .where { MangaTable.id eq mangaId }
                .firstOrNull()
                ?.get(MangaTable.title)
        }

    fun get(mangaId: Int): PornhwaDbMatch? =
        transaction {
            PornhwaDbMatchTable
                .selectAll()
                .where { PornhwaDbMatchTable.manga eq mangaId }
                .firstOrNull()
                ?.let {
                    PornhwaDbMatch(
                        mangaId = mangaId,
                        seriesId = it[PornhwaDbMatchTable.seriesId],
                        details = it[PornhwaDbMatchTable.details]?.let(::decode),
                        fetchedAt = it[PornhwaDbMatchTable.fetchedAt],
                    )
                }
        }

    /** Stores the details of the series the entry is matched with. */
    fun saveDetails(
        mangaId: Int,
        details: PornhwaDbDetails,
        fetchedAt: Long,
    ) {
        write(mangaId, details.seriesId, json.encodeToString(PornhwaDbDetails.serializer(), details), fetchedAt)
    }

    /** Matches the entry with [seriesId], keeping the stored details only if they are of that series. */
    fun link(
        mangaId: Int,
        seriesId: Long,
    ) {
        transaction {
            val stored = get(mangaId)
            if (stored?.seriesId != seriesId) write(mangaId, seriesId, null, 0)
        }
    }

    /** Remembers that the user removed the match. */
    fun removeMatch(mangaId: Int) {
        write(mangaId, null, null, 0)
    }

    private fun write(
        mangaId: Int,
        seriesId: Long?,
        details: String?,
        fetchedAt: Long,
    ) {
        SyncTouches.touch(null, SyncKind.MATCH, mangaId)
        transaction {
            val updated =
                PornhwaDbMatchTable.update({ PornhwaDbMatchTable.manga eq mangaId }) {
                    it[PornhwaDbMatchTable.seriesId] = seriesId
                    it[PornhwaDbMatchTable.details] = details
                    it[PornhwaDbMatchTable.fetchedAt] = fetchedAt
                }
            if (updated == 0) {
                PornhwaDbMatchTable.insert {
                    it[PornhwaDbMatchTable.manga] = mangaId
                    it[PornhwaDbMatchTable.seriesId] = seriesId
                    it[PornhwaDbMatchTable.details] = details
                    it[PornhwaDbMatchTable.fetchedAt] = fetchedAt
                }
            }
        }
    }

    private fun decode(value: String): PornhwaDbDetails? =
        try {
            json.decodeFromString(PornhwaDbDetails.serializer(), value)
        } catch (e: SerializationException) {
            logger.warn(e) { "Stored PornhwaDB details could not be read, they will be fetched again" }
            null
        } catch (e: IllegalArgumentException) {
            logger.warn(e) { "Stored PornhwaDB details could not be read, they will be fetched again" }
            null
        }
}
