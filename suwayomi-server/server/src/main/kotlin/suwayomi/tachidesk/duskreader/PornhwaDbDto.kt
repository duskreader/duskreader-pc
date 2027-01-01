/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.data.pornhwadb.PornhwaDbDto), and checked against the shapes PornhwaDB's
// API reference (v1.4.0) documents. Unknown fields are ignored, so new ones don't break reading.
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement // Duskreader pc-features

@Serializable
internal data class PornhwaDbResponse<T>(
    val data: T,
)

/** A page of a list, such as a series' scenes. */
@Serializable
internal data class PornhwaDbPageResponse<T>(
    val data: List<T>,
    val pagination: PaginationDto? = null,
)

@Serializable
internal data class PaginationDto(
    val page: Int? = null,
    val totalPages: Int? = null,
    /** Whether another page can be asked for. It is false at the last page and at the API's page limit. */
    val hasMore: Boolean = false,
)

/** The body of every error answer: a message, a code such as INVALID_API_KEY, and the request's id. */
@Serializable
internal data class ErrorDto(
    val code: String? = null,
    val requestId: String? = null,
    /** Seconds to wait, on 429 answers. */
    val retryAfter: Long? = null,
    val details: JsonElement? = null, // Duskreader pc-features: any shape; see PornhwaDbFeatureRequests.requiredScopeOf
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
    /** Present when scenes were asked for. When fewer than all of them are included, the rest are read page by page. */
    val chaptersPagination: ChaptersPaginationDto? = null,
)

@Serializable
internal data class ChaptersPaginationDto(
    val total: Int? = null,
    val included: Int? = null,
)

@Serializable
internal data class CharacterDto(
    val id: Long,
    val name: String,
    val image: String? = null,
    /** "Main", "Supporting" or null. Shown as given, so a new role needs no change here. */
    val role: String? = null,
    val description: String? = null,
)

/** The API calls these chapters. Chapter numbers are documented as whole numbers, but decimals are accepted too. */
@Serializable
internal data class SceneDto(
    val id: Long,
    val chapterStart: Double,
    val chapterEnd: Double? = null,
    val description: String? = null,
    val tags: List<String>? = null,
    /** Full character objects; only their ids are needed. */
    val characters: List<IdDto>? = null,
)
