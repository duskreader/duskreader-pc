/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.graphql

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.domain.saved.interactor.EditCollections and mihon.feature.saved.SavedViewModel).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import com.expediagroup.graphql.generator.annotations.GraphQLDescription
import com.expediagroup.graphql.generator.annotations.GraphQLIgnore
import suwayomi.tachidesk.duskreader.graphql.DuskreaderSavedMutation.DuskreaderBookmarkTargetInput
import suwayomi.tachidesk.duskreader.saved.BookmarkRepository
import suwayomi.tachidesk.duskreader.saved.CollectionNameResult
import suwayomi.tachidesk.duskreader.saved.CollectionRepository
import suwayomi.tachidesk.graphql.directives.RequireAuth

/**
 * Changes to the signed-in user's collections. Every payload has all the user's collections afterwards, so the app
 * can show them without asking again.
 */
class DuskreaderCollectionMutation {
    data class CreateDuskreaderCollectionInput(
        val clientMutationId: String? = null,
        val name: String,
        @GraphQLDescription("Chapters and scenes to put in the new collection; anything not bookmarked is bookmarked first")
        val targets: List<DuskreaderBookmarkTargetInput>? = null,
    )

    data class CreateDuskreaderCollectionPayload(
        val clientMutationId: String?,
        val result: CollectionNameResult,
        @GraphQLDescription("The new collection, or null when it wasn't made")
        val collection: DuskreaderCollection?,
        val collections: List<DuskreaderCollection>,
        @GraphQLDescription("What is saved on the entries of the targets, which may have been bookmarked")
        val saved: List<DuskreaderSavedData>,
        val lastTypeId: Int,
    )

    @RequireAuth
    @GraphQLDescription(
        "Creates a collection at the end of the list. A name that another collection of the user has (ignoring case) gives EXISTS.",
    )
    fun createDuskreaderCollection(
        @GraphQLIgnore userId: Int,
        input: CreateDuskreaderCollectionInput,
    ): CreateDuskreaderCollectionPayload {
        val (result, id) = CollectionRepository.create(userId, input.name)
        val targets = input.targets.orEmpty().map { it.toTarget() }
        if (id != null && targets.isNotEmpty()) {
            CollectionRepository.add(userId, id, targets)
        }
        val collections = DuskreaderCollection.allOf(userId)
        return CreateDuskreaderCollectionPayload(
            clientMutationId = input.clientMutationId,
            result = result,
            collection = collections.find { it.id == id },
            collections = collections,
            saved = if (id == null) emptyList() else savedOf(userId, targets.map { it.mangaId }),
            lastTypeId = BookmarkRepository.lastTypeId(userId),
        )
    }

    data class RenameDuskreaderCollectionInput(
        val clientMutationId: String? = null,
        val id: Int,
        val name: String,
    )

    data class RenameDuskreaderCollectionPayload(
        val clientMutationId: String?,
        val result: CollectionNameResult,
        val collections: List<DuskreaderCollection>,
    )

    @RequireAuth
    @GraphQLDescription("Renames a collection. A name that another collection of the user has (ignoring case) gives EXISTS.")
    fun renameDuskreaderCollection(
        @GraphQLIgnore userId: Int,
        input: RenameDuskreaderCollectionInput,
    ): RenameDuskreaderCollectionPayload {
        val result = CollectionRepository.rename(userId, input.id, input.name)
        return RenameDuskreaderCollectionPayload(input.clientMutationId, result, DuskreaderCollection.allOf(userId))
    }

    data class DeleteDuskreaderCollectionInput(
        val clientMutationId: String? = null,
        val id: Int,
    )

    data class DeleteDuskreaderCollectionPayload(
        val clientMutationId: String?,
        val deleted: Boolean,
        val collections: List<DuskreaderCollection>,
    )

