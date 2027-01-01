/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.domain.stats.interactor.GetReadingHighlightsTest).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

package suwayomi.tachidesk.duskreader

import suwayomi.tachidesk.duskreader.stats.NamedCountData
import suwayomi.tachidesk.duskreader.stats.ReadChapterData
import suwayomi.tachidesk.duskreader.stats.ReadMangaData
import suwayomi.tachidesk.duskreader.stats.ReadingHighlightsData
import suwayomi.tachidesk.duskreader.stats.ReadingPeriod
import suwayomi.tachidesk.duskreader.stats.ReadingStatistics
import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals

/** The statistics themselves, with made-up entries and no database. */
class ReadingStatisticsTest {
    private val monthStart = Instant.parse("2026-05-01T00:00:00Z").epochSecond
    private val yearStart = Instant.parse("2026-01-01T00:00:00Z").epochSecond

    private fun seconds(value: String) = Instant.parse(value).epochSecond

    private fun compute(
        chapters: List<ReadChapterData>,
        manga: List<ReadMangaData> = emptyList(),
        details: Map<Int, PornhwaDbDetails> = emptyMap(),
        hiddenIds: Set<Int> = emptySet(),
    ): Map<ReadingPeriod, ReadingHighlightsData> = ReadingStatistics.compute(chapters, manga, details, monthStart, yearStart, hiddenIds)

    private fun manga(
        id: Int,
        genre: List<String> = emptyList(),
        author: String? = null,
        artist: String? = null,
    ) = ReadMangaData(id, "Series $id", genre, author, artist)

    @Test
    fun nothingReadHasNoHighlights() {
        val nothing = ReadingHighlightsData(0, emptyList(), emptyList(), emptyList())
        assertEquals(setOf(nothing), compute(emptyList()).values.toSet())
    }

    @Test
    fun hiddenEntriesAreLeftOut() {
        val chapters = listOf(ReadChapterData(1, 1, 1.0, 0), ReadChapterData(2, 2, 1.0, 0))
        assertEquals(1, compute(chapters, hiddenIds = setOf(2)).getValue(ReadingPeriod.ALL_TIME).chapterCount)
    }

    @Test
    fun chaptersCountInThePeriodTheyWereLastReadIn() {
        val highlights =
            compute(
                listOf(
                    ReadChapterData(1, 1, 1.0, seconds("2026-05-01T00:00:00Z")),
                    ReadChapterData(1, 2, 2.0, seconds("2026-04-30T23:59:59Z")),
                    ReadChapterData(1, 3, 3.0, seconds("2025-12-31T23:59:59Z")),
                    // only marked as read: Suwayomi has no time for it
                    ReadChapterData(1, 4, 4.0, 0),
                ),
            )

        assertEquals(
            mapOf(ReadingPeriod.MONTH to 1, ReadingPeriod.YEAR to 2, ReadingPeriod.ALL_TIME to 4),
            highlights.mapValues { it.value.chapterCount },
        )
    }

    @Test
    fun theSameChapterOfTwoScanlatorsCountsOnceWithItsLatestReading() {
        val highlights =
            compute(
                listOf(
                    ReadChapterData(1, 1, 1.0, 0),
                    ReadChapterData(1, 2, 1.0, seconds("2026-05-09T10:00:00Z")),
                    // a 32-bit float from Suwayomi is the same chapter once rounded
                    ReadChapterData(1, 6, 7.1f.toDouble(), 0),
                    ReadChapterData(1, 7, 7.1, 0),
                    ReadChapterData(2, 3, 1.0, 0),
                    // unknown chapter numbers are all different chapters
                    ReadChapterData(2, 4, -1.0, 0),
                    ReadChapterData(2, 5, -1.0, 0),
                ),
            )

        assertEquals(1, highlights.getValue(ReadingPeriod.MONTH).chapterCount)
        assertEquals(5, highlights.getValue(ReadingPeriod.ALL_TIME).chapterCount)
    }

