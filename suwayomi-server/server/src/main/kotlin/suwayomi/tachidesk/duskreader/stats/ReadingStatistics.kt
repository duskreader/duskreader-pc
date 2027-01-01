/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.domain.stats.interactor.GetReadingHighlights, mihon.domain.stats.model.ReadingHighlights).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

package suwayomi.tachidesk.duskreader.stats

import suwayomi.tachidesk.duskreader.PornhwaDbCharacterData
import suwayomi.tachidesk.duskreader.PornhwaDbDetails
import suwayomi.tachidesk.duskreader.saved.normalizeChapterNumber

enum class ReadingPeriod {
    MONTH,
    YEAR,
    ALL_TIME,
}

/**
 * A chapter the user marked as read.
 *
 * @param readAt When the chapter was last open, in seconds since the epoch, or 0 when it was only marked as read.
 * Suwayomi keeps only this last time, not a history, so a chapter counts in the period it was last opened in.
 */
data class ReadChapterData(
    val mangaId: Int,
    val chapterId: Int,
    val chapterNumber: Double,
    val readAt: Long,
)

/** An entry with read chapters, with what its source says about it. */
data class ReadMangaData(
    val id: Int,
    val title: String,
    val genre: List<String>,
    val author: String?,
    val artist: String?,
)

data class NamedCountData(
    val name: String,
    val chapterCount: Int,
)

/** @param chapterCount The read chapters with a scene of the [character]. */
data class CharacterCountData(
    val mangaId: Int,
    val mangaTitle: String,
    val character: PornhwaDbCharacterData,
    val chapterCount: Int,
)

/** What was read the most in a period, by chapters. */
data class ReadingHighlightsData(
    val chapterCount: Int,
    val tags: List<NamedCountData>,
    val artists: List<NamedCountData>,
    val characters: List<CharacterCountData>,
)

/** Works out the reading statistics from the read chapters, like the Android app's GetReadingHighlights. */
object ReadingStatistics {
    /** How many tags, characters and artists each list keeps, as on Android. */
    const val LIMIT = 10

    /**
     * @param monthStart The start of the current month in the user's time zone, in seconds since the epoch.
     * @param yearStart The start of the current year in the user's time zone, in seconds since the epoch.
     * @param hiddenMangaIds Entries to leave out, for private categories later (the Android app leaves out its hidden
     * entries).
     */
    fun compute(
        chapters: List<ReadChapterData>,
        manga: List<ReadMangaData>,
        details: Map<Int, PornhwaDbDetails>,
        monthStart: Long,
        yearStart: Long,
        hiddenMangaIds: Set<Int> = emptySet(),
    ): Map<ReadingPeriod, ReadingHighlightsData> {
        // The same chapter of several scanlators is read once; the latest reading of it counts
        val read =
            chapters
                .filterNot { it.mangaId in hiddenMangaIds }
                .sortedByDescending { it.readAt }
                .distinctBy { it.mangaId to if (it.chapterNumber < 0) it.chapterId else normalizeChapterNumber(it.chapterNumber) }
        val sortedManga = manga.filterNot { it.id in hiddenMangaIds }.sortedBy { it.id }

        return ReadingPeriod.entries.associateWith { period ->
            val start =
                when (period) {
                    ReadingPeriod.MONTH -> monthStart
                    ReadingPeriod.YEAR -> yearStart
                    ReadingPeriod.ALL_TIME -> null
                }
            // A chapter that was only marked as read has no time, so it counts for all time only
            val inPeriod = read.filter { start == null || (it.readAt > 0 && it.readAt >= start) }
            highlights(inPeriod, sortedManga, details)
        }
    }

    private fun highlights(
        chapters: List<ReadChapterData>,
        manga: List<ReadMangaData>,
        details: Map<Int, PornhwaDbDetails>,
    ): ReadingHighlightsData {
        val chaptersByManga = chapters.groupBy { it.mangaId }
        val titles = manga.associate { it.id to it.title }
        return ReadingHighlightsData(
            chapterCount = chapters.size,
            tags = top(manga, chaptersByManga) { it.genre },
            artists =
                top(manga, chaptersByManga) { entry ->
                    // Many sources only fill in one of the two
                    entry.artist.splitNames().ifEmpty { entry.author.splitNames() }
                },
            characters =
                chaptersByManga
                    .flatMap { (mangaId, read) -> characters(mangaId, titles[mangaId].orEmpty(), read, details[mangaId]) }
                    .sortedWith(
                        compareByDescending<CharacterCountData> { it.chapterCount }
                            .thenBy { it.character.name.lowercase() }
                            .thenBy { it.mangaTitle.lowercase() },
                    ).take(LIMIT),
        )
    }

    private fun top(
        manga: List<ReadMangaData>,
        chapters: Map<Int, List<ReadChapterData>>,
        getNames: (ReadMangaData) -> List<String>,
    ): List<NamedCountData> =
        manga
            .flatMap { entry ->
                val count = chapters[entry.id]?.size ?: return@flatMap emptyList()
                getNames(entry)
                    .filter { it.isNotBlank() }
                    .distinctBy(::normalize)
                    .map { NamedCountData(it.trim(), count) }
            }.groupBy { normalize(it.name) }
            .map { (_, sameNames) ->
                NamedCountData(
                    // The spelling most entries use; on a tie the one with the most chapters, then the first in
                    // code point order ("Drama" before "drama"), so the result doesn't depend on the entries' order
                    name =
                        sameNames
                            .groupBy { it.name }
                            .entries
                            .sortedWith(
                                compareByDescending<Map.Entry<String, List<NamedCountData>>> { it.value.size }
                                    .thenByDescending { entry -> entry.value.sumOf { it.chapterCount } }
                                    .thenBy { it.key },
                            ).first()
                            .key,
                    chapterCount = sameNames.sumOf { it.chapterCount },
                )
            }.sortedWith(compareByDescending<NamedCountData> { it.chapterCount }.thenBy { it.name.lowercase() })
            .take(LIMIT)

    private fun characters(
        mangaId: Int,
        mangaTitle: String,
        chapters: List<ReadChapterData>,
        details: PornhwaDbDetails?,
    ): List<CharacterCountData> {
        if (details == null) return emptyList()
        val counts =
            chapters
                .flatMap { chapter ->
                    val number = normalizeChapterNumber(chapter.chapterNumber)
                    details.scenes
                        .filter { scene ->
                            val start = normalizeChapterNumber(scene.chapterStart)
                            val end = normalizeChapterNumber(scene.chapterEnd ?: scene.chapterStart)
                            number in start..end
                        }.flatMap { it.characterIds }
                        .distinct()
                }.groupingBy { it }
                .eachCount()
        return details.characters.mapNotNull { character ->
            counts[character.id]?.let { CharacterCountData(mangaId, mangaTitle, character, it) }
        }
    }

    private fun String?.splitNames(): List<String> = orEmpty().split(',').map { it.trim() }.filter { it.isNotEmpty() }

    /** Sources write the same name with other capitals, spaces and hyphens. */
    internal fun normalize(name: String): String = name.lowercase().filter { !it.isWhitespace() && it != '-' && it != '_' }
}
