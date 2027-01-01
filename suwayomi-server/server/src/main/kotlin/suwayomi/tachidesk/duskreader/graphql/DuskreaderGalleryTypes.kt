/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.graphql

import com.expediagroup.graphql.generator.annotations.GraphQLDescription
import suwayomi.tachidesk.duskreader.saved.GalleryChapterData
import suwayomi.tachidesk.duskreader.saved.GallerySeriesData

@GraphQLDescription("A chapter that an image of the gallery can open in the reader")
data class DuskreaderGalleryChapter(
    val id: Int,
    val chapterNumber: Double,
    val sourceOrder: Int,
    val isRead: Boolean,
) {
    companion object {
        fun of(chapter: GalleryChapterData) =
            DuskreaderGalleryChapter(chapter.id, chapter.chapterNumber, chapter.sourceOrder, chapter.isRead)
    }
}

@GraphQLDescription("An entry with images, for the gallery")
data class DuskreaderGallerySeries(
    val mangaId: Int,
    val title: String,
    val thumbnailUrl: String?,
    @GraphQLDescription("The chapters with an image, by chapter number and then by their order in the source")
    val chapters: List<DuskreaderGalleryChapter>,
    @GraphQLDescription("Newest first")
    val images: List<DuskreaderChapterImage>,
) {
    companion object {
        fun of(series: GallerySeriesData) =
            DuskreaderGallerySeries(
                mangaId = series.mangaId,
                title = series.title,
                thumbnailUrl = series.thumbnailUrl,
                chapters = series.chapters.map { DuskreaderGalleryChapter.of(it) },
                images = series.images.map { DuskreaderChapterImage.of(it) },
            )
    }
}
