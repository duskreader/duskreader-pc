/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.graphql

import com.expediagroup.graphql.generator.annotations.GraphQLDescription
import com.expediagroup.graphql.generator.annotations.GraphQLIgnore
import suwayomi.tachidesk.duskreader.saved.BookmarkTarget
import suwayomi.tachidesk.duskreader.saved.CollectionData
import suwayomi.tachidesk.duskreader.saved.CollectionRepository
import suwayomi.tachidesk.graphql.directives.RequireAuth

@GraphQLDescription("A chapter (sceneId 0) or a PornhwaDB scene that starts in that chapter")
data class DuskreaderBookmarkTargetType(
    val mangaId: Int,
    val chapterNumber: Double,
    val sceneId: Long,
) {
    companion object {
        fun of(target: BookmarkTarget) = DuskreaderBookmarkTargetType(target.mangaId, target.chapterNumber, target.sceneId)
    }
}

@GraphQLDescription("The user's list of bookmarked chapters and scenes from any series")
data class DuskreaderCollection(
    val id: Int,
    val name: String,
    @GraphQLDescription(
        "What is in it, in the user's order. A chapter whose Suwayomi bookmark was removed elsewhere can still be here; " +
            "the app leaves out what isn't bookmarked.",
    )
    val items: List<DuskreaderBookmarkTargetType>,
) {
    companion object {
        fun of(collection: CollectionData) =
            DuskreaderCollection(collection.id, collection.name, collection.targets.map { DuskreaderBookmarkTargetType.of(it) })

        fun allOf(userId: Int) = CollectionRepository.collections(userId).map { of(it) }
    }
}

/** The collections of the signed-in user. */
class DuskreaderCollectionQuery {
    @RequireAuth
    @GraphQLDescription("The user's collections in their order, each with its items in order")
    fun duskreaderCollections(
        @GraphQLIgnore userId: Int,
    ): List<DuskreaderCollection> = DuskreaderCollection.allOf(userId)
}
