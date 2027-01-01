/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.graphql

import com.expediagroup.graphql.generator.annotations.GraphQLDescription
import com.expediagroup.graphql.generator.annotations.GraphQLIgnore
import suwayomi.tachidesk.duskreader.saved.BookmarkRepository
import suwayomi.tachidesk.duskreader.saved.BookmarkTarget
import suwayomi.tachidesk.duskreader.saved.CreateBookmarkTypeResult
import suwayomi.tachidesk.graphql.directives.RequireAuth

class DuskreaderSavedMutation {
    data class DuskreaderBookmarkTargetInput(
        val mangaId: Int,
        val chapterNumber: Double,
        @GraphQLDescription("0, or left out, for the chapter itself")
        val sceneId: Long? = null,
    ) {
        fun toTarget() = BookmarkTarget(mangaId, chapterNumber, sceneId ?: BookmarkTarget.CHAPTER)
    }

    data class SetDuskreaderBookmarkInput(
        val clientMutationId: String? = null,
        val target: DuskreaderBookmarkTargetInput,
        @GraphQLDescription("All the types the bookmark has afterwards; none removes it")
        val typeIds: List<Int>,
        @GraphQLDescription("A type the user just picked from the list, which a click on a bookmark button toggles from now on")
        val pickedTypeId: Int? = null,
    )

    data class SetDuskreaderBookmarkPayload(
        val clientMutationId: String?,
        val saved: DuskreaderSavedData,
        val lastTypeId: Int,
    )

    @RequireAuth
    @GraphQLDescription("Gives a chapter or scene exactly the types given. A chapter's Suwayomi bookmark follows.")
    fun setDuskreaderBookmark(
        @GraphQLIgnore userId: Int,
        input: SetDuskreaderBookmarkInput,
    ): SetDuskreaderBookmarkPayload {
        val target = input.target.toTarget()
        BookmarkRepository.setBookmark(userId, target, input.typeIds.toSet())
        input.pickedTypeId?.takeIf { it in input.typeIds }?.let { BookmarkRepository.setLastTypeId(userId, it) }
        return SetDuskreaderBookmarkPayload(
            clientMutationId = input.clientMutationId,
            saved = DuskreaderSavedData.of(userId, target.mangaId),
            lastTypeId = BookmarkRepository.lastTypeId(userId),
        )
    }

    data class RemoveDuskreaderBookmarksInput(
        val clientMutationId: String? = null,
        val targets: List<DuskreaderBookmarkTargetInput>,
    )

    data class RemoveDuskreaderBookmarksPayload(
        val clientMutationId: String?,
        val saved: List<DuskreaderSavedData>,
    )

    @RequireAuth
    fun removeDuskreaderBookmarks(
        @GraphQLIgnore userId: Int,
        input: RemoveDuskreaderBookmarksInput,
    ): RemoveDuskreaderBookmarksPayload {
        val targets = input.targets.map { it.toTarget() }
        BookmarkRepository.remove(userId, targets)
        return RemoveDuskreaderBookmarksPayload(
            input.clientMutationId,
            targets.map { it.mangaId }.distinct().map { DuskreaderSavedData.of(userId, it) },
        )
    }

    data class CreateDuskreaderBookmarkTypeInput(
        val clientMutationId: String? = null,
        val name: String,
    )

    data class CreateDuskreaderBookmarkTypePayload(
        val clientMutationId: String?,
        val result: CreateBookmarkTypeResult,
        @GraphQLDescription("The new type, or the one that already has this name")
        val type: DuskreaderBookmarkType?,
        val types: DuskreaderBookmarkTypes,
    )

    @RequireAuth
    @GraphQLDescription("Creates a bookmark type. A name that another type has (ignoring case) gives EXISTS.")
    fun createDuskreaderBookmarkType(
        @GraphQLIgnore userId: Int,
        input: CreateDuskreaderBookmarkTypeInput,
    ): CreateDuskreaderBookmarkTypePayload {
        val (result, type) = BookmarkRepository.createType(input.name)
        return CreateDuskreaderBookmarkTypePayload(
            input.clientMutationId,
            result,
            type?.let { DuskreaderBookmarkType.of(it) },
            DuskreaderSavedQuery().duskreaderBookmarkTypes(userId),
        )
    }

    data class DeleteDuskreaderBookmarkTypeInput(
        val clientMutationId: String? = null,
        val id: Int,
    )

    data class DeleteDuskreaderBookmarkTypePayload(
        val clientMutationId: String?,
        val deleted: Boolean,
        val types: DuskreaderBookmarkTypes,
    )

    @RequireAuth
    @GraphQLDescription(
        "Deletes a bookmark type, not the favourite. Bookmarks that only had it go; chapters keep Suwayomi's bookmark.",
    )
    fun deleteDuskreaderBookmarkType(
        @GraphQLIgnore userId: Int,
        input: DeleteDuskreaderBookmarkTypeInput,
    ): DeleteDuskreaderBookmarkTypePayload =
        DeleteDuskreaderBookmarkTypePayload(
            input.clientMutationId,
            BookmarkRepository.deleteType(input.id),
            DuskreaderSavedQuery().duskreaderBookmarkTypes(userId),
        )
}
