/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.graphql

// Feature 12, uploading the library and reading progress to PornhwaDB. Everything here leads to changes in the
// PornhwaDB library of the server's API key, so it needs the permission to manage the settings, like setting the key
// and rating (feature 9). Nothing is sent to PornhwaDB until the user starts finding the matches, which only reads,
// and nothing is changed there until they start the upload or turn on sending the chapters they read.

import com.expediagroup.graphql.generator.annotations.GraphQLDescription
import com.expediagroup.graphql.generator.annotations.GraphQLIgnore
import suwayomi.tachidesk.duskreader.PornhwaDbApiKeyStore
import suwayomi.tachidesk.duskreader.upload.PornhwaDbUploadChoice
import suwayomi.tachidesk.duskreader.upload.PornhwaDbUploadRepository
import suwayomi.tachidesk.duskreader.upload.PornhwaDbUploads
import suwayomi.tachidesk.graphql.directives.RequireAuth
import suwayomi.tachidesk.graphql.directives.RequirePermissions
import suwayomi.tachidesk.server.JavalinSetup.future
import suwayomi.tachidesk.server.user.UserPermission
import java.util.concurrent.CompletableFuture

class PornhwaDbUploadMutation {
    data class SetPornhwaDbUploadSettingsInput(
        val clientMutationId: String? = null,
        @GraphQLDescription("Send the latest chapter read to PornhwaDB after reading; left out keeps it")
        val sendReadChapters: Boolean? = null,
        @GraphQLDescription("Hide series added from here from the public profile; left out keeps it")
        val keepNewEntriesPrivate: Boolean? = null,
        @GraphQLDescription("The categories whose entries aren't uploaded; left out keeps them")
        val excludedCategoryIds: List<Int>? = null,
    )

    data class SetPornhwaDbUploadSettingsPayload(
        val clientMutationId: String?,
        val settings: PornhwaDbUploadSettingsPayload,
    )

    @RequireAuth
    @RequirePermissions(UserPermission.MANAGE_SETTINGS)
    @GraphQLDescription("Changes the user's upload settings")
    fun setPornhwaDbUploadSettings(
        @GraphQLIgnore userId: Int,
        input: SetPornhwaDbUploadSettingsInput,
    ): SetPornhwaDbUploadSettingsPayload {
        val stored = PornhwaDbUploadRepository.settings(userId)
        val settings =
            stored.copy(
                sendReadChapters = input.sendReadChapters ?: stored.sendReadChapters,
                keepNewEntriesPrivate = input.keepNewEntriesPrivate ?: stored.keepNewEntriesPrivate,
                excludedCategoryIds =
                    input.excludedCategoryIds
                        ?.filter { it >= 0 }
                        ?.take(MAX_CATEGORIES)
                        ?.toSet()
                        ?: stored.excludedCategoryIds,
            )
        PornhwaDbUploadRepository.saveSettings(userId, settings)
        val entries = PornhwaDbUploadRepository.startedEntries(userId)
        return SetPornhwaDbUploadSettingsPayload(
            clientMutationId = input.clientMutationId,
            settings =
                PornhwaDbUploadSettingsPayload.of(
                    canUpload = true,
                    hasApiKey = PornhwaDbApiKeyStore.hasKey(),
                    settings = settings,
                    entries = entries,
                    categories = PornhwaDbUploadRepository.categories(userId, entries, settings.excludedCategoryIds),
                ),
        )
    }

    data class PornhwaDbUploadInput(
        val clientMutationId: String? = null,
    )

    data class PornhwaDbUploadPayload(
        val clientMutationId: String?,
        @GraphQLDescription("Whether the request was taken; false when the upload wasn't in a state that allows it")
        val accepted: Boolean,
        val upload: PornhwaDbUploadStatePayload,
    )

    private fun payload(
        clientMutationId: String?,
        userId: Int,
        accepted: Boolean,
    ) = PornhwaDbUploadPayload(clientMutationId, accepted, PornhwaDbUploadStatePayload.of(PornhwaDbUploads.of(userId).state.value))

