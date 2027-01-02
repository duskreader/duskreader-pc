/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.graphql

import com.expediagroup.graphql.generator.annotations.GraphQLDescription
import suwayomi.tachidesk.duskreader.PornhwaDbCharacterData
import suwayomi.tachidesk.duskreader.PornhwaDbConfig
import suwayomi.tachidesk.duskreader.PornhwaDbDetails
import suwayomi.tachidesk.duskreader.PornhwaDbSceneData
import suwayomi.tachidesk.duskreader.PornhwaDbSeriesState
import suwayomi.tachidesk.duskreader.PornhwaDbSeriesStatus

@GraphQLDescription("PornhwaDB settings. The API key itself never leaves the server.")
data class PornhwaDbSettings(
    val hasApiKey: Boolean,
)

data class PornhwaDbSeriesPayload(
    val status: PornhwaDbSeriesStatus,
    val details: PornhwaDbSeriesDetails?,
    @GraphQLDescription(
        "Whether the details are an older stored copy, shown because PornhwaDB is offline or limiting requests",
    )
    val isCached: Boolean,
) {
    companion object {
        fun of(state: PornhwaDbSeriesState) =
            PornhwaDbSeriesPayload(
                status = state.status,
                details = state.details?.let { PornhwaDbSeriesDetails.of(it, state.fetchedAt) },
                isCached = state.isCached,
            )
    }
}

data class PornhwaDbSeriesDetails(
    val seriesId: Long,
    val slug: String,
    val title: String,
    @GraphQLDescription("The series page on the PornhwaDB website")
    val url: String,
    @GraphQLDescription("The page with the series' images on the PornhwaDB website, null when there is none")
    val galleryUrl: String?,
    @GraphQLDescription("When the details were fetched, in milliseconds since the epoch")
    val fetchedAt: Long,
    val characters: List<PornhwaDbCharacter>,
    @GraphQLDescription("Sorted by the chapter they start in")
    val scenes: List<PornhwaDbScene>,
) {
    companion object {
        fun of(
            details: PornhwaDbDetails,
            fetchedAt: Long,
        ) = PornhwaDbSeriesDetails(
            seriesId = details.seriesId,
            slug = details.slug,
            title = details.title,
            url = PornhwaDbConfig.seriesPageUrl(details.seriesId, details.slug),
            galleryUrl =
                PornhwaDbConfig.galleryPageUrl(details.seriesId, details.slug).takeIf { details.hasGallery == true },
            fetchedAt = fetchedAt,
            characters = details.characters.map { PornhwaDbCharacter.of(it) },
            scenes = details.scenes.map { PornhwaDbScene.of(it) },
        )
    }
}

data class PornhwaDbCharacter(
    val id: Long,
    val name: String,
    @GraphQLDescription("The address of the portrait")
    val image: String?,
    val role: String?,
    val description: String?,
) {
    companion object {
        fun of(character: PornhwaDbCharacterData) =
            PornhwaDbCharacter(character.id, character.name, character.image, character.role, character.description)
    }
}

data class PornhwaDbScene(
    val id: Long,
    val chapterStart: Double,
    @GraphQLDescription("The last chapter of a scene that spans several, otherwise null")
    val chapterEnd: Double?,
    val description: String?,
    val tags: List<String>,
    val characterIds: List<Long>,
) {
    companion object {
        fun of(scene: PornhwaDbSceneData) =
            PornhwaDbScene(scene.id, scene.chapterStart, scene.chapterEnd, scene.description, scene.tags, scene.characterIds)
    }
}