    @Test
    fun namesInAnotherSpellingCountTogether() {
        val highlights =
            compute(
                chapters =
                    listOf(
                        ReadChapterData(1, 1, 1.0, 0),
                        ReadChapterData(1, 2, 2.0, 0),
                        ReadChapterData(2, 3, 1.0, 0),
                        ReadChapterData(3, 4, 1.0, 0),
                    ),
                manga =
                    listOf(
                        manga(1, listOf("Slice of Life", "slice-of-life"), author = "Ana", artist = null),
                        manga(2, listOf("Slice of Life", "Action"), author = "Someone", artist = "Bo, ANA"),
                        manga(3, listOf("slice of life", ""), author = "Ana", artist = ""),
                        // nothing read of it
                        manga(4, listOf("Action", "Drama"), artist = "Cy"),
                    ),
            ).getValue(ReadingPeriod.ALL_TIME)

        assertEquals(listOf(NamedCountData("Slice of Life", 4), NamedCountData("Action", 1)), highlights.tags)
        assertEquals(listOf(NamedCountData("Ana", 4), NamedCountData("Bo", 1)), highlights.artists)
    }

    @Test
    fun aTieOfSpellingsDoesNotDependOnTheOrderOfTheEntries() {
        val chapters =
            listOf(
                ReadChapterData(1, 1, 1.0, 0),
                ReadChapterData(2, 2, 1.0, 0),
                ReadChapterData(2, 3, 2.0, 0),
                ReadChapterData(3, 4, 1.0, 0),
                ReadChapterData(4, 5, 1.0, 0),
            )
        // one entry each: the spelling with more chapters wins ("drama" / "Drama"); with as many chapters, the first
        // in code point order ("Mystery" before "mystery")
        val tags = { first: List<String>, second: List<String> ->
            compute(
                chapters = chapters,
                manga =
                    listOf(
                        manga(1, first),
                        manga(2, second),
                        manga(3, listOf("Mystery")),
                        manga(4, listOf("mystery")),
                    ),
            ).getValue(ReadingPeriod.ALL_TIME).tags
        }
        assertEquals(listOf(NamedCountData("Drama", 3), NamedCountData("Mystery", 2)), tags(listOf("drama"), listOf("Drama")))
        assertEquals(listOf(NamedCountData("drama", 3), NamedCountData("Mystery", 2)), tags(listOf("Drama"), listOf("drama")))
    }

    @Test
    fun charactersCountForTheReadChaptersTheyAreIn() {
        val details =
            PornhwaDbDetails(
                seriesId = 101,
                slug = "a",
                title = "A",
                characters = listOf(character(1), character(2), character(3)),
                scenes = listOf(scene(1.0, 3.0, 1, 2), scene(2.0, null, 1), scene(9.0, null, 3)),
            )

        val highlights =
            compute(
                chapters =
                    listOf(1.0, 2.0, 4.0).mapIndexed { index, it -> ReadChapterData(7, index, it, 0) } +
                        ReadChapterData(8, 9, 1.0, 0),
                manga = listOf(manga(7), manga(8)),
                details = mapOf(7 to details),
            ).getValue(ReadingPeriod.ALL_TIME)

        // character 1 is in two scenes of chapter 2, which still counts once
        assertEquals(listOf(1L to 2, 2L to 2), highlights.characters.map { it.character.id to it.chapterCount })
        assertEquals(setOf(7), highlights.characters.map { it.mangaId }.toSet())
        assertEquals("Series 7", highlights.characters.first().mangaTitle)
    }

    @Test
    fun aSceneWithADecimalChapterMatchesTheChapterOfThatNumber() {
        val details = PornhwaDbDetails(101, "a", "A", listOf(character(1)), listOf(scene(7.5, null, 1)))
        val highlights =
            compute(listOf(ReadChapterData(7, 1, 7.5f.toDouble(), 0)), listOf(manga(7)), mapOf(7 to details))
        val characters = highlights.getValue(ReadingPeriod.ALL_TIME).characters
        assertEquals(listOf(1L to 1), characters.map { it.character.id to it.chapterCount })
    }

    @Test
    fun listsKeepTheTenWithTheMostChapters() {
        val chapters =
            (1..12).flatMap { id -> (1..id).map { number -> ReadChapterData(id, id * 100 + number, number.toDouble(), 0) } }
        val manga = (1..12).map { manga(it, genre = listOf("Genre $it")) }

        val tags = compute(chapters, manga).getValue(ReadingPeriod.ALL_TIME).tags

        assertEquals(ReadingStatistics.LIMIT, tags.size)
        assertEquals(NamedCountData("Genre 12", 12), tags.first())
        assertEquals(NamedCountData("Genre 3", 3), tags.last())
    }

    private fun character(id: Long) = PornhwaDbCharacterData(id, "Character $id")

    private fun scene(
        start: Double,
        end: Double?,
        vararg characterIds: Long,
    ) = PornhwaDbSceneData(start.toLong(), start, end, null, emptyList(), characterIds.toList())
}