    @RequireAuth
    @RequirePermissions(UserPermission.MANAGE_SETTINGS)
    @GraphQLDescription(
        "Starts finding the PornhwaDB matches of the entries with read chapters in the chosen categories, in the " +
            "background. This reads the PornhwaDB library and sends the titles of entries that were never matched; " +
            "nothing is changed on PornhwaDB.",
    )
    fun startPornhwaDbUploadMatching(
        @GraphQLIgnore userId: Int,
        input: PornhwaDbUploadInput,
    ): PornhwaDbUploadPayload {
        val accepted = PornhwaDbUploads.of(userId).startFinding()
        return payload(input.clientMutationId, userId, accepted)
    }

    data class ChoosePornhwaDbUploadInput(
        val clientMutationId: String? = null,
        @GraphQLDescription("The series to choose for; left out chooses for all of them")
        val seriesId: Long? = null,
        val choice: PornhwaDbUploadChoice,
    )

    @RequireAuth
    @RequirePermissions(UserPermission.MANAGE_SETTINGS)
    @GraphQLDescription("Chooses what to send for a series, or for all. A choice with nothing to send becomes NONE.")
    fun choosePornhwaDbUpload(
        @GraphQLIgnore userId: Int,
        input: ChoosePornhwaDbUploadInput,
    ): PornhwaDbUploadPayload {
        PornhwaDbUploads.of(userId).choose(input.seriesId, input.choice)
        return payload(input.clientMutationId, userId, accepted = true)
    }

    data class MatchPornhwaDbUploadEntriesInput(
        val clientMutationId: String? = null,
        @GraphQLDescription("Entries of the list being reviewed, matched or not")
        val mangaIds: List<Int>,
        val seriesId: Long,
    )

    @RequireAuth
    @RequirePermissions(UserPermission.MANAGE_SETTINGS)
    @GraphQLDescription(
        "Matches entries of the list being reviewed with the series the user picked in \"Find series\", and works " +
            "out again what to send for it. The match is stored like one picked on the series page.",
    )
    fun matchPornhwaDbUploadEntries(
        @GraphQLIgnore userId: Int,
        input: MatchPornhwaDbUploadEntriesInput,
    ): CompletableFuture<PornhwaDbUploadPayload> =
        future {
            val accepted = PornhwaDbUploads.of(userId).match(input.mangaIds.take(MAX_ENTRIES), input.seriesId)
            payload(input.clientMutationId, userId, accepted)
        }

    @RequireAuth
    @RequirePermissions(UserPermission.MANAGE_SETTINGS)
    @GraphQLDescription("Starts sending what the user chose to their PornhwaDB library, in the background")
    fun startPornhwaDbUpload(
        @GraphQLIgnore userId: Int,
        input: PornhwaDbUploadInput,
    ): PornhwaDbUploadPayload {
        val accepted = PornhwaDbUploads.of(userId).startUpload()
        return payload(input.clientMutationId, userId, accepted)
    }

    @RequireAuth
    @RequirePermissions(UserPermission.MANAGE_SETTINGS)
    @GraphQLDescription("Stops finding the matches (back to the categories) or uploading (what was sent stays sent)")
    fun cancelPornhwaDbUpload(
        @GraphQLIgnore userId: Int,
        input: PornhwaDbUploadInput,
    ): CompletableFuture<PornhwaDbUploadPayload> =
        future {
            PornhwaDbUploads.of(userId).cancel()
            payload(input.clientMutationId, userId, accepted = true)
        }

    @RequireAuth
    @RequirePermissions(UserPermission.MANAGE_SETTINGS)
    @GraphQLDescription("Goes back to choosing the categories, stopping whatever runs")
    fun resetPornhwaDbUpload(
        @GraphQLIgnore userId: Int,
        input: PornhwaDbUploadInput,
    ): CompletableFuture<PornhwaDbUploadPayload> =
        future {
            PornhwaDbUploads.of(userId).reset()
            payload(input.clientMutationId, userId, accepted = true)
        }

    companion object {
        private const val MAX_CATEGORIES = 1000
        private const val MAX_ENTRIES = 1000
    }
}
