/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.upload

// Feature 12. Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.domain.pornhwadb.interactor.SyncReadingProgress getUpdate and getCompletion,
// mihon.feature.librarysync.LibrarySync Title, Choice, Upload and getTitle).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import suwayomi.tachidesk.duskreader.PornhwaDbLibraryStatus

/** What to send for one series: its progress as it is here, completed, or nothing. */
enum class PornhwaDbUploadChoice {
    COMPLETED,
    READ_SO_FAR,
    NONE,
}

/** A change to send: [progress] for the series [seriesId]. */
data class PornhwaDbUpload(
    val seriesId: Long,
    val progress: PornhwaDbReadingProgress,
)

/** A library entry as the upload shows it. */
data class PornhwaDbUploadEntry(
    val mangaId: Int,
    val title: String,
    val thumbnailUrl: String?,
)

/** A chapter of an entry: its number (already normalised) and whether the user read it. */
data class PornhwaDbUploadChapter(
    val number: Double,
    val isRead: Boolean,
)

/**
 * A series to upload, with the library entries matched with it, which can be there from several sources.
 *
 * @param seriesTitle the title on PornhwaDB, so the user can tell when the match is wrong.
 * @param remoteChapter the latest chapter read according to PornhwaDB, or null.
 * @param readSoFar what [PornhwaDbUploadChoice.READ_SO_FAR] sends, or null when PornhwaDB is already there.
 * @param completed what [PornhwaDbUploadChoice.COMPLETED] sends, or null when the series is completed there already.
 */
data class PornhwaDbUploadTitle(
    val entries: List<PornhwaDbUploadEntry>,
    val seriesId: Long,
    val seriesTitle: String,
    val remoteChapter: Int?,
    val readChapter: Int,
    val lastChapter: Int,
    val readSoFar: PornhwaDbReadingProgress?,
    val completed: PornhwaDbReadingProgress?,
    val choice: PornhwaDbUploadChoice,
) {
    val choices: List<PornhwaDbUploadChoice> =
        PornhwaDbUploadChoice.entries.filter { it == PornhwaDbUploadChoice.NONE || progressFor(it) != null }

    val upload: PornhwaDbUpload? = progressFor(choice)?.let { PornhwaDbUpload(seriesId, it) }

    /** Chooses to send nothing when there is nothing to send for [newChoice]. */
    fun choose(newChoice: PornhwaDbUploadChoice) = copy(choice = if (newChoice in choices) newChoice else PornhwaDbUploadChoice.NONE)

    private fun progressFor(choice: PornhwaDbUploadChoice): PornhwaDbReadingProgress? =
        when (choice) {
            PornhwaDbUploadChoice.COMPLETED -> completed
            PornhwaDbUploadChoice.READ_SO_FAR -> readSoFar
            PornhwaDbUploadChoice.NONE -> null
        }
}

object PornhwaDbUploadLogic {
    private val READING = PornhwaDbLibraryStatus.READING.apiValue
    private val COMPLETED = PornhwaDbLibraryStatus.COMPLETED.apiValue
    private val RESUMABLE = setOf(PornhwaDbLibraryStatus.PLAN_TO_READ.apiValue, PornhwaDbLibraryStatus.ON_HOLD.apiValue)

    /**
     * What to send for having read up to [chapterNumber], or null when [remote] is already there or further. A series
     * not in the library yet is added as reading, private when [keepPrivate]; one the user planned to read or put on
     * hold becomes reading again. The API only takes whole chapter numbers, so 7.5 is sent as 7.
     */
    fun readSoFar(
        remote: PornhwaDbReadingProgress?,
        chapterNumber: Double,
        keepPrivate: Boolean,
    ): PornhwaDbReadingProgress? {
        val chapter = chapterNumber.toInt()
        if (chapterNumber < 0 || chapter < 0) return null
        if (remote == null) return PornhwaDbReadingProgress(READING, chapter, keepPrivate)
        if (chapter <= (remote.currentChapter ?: 0)) return null
        return remote.copy(
            status = if (remote.status in RESUMABLE) READING else remote.status,
            currentChapter = chapter,
        )
    }

