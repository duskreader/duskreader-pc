/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.graphql

import com.expediagroup.graphql.generator.annotations.GraphQLDescription
import suwayomi.tachidesk.duskreader.stats.CharacterCountData
import suwayomi.tachidesk.duskreader.stats.NamedCountData
import suwayomi.tachidesk.duskreader.stats.ReadingHighlightsData
import suwayomi.tachidesk.duskreader.stats.ReadingPeriod

@GraphQLDescription("What the user read the most this month, this year and in total")
data class DuskreaderReadingStatistics(
    val month: DuskreaderReadingHighlights,
    val year: DuskreaderReadingHighlights,
    val allTime: DuskreaderReadingHighlights,
) {
    companion object {
        fun of(highlights: Map<ReadingPeriod, ReadingHighlightsData>) =
            DuskreaderReadingStatistics(
                month = DuskreaderReadingHighlights.of(highlights.getValue(ReadingPeriod.MONTH)),
                year = DuskreaderReadingHighlights.of(highlights.getValue(ReadingPeriod.YEAR)),
                allTime = DuskreaderReadingHighlights.of(highlights.getValue(ReadingPeriod.ALL_TIME)),
            )
    }
}

@GraphQLDescription("The most read tags, characters and artists of a period, at most 10 of each, most chapters first")
data class DuskreaderReadingHighlights(
    @GraphQLDescription("The chapters read in the period; the same chapter of several scanlators counts once")
    val chapterCount: Int,
    @GraphQLDescription("The genres the sources give, counted for every read chapter of their entries")
    val tags: List<DuskreaderNamedCount>,
    @GraphQLDescription("The artists the sources give, or the authors when there is no artist")
    val artists: List<DuskreaderNamedCount>,
    @GraphQLDescription("PornhwaDB characters, counted for every read chapter they have a scene in")
    val characters: List<DuskreaderCharacterCount>,
) {
    companion object {
        fun of(highlights: ReadingHighlightsData) =
            DuskreaderReadingHighlights(
                chapterCount = highlights.chapterCount,
                tags = highlights.tags.map { DuskreaderNamedCount.of(it) },
                artists = highlights.artists.map { DuskreaderNamedCount.of(it) },
                characters = highlights.characters.map { DuskreaderCharacterCount.of(it) },
            )
    }
}

data class DuskreaderNamedCount(
    val name: String,
    val chapterCount: Int,
) {
    companion object {
        fun of(count: NamedCountData) = DuskreaderNamedCount(count.name, count.chapterCount)
    }
}

@GraphQLDescription("A character of one entry; the same name in two entries is two characters")
data class DuskreaderCharacterCount(
    val mangaId: Int,
    val mangaTitle: String,
    val characterId: Long,
    val name: String,
    @GraphQLDescription("The address of the portrait")
    val image: String?,
    val chapterCount: Int,
) {
    companion object {
        fun of(count: CharacterCountData) =
            DuskreaderCharacterCount(
                mangaId = count.mangaId,
                mangaTitle = count.mangaTitle,
                characterId = count.character.id,
                name = count.character.name,
                image = count.character.image,
                chapterCount = count.chapterCount,
            )
    }
}
