/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.graphql

import com.expediagroup.graphql.generator.annotations.GraphQLDescription
import com.expediagroup.graphql.generator.annotations.GraphQLIgnore
import io.javalin.http.UploadedFile
import suwayomi.tachidesk.duskreader.saved.ImageCrop
import suwayomi.tachidesk.duskreader.saved.ImageStore
import suwayomi.tachidesk.duskreader.saved.ImageTooLargeException
import suwayomi.tachidesk.duskreader.saved.MemoryRepository
import suwayomi.tachidesk.graphql.directives.RequireAuth

/** Notes and images on chapters. */
class DuskreaderMemoryMutation {
    data class SetDuskreaderChapterNoteInput(
        val clientMutationId: String? = null,
        val mangaId: Int,
        val chapterNumber: Double,
        @GraphQLDescription("The whole note; an empty one deletes it")
        val text: String,
    )

    data class DuskreaderSavedPayload(
        val clientMutationId: String?,
        val saved: DuskreaderSavedData,
    )

    @RequireAuth
    @GraphQLDescription("Saves the user's note on a chapter")
    fun setDuskreaderChapterNote(
        @GraphQLIgnore userId: Int,
        input: SetDuskreaderChapterNoteInput,
    ): DuskreaderSavedPayload {
        MemoryRepository.setNote(userId, input.mangaId, input.chapterNumber, input.text)
        return DuskreaderSavedPayload(input.clientMutationId, DuskreaderSavedData.of(userId, input.mangaId))
    }

    data class AddDuskreaderChapterImageInput(
        val clientMutationId: String? = null,
        val mangaId: Int,
        val chapterNumber: Double,
        @GraphQLDescription("A JPEG, PNG, WebP, GIF or AVIF image of at most 30 MB")
        val image: UploadedFile,
        @GraphQLDescription("The page of the chapter it was taken from, counted from 0")
        val page: Int? = null,
        @GraphQLDescription("Where on that page it starts, relative to the page's height")
        val pageOffset: Double? = null,
    )

    data class AddDuskreaderChapterImagePayload(
        val clientMutationId: String?,
        val image: DuskreaderChapterImage,
        val saved: DuskreaderSavedData,
    )

    @RequireAuth
    @GraphQLDescription("Adds an image to a chapter")
    fun addDuskreaderChapterImage(
        @GraphQLIgnore userId: Int,
        input: AddDuskreaderChapterImageInput,
    ): AddDuskreaderChapterImagePayload {
        if (input.image.size() > ImageStore.MAX_BYTES) throw ImageTooLargeException()
        val bytes = input.image.content().use { it.readBytes() }
        val image = MemoryRepository.addImage(userId, input.mangaId, input.chapterNumber, bytes, input.page, input.pageOffset)
        return AddDuskreaderChapterImagePayload(
            input.clientMutationId,
            DuskreaderChapterImage.of(image),
            DuskreaderSavedData.of(userId, input.mangaId),
        )
    }

    data class SetDuskreaderImageEditInput(
        val clientMutationId: String? = null,
        val id: Int,
        val cropLeft: Double,
        val cropTop: Double,
        val cropRight: Double,
        val cropBottom: Double,
        val isFlipped: Boolean,
    )

    @RequireAuth
    @GraphQLDescription("Sets the part of an image to show and whether it is flipped; the file stays as it is")
    fun setDuskreaderImageEdit(
        @GraphQLIgnore userId: Int,
        input: SetDuskreaderImageEditInput,
    ): DuskreaderSavedPayload {
        val crop = ImageCrop(input.cropLeft, input.cropTop, input.cropRight, input.cropBottom)
        val image =
            MemoryRepository.setImageEdit(userId, input.id, crop, input.isFlipped)
                ?: throw IllegalArgumentException("There is no image ${input.id}")
        return DuskreaderSavedPayload(input.clientMutationId, DuskreaderSavedData.of(userId, image.mangaId))
    }

    data class DeleteDuskreaderChapterImageInput(
        val clientMutationId: String? = null,
        val id: Int,
    )

    @RequireAuth
    @GraphQLDescription("Deletes an image, and its file once no other image uses it")
    fun deleteDuskreaderChapterImage(
        @GraphQLIgnore userId: Int,
        input: DeleteDuskreaderChapterImageInput,
    ): DuskreaderSavedPayload {
        val mangaId =
            MemoryRepository.deleteImage(userId, input.id)
                ?: throw IllegalArgumentException("There is no image ${input.id}")
        return DuskreaderSavedPayload(input.clientMutationId, DuskreaderSavedData.of(userId, mangaId))
    }
}
