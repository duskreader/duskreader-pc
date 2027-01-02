/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

import kotlinx.serialization.Serializable

/** What PornhwaDB knows about a series, as stored in our table. */
@Serializable
data class PornhwaDbDetails(
    val seriesId: Long,
    val slug: String,
    val title: String,
    val characters: List<PornhwaDbCharacterData>,
    val scenes: List<PornhwaDbSceneData>,
    /** Null when it isn't known, such as in details stored before this was asked for. */
    val hasGallery: Boolean? = null,
)

@Serializable
data class PornhwaDbCharacterData(
    val id: Long,
    val name: String,
    val image: String? = null,
    val role: String? = null,
    val description: String? = null,
)

/** The API calls these chapters, but each one is a scene and the chapters it spans. */
@Serializable
data class PornhwaDbSceneData(
    val id: Long,
    val chapterStart: Double,
    val chapterEnd: Double? = null,
    val description: String? = null,
    val tags: List<String> = emptyList(),
    val characterIds: List<Long> = emptyList(),
)

data class PornhwaDbSearchResult(
    val id: Long,
    val title: String,
    val coverUrl: String?,
    val creators: List<String>,
)