    /** What to send for having completed all chapters up to [lastChapter], or null when [remote] is already that. */
    fun completion(
        remote: PornhwaDbReadingProgress?,
        lastChapter: Double,
        keepPrivate: Boolean,
    ): PornhwaDbReadingProgress? {
        val completed =
            PornhwaDbReadingProgress(
                status = COMPLETED,
                currentChapter = maxOf(lastChapter.toInt(), remote?.currentChapter ?: 0),
                isPrivate = remote?.isPrivate ?: keepPrivate,
            )
        return completed.takeIf { it != remote }
    }

    /**
     * The series to upload for [entries] matched with [seriesId], or null when there is nothing to send or nothing was
     * read. Only chapters with a number count. What is sent at first is what was read so far, when there is anything.
     */
    fun title(
        seriesId: Long,
        seriesTitle: String,
        entries: List<PornhwaDbUploadEntry>,
        chapters: List<PornhwaDbUploadChapter>,
        remote: PornhwaDbReadingProgress?,
        keepPrivate: Boolean,
    ): PornhwaDbUploadTitle? {
        val numbered = chapters.filter { it.number >= 0 }
        val lastChapter = numbered.maxOfOrNull { it.number } ?: return null
        val lastRead = numbered.filter { it.isRead }.maxOfOrNull { it.number } ?: return null
        val readSoFar = readSoFar(remote, lastRead, keepPrivate)
        val completed = completion(remote, lastChapter, keepPrivate)
        if (readSoFar == null && completed == null) return null
        return PornhwaDbUploadTitle(
            entries = entries,
            seriesId = seriesId,
            seriesTitle = seriesTitle,
            remoteChapter = remote?.currentChapter,
            readChapter = lastRead.toInt(),
            lastChapter = lastChapter.toInt(),
            readSoFar = readSoFar,
            completed = completed,
            choice = if (readSoFar != null) PornhwaDbUploadChoice.READ_SO_FAR else PornhwaDbUploadChoice.NONE,
        )
    }

    /** Like the Android app: the titles with something read since come first, in the order they were found. */
    fun sortTitles(titles: List<PornhwaDbUploadTitle>): List<PornhwaDbUploadTitle> = titles.sortedBy { it.readSoFar == null }

    /**
     * Whether an entry in the categories [categoryIds] is uploaded, when the user left out [excludedCategoryIds]: it is
     * when at least one of its categories isn't left out, like the Android app. An entry in no category is in the
     * user's default category, which the caller passes in [categoryIds].
     */
    fun isIncluded(
        categoryIds: Collection<Int>,
        excludedCategoryIds: Set<Int>,
    ): Boolean = categoryIds.any { it !in excludedCategoryIds }
}

/**
 * Keeps changes to the library under PornhwaDB's limit of 30 a minute, like the Android app's 28, by saying how long to
 * wait before the next one. This way an upload of hundreds of entries never waits inside a request, where the
 * request's own timeout could end it.
 */
class PornhwaDbWritePacer(
    private val perMinute: Int = PER_MINUTE,
) {
    private val sent = ArrayDeque<Long>()

    /** Milliseconds to wait at [now] before the next change, 0 when it can be sent. */
    @Synchronized
    fun waitTime(now: Long): Long {
        while (sent.isNotEmpty() && now - sent.first() >= WINDOW_MS) sent.removeFirst()
        return if (sent.size < perMinute) 0 else WINDOW_MS - (now - sent.first())
    }

    /** Counts a change sent at [now]. */
    @Synchronized
    fun record(now: Long) {
        sent.addLast(now)
    }

    companion object {
        const val PER_MINUTE = 28
        const val WINDOW_MS = 60_000L
    }
}