    @RequireAuth
    @GraphQLDescription("Deletes a collection. Everything in it stays bookmarked.")
    fun deleteDuskreaderCollection(
        @GraphQLIgnore userId: Int,
        input: DeleteDuskreaderCollectionInput,
    ): DeleteDuskreaderCollectionPayload {
        val deleted = CollectionRepository.delete(userId, input.id)
        return DeleteDuskreaderCollectionPayload(input.clientMutationId, deleted, DuskreaderCollection.allOf(userId))
    }

    data class ReorderDuskreaderCollectionsInput(
        val clientMutationId: String? = null,
        @GraphQLDescription("The ids of all the user's collections in their new order")
        val ids: List<Int>,
    )

    data class DuskreaderCollectionsPayload(
        val clientMutationId: String?,
        val collections: List<DuskreaderCollection>,
    )

    @RequireAuth
    fun reorderDuskreaderCollections(
        @GraphQLIgnore userId: Int,
        input: ReorderDuskreaderCollectionsInput,
    ): DuskreaderCollectionsPayload {
        CollectionRepository.reorder(userId, input.ids)
        return DuskreaderCollectionsPayload(input.clientMutationId, DuskreaderCollection.allOf(userId))
    }

    data class AddToDuskreaderCollectionInput(
        val clientMutationId: String? = null,
        val id: Int,
        val targets: List<DuskreaderBookmarkTargetInput>,
    )

    data class AddToDuskreaderCollectionPayload(
        val clientMutationId: String?,
        @GraphQLDescription("False when the collection isn't the user's")
        val added: Boolean,
        val collections: List<DuskreaderCollection>,
        @GraphQLDescription("What is saved on the entries of the targets, which may have been bookmarked")
        val saved: List<DuskreaderSavedData>,
    )

    @RequireAuth
    @GraphQLDescription(
        "Adds chapters and scenes at the end of a collection. Only bookmarks can be in a collection, so anything without " +
            "a type is bookmarked first with the type used last.",
    )
    fun addToDuskreaderCollection(
        @GraphQLIgnore userId: Int,
        input: AddToDuskreaderCollectionInput,
    ): AddToDuskreaderCollectionPayload {
        val targets = input.targets.map { it.toTarget() }
        val added = CollectionRepository.add(userId, input.id, targets)
        return AddToDuskreaderCollectionPayload(
            clientMutationId = input.clientMutationId,
            added = added,
            collections = DuskreaderCollection.allOf(userId),
            saved = if (added) savedOf(userId, targets.map { it.mangaId }) else emptyList(),
        )
    }

    data class RemoveFromDuskreaderCollectionInput(
        val clientMutationId: String? = null,
        val id: Int,
        val targets: List<DuskreaderBookmarkTargetInput>,
    )

    @RequireAuth
    @GraphQLDescription("Takes chapters and scenes out of a collection. They stay bookmarked.")
    fun removeFromDuskreaderCollection(
        @GraphQLIgnore userId: Int,
        input: RemoveFromDuskreaderCollectionInput,
    ): DuskreaderCollectionsPayload {
        CollectionRepository.remove(userId, input.id, input.targets.map { it.toTarget() })
        return DuskreaderCollectionsPayload(input.clientMutationId, DuskreaderCollection.allOf(userId))
    }

    data class ReorderDuskreaderCollectionItemsInput(
        val clientMutationId: String? = null,
        val id: Int,
        @GraphQLDescription("All the items of the collection in their new order")
        val targets: List<DuskreaderBookmarkTargetInput>,
    )

    @RequireAuth
    fun reorderDuskreaderCollectionItems(
        @GraphQLIgnore userId: Int,
        input: ReorderDuskreaderCollectionItemsInput,
    ): DuskreaderCollectionsPayload {
        CollectionRepository.reorderItems(userId, input.id, input.targets.map { it.toTarget() })
        return DuskreaderCollectionsPayload(input.clientMutationId, DuskreaderCollection.allOf(userId))
    }

    private fun savedOf(
        userId: Int,
        mangaIds: List<Int>,
    ) = mangaIds.distinct().map { DuskreaderSavedData.of(userId, it) }
}
