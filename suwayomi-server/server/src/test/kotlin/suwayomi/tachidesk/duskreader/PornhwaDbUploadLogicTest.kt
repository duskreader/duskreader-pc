/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

// Feature 12: what is sent for each series, as the Android app works it out (SyncReadingProgress, LibrarySync.Title).

import suwayomi.tachidesk.duskreader.upload.PornhwaDbReadingProgress
import suwayomi.tachidesk.duskreader.upload.PornhwaDbUploadChapter
import suwayomi.tachidesk.duskreader.upload.PornhwaDbUploadChoice
import suwayomi.tachidesk.duskreader.upload.PornhwaDbUploadEntry
import suwayomi.tachidesk.duskreader.upload.PornhwaDbUploadLogic
import suwayomi.tachidesk.duskreader.upload.PornhwaDbWritePacer
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class PornhwaDbUploadLogicTest {
    private fun progress(
        status: String,
        chapter: Int?,
        isPrivate: Boolean = false,
    ) = PornhwaDbReadingProgress(status, chapter, isPrivate)

    @Test
    fun aSeriesNotInTheLibraryIsAddedAsReadingWithThePrivacySetting() {
        assertEquals(progress("reading", 5, isPrivate = true), PornhwaDbUploadLogic.readSoFar(null, 5.0, keepPrivate = true))
        assertEquals(progress("reading", 5, isPrivate = false), PornhwaDbUploadLogic.readSoFar(null, 5.0, keepPrivate = false))
    }

    @Test
    fun onlyWholeChaptersAreSentAndNothingWhenPornhwaDbIsAlreadyThere() {
        assertEquals(7, PornhwaDbUploadLogic.readSoFar(null, 7.5, true)?.currentChapter)
        assertNull(PornhwaDbUploadLogic.readSoFar(progress("reading", 7), 7.5, true), "7.5 is sent as 7, which is there")
        assertNull(PornhwaDbUploadLogic.readSoFar(progress("reading", 9), 8.0, true), "never sends less")
        assertNull(PornhwaDbUploadLogic.readSoFar(null, -1.0, true), "chapters without a number are never sent")
        assertEquals(progress("reading", 1), PornhwaDbUploadLogic.readSoFar(progress("reading", null), 1.0, true))
    }

    @Test
    fun plannedOrOnHoldSeriesBecomeReadingAndOtherStatusesAndThePrivacyStay() {
        assertEquals(progress("reading", 4, true), PornhwaDbUploadLogic.readSoFar(progress("plan_to_read", null, true), 4.0, false))
        assertEquals(progress("reading", 4), PornhwaDbUploadLogic.readSoFar(progress("on_hold", 2), 4.0, true))
        assertEquals(progress("dropped", 4), PornhwaDbUploadLogic.readSoFar(progress("dropped", 2), 4.0, true))
        assertEquals(progress("re_reading", 4), PornhwaDbUploadLogic.readSoFar(progress("re_reading", 2), 4.0, true))
        assertEquals(
            progress("a_status_added_later", 4),
            PornhwaDbUploadLogic.readSoFar(progress("a_status_added_later", 2), 4.0, true),
            "a status this version doesn't know is sent back unchanged",
        )
    }

    @Test
    fun completingKeepsTheFurthestChapterAndIsNothingWhenAlreadyCompleted() {
        assertEquals(progress("completed", 20, true), PornhwaDbUploadLogic.completion(null, 20.0, keepPrivate = true))
        assertEquals(progress("completed", 30), PornhwaDbUploadLogic.completion(progress("reading", 30), 20.0, true))
        assertNull(PornhwaDbUploadLogic.completion(progress("completed", 20), 20.0, true))
        assertEquals(progress("completed", 21), PornhwaDbUploadLogic.completion(progress("completed", 20), 21.0, true))
    }

    private val entry = PornhwaDbUploadEntry(1, "Moonlit Workshop", null)

    private fun chapters(
        last: Int,
        readUpTo: Int,
    ) = (1..last).map { PornhwaDbUploadChapter(it.toDouble(), it <= readUpTo) } + PornhwaDbUploadChapter(-1.0, true)

    @Test
    fun aTitleOffersWhatCanBeSentAndChoosesWhatWasReadSoFar() {
        val title = PornhwaDbUploadLogic.title(101, "Moonlit Workshop", listOf(entry), chapters(20, 5), null, keepPrivate = true)!!
        assertEquals(5, title.readChapter)
        assertEquals(20, title.lastChapter, "chapters without a number don't count")
        assertEquals(listOf(PornhwaDbUploadChoice.COMPLETED, PornhwaDbUploadChoice.READ_SO_FAR, PornhwaDbUploadChoice.NONE), title.choices)
        assertEquals(PornhwaDbUploadChoice.READ_SO_FAR, title.choice)
        assertEquals(progress("reading", 5, true), title.upload?.progress)
        assertEquals(progress("completed", 20, true), title.choose(PornhwaDbUploadChoice.COMPLETED).upload?.progress)
        assertNull(title.choose(PornhwaDbUploadChoice.NONE).upload)
    }

    @Test
    fun anUpToDateTitleOnlyOffersCompletingAndStartsWithNothing() {
        val title = PornhwaDbUploadLogic.title(102, "Harbor Lights", listOf(entry), chapters(3, 2), progress("reading", 2), true)!!
        assertNull(title.readSoFar)
        assertEquals(listOf(PornhwaDbUploadChoice.COMPLETED, PornhwaDbUploadChoice.NONE), title.choices)
        assertEquals(PornhwaDbUploadChoice.NONE, title.choice)
        assertEquals(PornhwaDbUploadChoice.NONE, title.choose(PornhwaDbUploadChoice.READ_SO_FAR).choice, "nothing to send for it")
    }

    @Test
    fun aTitleWithNothingToSendOrNothingReadIsLeftOut() {
        assertNull(PornhwaDbUploadLogic.title(102, "", listOf(entry), chapters(3, 3), progress("completed", 3), true))
        assertNull(PornhwaDbUploadLogic.title(102, "", listOf(entry), chapters(3, 0), null, true))
        assertNull(PornhwaDbUploadLogic.title(102, "", listOf(entry), emptyList(), null, true))
    }

    @Test
    fun titlesWithSomethingReadSinceComeFirst() {
        val upToDate = PornhwaDbUploadLogic.title(102, "B", listOf(entry), chapters(3, 2), progress("reading", 2), true)!!
        val new = PornhwaDbUploadLogic.title(101, "A", listOf(entry), chapters(3, 2), null, true)!!
        assertEquals(listOf(101L, 102L), PornhwaDbUploadLogic.sortTitles(listOf(upToDate, new)).map { it.seriesId })
    }

    @Test
    fun anEntryIsUploadedWhenOneOfItsCategoriesIsIncluded() {
        assertTrue(PornhwaDbUploadLogic.isIncluded(listOf(1, 2), setOf(1)))
        assertFalse(PornhwaDbUploadLogic.isIncluded(listOf(1), setOf(1)))
        assertTrue(PornhwaDbUploadLogic.isIncluded(listOf(0), emptySet()))
    }

    @Test
    fun thePacerLetsTwentyEightChangesThroughAMinute() {
        val pacer = PornhwaDbWritePacer()
        repeat(28) {
            assertEquals(0, pacer.waitTime(1_000L + it))
            pacer.record(1_000L + it)
        }
        assertEquals(60_000L - 500, pacer.waitTime(1_500L), "waits until the first change is a minute old")
        assertEquals(0, pacer.waitTime(61_000L))
    }
}
