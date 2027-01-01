/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

// Adapted from Duskreader for Android (mihon.data.pornhwadb.PornhwaDbDto).

import kotlinx.serialization.Serializable

@Serializable
internal data class PornhwaDbResponse<T>(
    val data: T,
)

@Serializable
internal data class IdDto(
    val id: Long,
)

@Serializable
internal data class SeriesSearchResultDto(
    val id: Long,
    val title: String,
    val coverImage: String? = null,
    val authors: List<String>? = null,
    val artists: List<String>? = null,
)

@Serializable
internal data class AlternativeTitlesDto(
    val alternativeTitles: List<String>? = null,
)

@Serializable
internal data class SeriesDto(
    val id: Long,
    val slug: String,
    val title: String,
    val characters: List<CharacterDto>? = null,
    val chapters: List<SceneDto>? = null,
)

@Serializable
internal data class CharacterDto(
    val id: Long,
    val name: String,
    val image: String? = null,
    val role: String? = null,
    val description: String? = null,
)

@Serializable
internal data class SceneDto(
    val id: Long,
    val chapterStart: Double,
    val chapterEnd: Double? = null,
    val description: String? = null,
    val tags: List<String>? = null,
    val characters: List<IdDto>? = null,
)
