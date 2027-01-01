/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.graphql

import com.expediagroup.graphql.generator.annotations.GraphQLDescription
import suwayomi.tachidesk.duskreader.update.DuskreaderInstallBlock
import suwayomi.tachidesk.duskreader.update.DuskreaderUpdateProblem
import suwayomi.tachidesk.duskreader.update.DuskreaderUpdateState
import suwayomi.tachidesk.duskreader.update.GitHubRelease
import suwayomi.tachidesk.duskreader.update.InstallResult
import suwayomi.tachidesk.duskreader.update.UpdateConfig
import suwayomi.tachidesk.duskreader.update.UpdateLogic
import suwayomi.tachidesk.duskreader.update.UpdateManager
import suwayomi.tachidesk.server.user.ForbiddenException
import suwayomi.tachidesk.server.user.UserRole

data class DuskreaderRelease(
    val version: String,
    val name: String,
    @GraphQLDescription("The release notes, in GitHub's Markdown; the web interface shows them as plain text blocks")
    val notes: String,
    @GraphQLDescription("The release's page on GitHub")
    val url: String,
    val publishedAt: String?,
    val assetName: String?,
    val assetSize: Long?,
) {
    companion object {
        fun of(release: GitHubRelease): DuskreaderRelease {
            val zip = UpdateLogic.pickAssets(release).zip
            return DuskreaderRelease(
                version = UpdateLogic.stripV(release.tagName),
                name = release.name?.takeIf { it.isNotBlank() } ?: release.tagName,
                notes = release.body.orEmpty(),
                // only a GitHub page is offered as a link; anything else falls back to the releases page
                url = release.htmlUrl.takeIf { it.startsWith("https://github.com/") } ?: UpdateConfig.RELEASES_PAGE,
                publishedAt = release.publishedAt,
                assetName = zip?.name,
                assetSize = zip?.size,
            )
        }
    }
}

data class DuskreaderUpdateResult(
    val fromVersion: String,
    val toVersion: String,
    @GraphQLDescription("done, rolled-back or failed")
    val status: String,
    val message: String?,
    val finishedAt: String?,
) {
    companion object {
        fun of(result: InstallResult) =
            DuskreaderUpdateResult(
                fromVersion = result.from.take(40),
                toVersion = result.to.take(40),
                status = result.status.take(20),
                message = result.message?.take(500),
                finishedAt = result.finishedAt?.take(40),
            )
    }
}

data class DuskreaderUpdateStatus(
    @GraphQLDescription("Whether this user may update: only admins. Everything below is empty for others.")
    val canUpdate: Boolean,
    val currentVersion: String,
    @GraphQLDescription("Check once a day and tell admins. Never downloads or installs by itself.")
    val autoCheck: Boolean,
    val state: DuskreaderUpdateState,
    val problem: DuskreaderUpdateProblem?,
    val lastCheckedAt: Long?,
    @GraphQLDescription("While GitHub limits requests: when it allows more (ms since 1970)")
    val retryAt: Long?,
    @GraphQLDescription("The newest release newer than this one")
    val release: DuskreaderRelease?,
    @GraphQLDescription("Every release newer than this one, newest first, for what's new")
    val newerReleases: List<DuskreaderRelease>,
    val downloadVersion: String?,
    val downloadedBytes: Long,
    val totalBytes: Long?,
    @GraphQLDescription("Why this copy can't replace itself; it can still check and show what's new")
    val installBlockedBy: DuskreaderInstallBlock?,
    val skippedVersion: String?,
    val lastInstall: DuskreaderUpdateResult?,
    @GraphQLDescription("Where the releases can be downloaded by hand")
    val releasesPage: String,
) {
    companion object {
        fun of(
            manager: UpdateManager,
            role: List<UserRole>,
        ): DuskreaderUpdateStatus {
            val snapshot = manager.snapshot.value
            if (UserRole.ADMIN !in role) {
                return DuskreaderUpdateStatus(
                    canUpdate = false,
                    currentVersion = manager.currentVersion,
                    autoCheck = false,
                    state = DuskreaderUpdateState.IDLE,
                    problem = null,
                    lastCheckedAt = null,
                    retryAt = null,
                    release = null,
                    newerReleases = emptyList(),
                    downloadVersion = null,
                    downloadedBytes = 0,
                    totalBytes = null,
                    installBlockedBy = null,
                    skippedVersion = null,
                    lastInstall = null,
                    releasesPage = UpdateConfig.RELEASES_PAGE,
                )
            }
            val releases = snapshot.newerReleases.map { DuskreaderRelease.of(it) }
            return DuskreaderUpdateStatus(
                canUpdate = true,
                currentVersion = manager.currentVersion,
                autoCheck = manager.autoCheck,
                state = snapshot.state,
                problem = snapshot.problem,
                lastCheckedAt = snapshot.checkedAt,
                retryAt = snapshot.retryAt,
                release = releases.firstOrNull(),
                newerReleases = releases,
                downloadVersion = snapshot.downloadVersion,
                downloadedBytes = snapshot.downloadedBytes,
                totalBytes = snapshot.totalBytes,
                installBlockedBy = manager.installBlock(),
                skippedVersion = manager.skippedVersion,
                lastInstall = snapshot.lastInstall?.let { DuskreaderUpdateResult.of(it) },
                releasesPage = UpdateConfig.RELEASES_PAGE,
            )
        }
    }
}

/** Updating replaces the app: only admins may, whatever other permissions a user has. */
fun requireAdmin(role: List<UserRole>) {
    if (UserRole.ADMIN !in role) throw ForbiddenException()
}
