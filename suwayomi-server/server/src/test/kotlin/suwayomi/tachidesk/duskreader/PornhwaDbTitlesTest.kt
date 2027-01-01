/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class PornhwaDbTitlesTest {
    @Test
    fun bracketedNotesAreRemoved() {
        assertEquals("Harbor Lights", "Harbor Lights (Uncensored)".withoutBracketedNotes())
        assertEquals("Harbor Lights", "[Official] Harbor Lights".withoutBracketedNotes())
    }

    @Test
    fun aTitleThatIsOnlyANoteIsKept() {
        assertEquals("(Uncensored)", "(Uncensored)".withoutBracketedNotes())
    }

    @Test
    fun comparableTitlesIgnoreCaseAndPunctuation() {
        assertEquals("moonlitworkshop", "Moonlit Workshop!".toComparableTitle())
        assertEquals("moonlitworkshop", "moonlit-workshop".toComparableTitle())
        assertEquals("theclockmakersdaughter", "The Clockmaker\u2019s Daughter".toComparableTitle())
        assertNull("?!".toComparableTitle())
    }

    @Test
    fun apostropheVariantsCoverBothKinds() {
        assertEquals(
            setOf("Rowan\u2019s Tower", "Rowan's Tower"),
            "Rowan\u2019s Tower".withApostropheVariants(),
        )
        assertEquals(setOf("Quiet Garden"), "Quiet Garden".withApostropheVariants())
    }

    @Test
    fun searchTriesTheWholeTitleThenItsParts() {
        assertEquals(
            listOf("The Lantern Street Bakery", "The Lantern", "Street Bakery", "Lantern"),
            PornhwaDbTitleSearch.queriesFor("The Lantern Street Bakery (Official)"),
        )
    }

    @Test
    fun searchPartsAreNotRepeated() {
        assertEquals(listOf("Moonlit Workshop", "Workshop"), PornhwaDbTitleSearch.queriesFor("Moonlit Workshop"))
        assertEquals(listOf("Garden"), PornhwaDbTitleSearch.queriesFor("Garden"))
    }

    @Test
    fun searchPartsIncludeApostropheVariants() {
        assertEquals(
            listOf("Rowan's Tower", "Rowan\u2019s Tower"),
            PornhwaDbTitleSearch.queriesFor("Rowan's Tower").take(2),
        )
    }

    @Test
    fun aBlankTitleHasNoSearches() {
        assertEquals(emptyList(), PornhwaDbTitleSearch.queriesFor("   "))
    }

    @Test
    fun resultsSharingMoreWordsComeFirst() {
        val results =
            listOf(
                PornhwaDbSearchResult(1, "Street Lamps", null, emptyList()),
                PornhwaDbSearchResult(2, "Lantern Street", null, emptyList()),
                PornhwaDbSearchResult(3, "Bakery Days", null, emptyList()),
                PornhwaDbSearchResult(4, "The Lantern Street Bakery", null, emptyList()),
            )
        assertEquals(
            listOf(4L, 2L, 1L, 3L),
            PornhwaDbTitleSearch.sortByRelevance("The Lantern Street Bakery", results).map { it.id },
        )
    }
}
