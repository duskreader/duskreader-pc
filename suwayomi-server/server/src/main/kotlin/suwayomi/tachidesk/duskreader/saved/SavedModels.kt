/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.saved

import kotlin.math.roundToLong

/** What a bookmark is on: a chapter, or a PornhwaDB scene that starts in it. */
data class BookmarkTarget(
    val mangaId: Int,
    val chapterNumber: Double,
    val sceneId: Long = CHAPTER,
) {
    val isChapter: Boolean
        get() = sceneId == CHAPTER

    companion object {
        const val CHAPTER = 0L
    }
}

data class BookmarkTypeData(
    val id: Int,
    val name: String,
) {
    val isFavorite: Boolean
        get() = name == DuskreaderBookmarkTypeTable.FAVORITE_NAME
}

data class BookmarkData(
    val target: BookmarkTarget,
    val typeIds: Set<Int>,
)

/**
 * Chapter numbers are kept to four decimals: Suwayomi stores them as 32-bit floats (so 7.1 reads as 7.0999999), the
 * Android app and PornhwaDB as doubles, and all of them have to find the same chapter.
 */
fun normalizeChapterNumber(chapterNumber: Double): Double = (chapterNumber * CHAPTER_NUMBER_SCALE).roundToLong() / CHAPTER_NUMBER_SCALE

private const val CHAPTER_NUMBER_SCALE = 10_000.0

data class ChapterNoteData(
    val mangaId: Int,
    val chapterNumber: Double,
    val text: String,
)

data class ChapterImageData(
    val id: Int,
    val mangaId: Int,
    val chapterNumber: Double,
    val fileName: String,
    val page: Int?,
    val pageOffset: Double?,
    val crop: ImageCrop,
    val isFlipped: Boolean,
    val createdAt: Long,
)

/** The part of an image to show, relative to its size. */
data class ImageCrop(
    val left: Double = 0.0,
    val top: Double = 0.0,
    val right: Double = 1.0,
    val bottom: Double = 1.0,
) {
    val isValid: Boolean
        get() = left in 0.0..1.0 && top in 0.0..1.0 && right in 0.0..1.0 && bottom in 0.0..1.0 && left < right && top < bottom
}
