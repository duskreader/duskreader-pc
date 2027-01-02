/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.update

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (eu.kanade.tachiyomi.ui.more.NewUpdateScreenModel, the update check in eu.kanade.tachiyomi.ui.main.MainActivity).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import io.github.oshai.kotlinlogging.KotlinLogging
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import suwayomi.tachidesk.server.ApplicationDirs
import suwayomi.tachidesk.server.serverConfig
import suwayomi.tachidesk.server.util.ExitCode
import suwayomi.tachidesk.server.util.shutdownApp
import uy.kohesive.injekt.injectLazy
import java.io.File
import java.io.IOException
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.seconds

enum class DuskreaderUpdateState {
    /** Never checked. */
    IDLE,
    CHECKING,
    UP_TO_DATE,

    /** A newer release exists; nothing is downloaded until an admin clicks Download. */
    AVAILABLE,
    DOWNLOADING,
    VERIFYING,

    /** Downloaded and checked; nothing is installed until an admin clicks Install and restart. */
    READY,

    /** Handed over to the updater script; the server stops in a moment. */
    INSTALLING,

    /** The download or the hand-over failed; see the problem. */
    FAILED,
}

enum class DuskreaderUpdateProblem {
    OFFLINE,
    RATE_LIMITED,
    NO_WINDOWS_FILE,
    NO_CHECKSUM,
    DOWNLOAD_FAILED,
    TOO_LARGE,
    CHECKSUM_MISMATCH,
    BAD_PACKAGE,
    INSTALL_FAILED,
}

/** What the updater script wrote when it finished (result.json in the update folder). */
@Serializable
data class InstallResult(
    val from: String = "",
    val to: String = "",
    /** "done", "rolled-back" or "failed" */
    val status: String = "",
    val message: String? = null,
    val finishedAt: String? = null,
)

/** Written next to a download once its checksum and contents were checked. */
@Serializable
data class ReadyMarker(
    val version: String,
    val sha256: String,
    val zipName: String,
)

data class InstallEnvironment(
    val isWindows: Boolean,
    val appDir: File?,
    val runningJar: File?,
    val port: Int,
)

data class UpdateSnapshot(
    val state: DuskreaderUpdateState = DuskreaderUpdateState.IDLE,
    val problem: DuskreaderUpdateProblem? = null,
    /** Releases newer than this one, newest first; their notes together say what's new. */
    val newerReleases: List<GitHubRelease> = emptyList(),
    val checkedAt: Long? = null,
    /** While GitHub limits requests: when it allows more (ms). */
    val retryAt: Long? = null,
    val downloadVersion: String? = null,
    val downloadedBytes: Long = 0,
    val totalBytes: Long? = null,
    val lastInstall: InstallResult? = null,
)

/** Starts the updater script. Replaced in tests, which never start anything. */
fun interface UpdaterLauncher {
    /** Starts [command] in [workingDir], which is never inside the app folder, so the folder isn't held open. */
    fun launch(
        command: List<String>,
        workingDir: File,
    )
}

/**
 * Checks for new versions of Duskreader for PC, downloads one when an admin asks, checks it, and hands it to the
 * updater script when an admin asks again. It never downloads or installs by itself: the automatic check only finds
 * out and tells admins. Everything it writes stays in the update folder inside the data folder
 * (`duskreader/update`); the updater script replaces only the app folder.
 */
class UpdateManager(
    private val source: ReleaseSource,
    private val settings: UpdateSettingsStore,
    private val stagingDir: () -> File,
    private val dataDir: () -> File,
    private val installEnvironment: () -> InstallEnvironment,
    private val launcher: UpdaterLauncher,
    private val exit: () -> Unit,
    val currentVersion: String,
    private val baseUrlIsDefault: () -> Boolean = UpdateConfig::isDefaultBaseUrl,
    private val now: () -> Long = System::currentTimeMillis,
    private val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.IO),
) {
    private val logger = KotlinLogging.logger {}
    private val json =
        Json {
            ignoreUnknownKeys = true
            coerceInputValues = true
        }
    private val checkMutex = Mutex()
    private val lock = Any()
    private var downloadJob: Job? = null
    private var scheduleJob: Job? = null

    private val state = MutableStateFlow(UpdateSnapshot())
    val snapshot: StateFlow<UpdateSnapshot> = state.asStateFlow()

    private val downloadDir get() = File(stagingDir(), "download")
    private val resultFile get() = File(stagingDir(), RESULT_FILE)
    private val lastResultFile get() = File(stagingDir(), LAST_RESULT_FILE)

    init {
        restore()
    }

    val autoCheck: Boolean get() = settings.autoCheck
    val skippedVersion: String? get() = settings.skippedVersion

    fun installBlock(): DuskreaderInstallBlock? {
        val environment = installEnvironment()
        return UpdatePackage.installBlock(environment.isWindows, environment.appDir, environment.runningJar, dataDir())
    }

    /** Starts the automatic check: 30 s after start-up, then whenever a day has passed since the last check. */
    fun start() {
        synchronized(lock) {
            if (scheduleJob != null) return
            scheduleJob =
                scope.launch {
                    delay(FIRST_CHECK_DELAY)
                    while (isActive) {
                        if (settings.autoCheck && now() - settings.lastCheckAt >= CHECK_INTERVAL.inWholeMilliseconds) {
                            try {
                                checkForUpdates(manual = false)
                            } catch (e: CancellationException) {
                                throw e
                            } catch (e: Exception) {
                                logger.warn(e) { "Automatic update check failed" }
                            }
                        }
                        delay(SCHEDULE_TICK)
                    }
                }
        }
    }

    fun setSettings(
        autoCheck: Boolean?,
        skippedVersion: String?,
    ) {
        autoCheck?.let { settings.autoCheck = it }
        skippedVersion?.let { version ->
            settings.skippedVersion = UpdateLogic.stripV(version).takeIf { it.isNotEmpty() && UpdateLogic.isVersion(it) }
        }
    }

    /**
     * Asks for the releases. A manual check within a minute of the last one, or while GitHub limits requests, answers
     * with what is known, so the button can't use up GitHub's 60 requests an hour.
     */
    suspend fun checkForUpdates(manual: Boolean): UpdateSnapshot = checkMutex.withLock { runCheck(manual) }

    private suspend fun runCheck(manual: Boolean): UpdateSnapshot {
        val before = state.value
        if (before.state in BUSY_STATES) return before
        before.retryAt?.let { if (now() < it) return before }
        if (manual && before.problem == null && before.checkedAt != null && now() - settings.lastCheckAt < MIN_MANUAL_INTERVAL) {
            return before
        }
        val fallback =
            when (before.state) {
                DuskreaderUpdateState.FAILED, DuskreaderUpdateState.CHECKING -> {
                    if (before.newerReleases.isEmpty()) DuskreaderUpdateState.IDLE else DuskreaderUpdateState.AVAILABLE
                }

                else -> {
                    before.state
                }
            }
        state.update { it.copy(state = DuskreaderUpdateState.CHECKING) }
        try {
            val newer =
                UpdateLogic
                    .newerReleases(source.releases(), currentVersion)
                    .take(MAX_KEPT_RELEASES)
                    .map { it.copy(body = it.body?.take(MAX_NOTES_LENGTH)) }
            settings.lastCheckAt = now()
            settings.lastReleasesJson = json.encodeToString(ListSerializer(GitHubRelease.serializer()), newer)
            val newest = newer.firstOrNull()
            val keepDownload =
                before.state == DuskreaderUpdateState.READY &&
                    newest != null &&
                    UpdateLogic.compare(newest.tagName, before.downloadVersion.orEmpty()) == 0
            if (!keepDownload) discardFiles()
            state.update {
                it.copy(
                    state =
                        when {
                            keepDownload -> DuskreaderUpdateState.READY
                            newest == null -> DuskreaderUpdateState.UP_TO_DATE
                            else -> DuskreaderUpdateState.AVAILABLE
                        },
                    problem = newest?.let { release -> assetProblem(release) },
                    newerReleases = newer,
                    checkedAt = now(),
                    retryAt = null,
                    downloadVersion = if (keepDownload) it.downloadVersion else null,
                    downloadedBytes = if (keepDownload) it.downloadedBytes else 0,
                )
            }
            if (newest != null && !manual) logger.info { "Duskreader for PC ${newest.tagName} is available" }
        } catch (e: ReleaseException.RateLimited) {
            settings.lastCheckAt = now()
            state.update { it.copy(state = fallback, problem = DuskreaderUpdateProblem.RATE_LIMITED, retryAt = e.retryAt) }
        } catch (e: ReleaseException) {
            logger.info { "Update check failed: ${e.message}" }
            state.update { it.copy(state = fallback, problem = DuskreaderUpdateProblem.OFFLINE) }
        }
        return state.value
    }

    /** Starts downloading [version], which must be the newest release. Returns at once; the status shows the progress. */
    fun startDownload(version: String) {
        synchronized(lock) {
            val current = state.value
            check(current.state == DuskreaderUpdateState.AVAILABLE || current.state == DuskreaderUpdateState.FAILED) {
                "Nothing to download now"
            }
            val release = current.newerReleases.firstOrNull() ?: error("No newer version is known")
            require(UpdateLogic.compare(release.tagName, version) == 0) { "$version is not the newest version" }
            val pick = UpdateLogic.pickAssets(release)
            check(pick.problem == null) { "This release can't be downloaded from the app" }
            state.update {
                it.copy(
                    state = DuskreaderUpdateState.DOWNLOADING,
                    problem = null,
                    downloadVersion = UpdateLogic.stripV(release.tagName),
                    downloadedBytes = 0,
                    totalBytes = pick.zip!!.size.takeIf { size -> size > 0 },
                )
            }
            downloadJob = scope.launch { download(UpdateLogic.stripV(release.tagName), pick.zip!!, pick.sums!!) }
        }
    }

    private suspend fun download(
        version: String,
        zip: GitHubAsset,
        sums: GitHubAsset,
    ) {
        val dir = downloadDir
        dir.deleteRecursively()
        dir.mkdirs()
        try {
            if (!isAllowed(zip.downloadUrl) || !isAllowed(sums.downloadUrl)) {
                throw BadPackageException("The release's download addresses aren't https")
            }
            if (zip.size > UpdatePackage.MAX_DOWNLOAD_BYTES) throw ReleaseException.TooLarge()
            val expected =
                UpdateLogic.parseSha256Sums(source.text(sums.downloadUrl, MAX_SUMS_BYTES))[zip.name]
                    ?: return fail(DuskreaderUpdateProblem.NO_CHECKSUM, "$CHECKSUM_NAME has no line for ${zip.name}")
            val part = File(dir, "${zip.name}.part")
            val actual =
                source.download(zip.downloadUrl, part, UpdatePackage.MAX_DOWNLOAD_BYTES) { downloaded, total ->
                    state.update { it.copy(downloadedBytes = downloaded, totalBytes = total ?: it.totalBytes) }
                }
            state.update { it.copy(state = DuskreaderUpdateState.VERIFYING) }
            if (actual != expected) {
                return fail(DuskreaderUpdateProblem.CHECKSUM_MISMATCH, "SHA-256 of ${zip.name} is $actual, expected $expected")
            }
            val zipFile = File(dir, zip.name)
            if (!part.renameTo(zipFile)) throw IOException("Could not rename the download")
            UpdatePackage.extract(zipFile, File(dir, version))
            UpdatePackage.validate(File(dir, version), version)
            File(dir, READY_MARKER).writeText(json.encodeToString(ReadyMarker.serializer(), ReadyMarker(version, actual, zip.name)))
            state.update { it.copy(state = DuskreaderUpdateState.READY, problem = null) }
            logger.info { "Duskreader for PC $version is downloaded and checked, waiting for an admin to install it" }
        } catch (e: CancellationException) {
            dir.deleteRecursively()
            throw e
        } catch (e: ReleaseException.TooLarge) {
            fail(DuskreaderUpdateProblem.TOO_LARGE, e.message)
        } catch (e: BadPackageException) {
            fail(DuskreaderUpdateProblem.BAD_PACKAGE, e.message)
        } catch (e: ReleaseException) {
            fail(DuskreaderUpdateProblem.DOWNLOAD_FAILED, e.message)
        } catch (e: IOException) {
            fail(DuskreaderUpdateProblem.DOWNLOAD_FAILED, e.message)
        }
    }

    private fun fail(
        problem: DuskreaderUpdateProblem,
        message: String?,
    ) {
        logger.warn { "Update download failed ($problem): $message" }
        downloadDir.deleteRecursively()
        state.update { it.copy(state = DuskreaderUpdateState.FAILED, problem = problem, downloadedBytes = 0) }
    }

    /** Deletes a download (the admin's "Discard", or a newer release replacing it). */
    fun discard() {
        synchronized(lock) {
            downloadJob?.cancel()
            downloadJob = null
            discardFiles()
            state.update {
                it.copy(
                    state = if (it.newerReleases.isEmpty()) DuskreaderUpdateState.UP_TO_DATE else DuskreaderUpdateState.AVAILABLE,
                    problem = it.newerReleases.firstOrNull()?.let { release -> assetProblem(release) },
                    downloadVersion = null,
                    downloadedBytes = 0,
                )
            }
        }
    }

    private fun discardFiles() {
        downloadDir.deleteRecursively()
        File(stagingDir(), UpdateConfig.UPDATER_SCRIPT_NAME).delete()
    }

    /**
     * Hands the checked download to the updater script and stops the server a moment later. The script waits for the
     * server to stop, replaces the app folder (never the data folder) and starts the app again.
     */
    fun install(version: String) {
        synchronized(lock) {
            val current = state.value
            check(current.state == DuskreaderUpdateState.READY) { "No checked download to install" }
            require(UpdateLogic.compare(current.downloadVersion.orEmpty(), version) == 0) { "$version isn't the downloaded version" }
            val environment = installEnvironment()
            val block = UpdatePackage.installBlock(environment.isWindows, environment.appDir, environment.runningJar, dataDir())
            check(block == null) { "This copy of the app can't update itself ($block)" }
            val cleanVersion = UpdateLogic.stripV(version)
            val marker = readMarker()
            val zip = marker?.let { File(downloadDir, it.zipName) }
            // checked again, in case the file changed since the download
            val unchanged = marker != null && marker.version == cleanVersion && zip != null && zip.isFile
            if (!unchanged || UpdatePackage.sha256(zip!!) != marker!!.sha256) {
                fail(DuskreaderUpdateProblem.CHECKSUM_MISMATCH, "The downloaded file changed since it was checked")
                return
            }
            val newApp =
                try {
                    UpdatePackage.validate(File(downloadDir, cleanVersion), cleanVersion)
                } catch (e: BadPackageException) {
                    fail(DuskreaderUpdateProblem.BAD_PACKAGE, e.message)
                    return
                }
            // run from the update folder, not from the folder it replaces
            val script = File(stagingDir(), UpdateConfig.UPDATER_SCRIPT_NAME)
            File(newApp, UpdateConfig.UPDATER_SCRIPT_NAME).copyTo(script, overwrite = true)
            resultFile.delete()
            val command =
                listOf(
                    "powershell.exe",
                    "-NoProfile",
                    "-ExecutionPolicy",
                    "Bypass",
                    "-File",
                    script.absolutePath,
                    "-ServerPid",
                    ProcessHandle.current().pid().toString(),
                    "-AppDir",
                    environment.appDir!!.canonicalFile.absolutePath,
                    "-NewAppDir",
                    newApp.canonicalFile.absolutePath,
                    "-DataDir",
                    dataDir().canonicalFile.absolutePath,
                    "-Port",
                    environment.port.toString(),
                    "-FromVersion",
                    currentVersion,
                    "-ToVersion",
                    cleanVersion,
                    "-ResultFile",
                    resultFile.absolutePath,
                    "-LogFile",
                    File(stagingDir(), "update.log").absolutePath,
                )
            try {
                launcher.launch(command, stagingDir())
            } catch (e: Exception) {
                logger.error(e) { "Could not start the updater" }
                state.update { it.copy(state = DuskreaderUpdateState.FAILED, problem = DuskreaderUpdateProblem.INSTALL_FAILED) }
                return
            }
            state.update { it.copy(state = DuskreaderUpdateState.INSTALLING, problem = null) }
            logger.info { "Handed Duskreader for PC $cleanVersion to the updater; stopping so it can replace the app folder" }
            // a moment for the answer to reach the browser before the server stops
            scope.launch {
                delay(EXIT_DELAY)
                exit()
            }
        }
    }

    private fun readMarker(): ReadyMarker? =
        try {
            File(downloadDir, READY_MARKER).takeIf { it.isFile }?.let { json.decodeFromString(ReadyMarker.serializer(), it.readText()) }
        } catch (e: Exception) {
            null
        }

    private fun readResult(file: File): InstallResult? =
        try {
            file
                .takeIf { it.isFile && it.length() < 64 * 1024 }
                // Windows PowerShell may start the file with a byte order mark
                ?.let { json.decodeFromString(InstallResult.serializer(), it.readText().removePrefix("\uFEFF")) }
        } catch (e: Exception) {
            null
        }

    /** What the last check found and what a download or an update left behind, after a restart. */
    private fun restore() {
        // the updater ran since the last install click: keep what it said, and clear what it left behind
        readResult(resultFile)?.let { result ->
            logger.info { "The updater finished: ${result.status} (${result.from} to ${result.to})" }
            discardFiles()
            stagingDir().mkdirs()
            resultFile.copyTo(lastResultFile, overwrite = true)
            resultFile.delete()
        }
        val stored =
            try {
                settings.lastReleasesJson?.let { json.decodeFromString(ListSerializer(GitHubRelease.serializer()), it) }.orEmpty()
            } catch (e: Exception) {
                emptyList()
            }
        val newer = UpdateLogic.newerReleases(stored, currentVersion)
        val newest = newer.firstOrNull()
        val marker = readMarker()
        val readyVersion =
            marker?.version?.takeIf { version ->
                newest != null &&
                    UpdateLogic.compare(newest.tagName, version) == 0 &&
                    runCatching { UpdatePackage.validate(File(downloadDir, version), version) }.isSuccess
            }
        if (readyVersion == null) discardFiles()
        state.value =
            UpdateSnapshot(
                state =
                    when {
                        readyVersion != null -> DuskreaderUpdateState.READY
                        settings.lastCheckAt == 0L -> DuskreaderUpdateState.IDLE
                        newest == null -> DuskreaderUpdateState.UP_TO_DATE
                        else -> DuskreaderUpdateState.AVAILABLE
                    },
                problem = newest?.let { assetProblem(it) },
                newerReleases = newer,
                checkedAt = settings.lastCheckAt.takeIf { it > 0 },
                downloadVersion = readyVersion,
                lastInstall = readResult(lastResultFile),
            )
    }

    private fun assetProblem(release: GitHubRelease): DuskreaderUpdateProblem? =
        when (UpdateLogic.pickAssets(release).problem) {
            AssetProblem.NO_WINDOWS_FILE -> DuskreaderUpdateProblem.NO_WINDOWS_FILE
            AssetProblem.NO_CHECKSUM -> DuskreaderUpdateProblem.NO_CHECKSUM
            null -> null
        }

    private fun isAllowed(url: String) = UpdateLogic.isAllowedDownloadUrl(url, baseUrlIsDefault())

    companion object {
        const val RESULT_FILE = "result.json"
        const val LAST_RESULT_FILE = "last-result.json"
        const val READY_MARKER = "ready.json"
        private const val CHECKSUM_NAME = UpdateLogic.CHECKSUM_ASSET_NAME
        private const val MAX_SUMS_BYTES = 64L * 1024
        private const val MAX_KEPT_RELEASES = 30
        private const val MAX_NOTES_LENGTH = 20_000
        private const val MIN_MANUAL_INTERVAL = 60_000L
        private val FIRST_CHECK_DELAY = 30.seconds
        val CHECK_INTERVAL = 24.hours
        private val SCHEDULE_TICK = 1.hours
        private val EXIT_DELAY = 2.seconds
        private val BUSY_STATES =
            setOf(
                DuskreaderUpdateState.CHECKING,
                DuskreaderUpdateState.DOWNLOADING,
                DuskreaderUpdateState.VERIFYING,
                DuskreaderUpdateState.INSTALLING,
            )
    }
}

/** The server's one update manager. Tests put in their own, with a fake release server and no launcher. */
object DuskreaderUpdates {
    private val applicationDirs: ApplicationDirs by injectLazy()

    private val default: UpdateManager by lazy {
        UpdateManager(
            source = GitHubReleaseClient(),
            settings = UpdatePreferences,
            stagingDir = { File(applicationDirs.dataRoot, "duskreader/update") },
            dataDir = { File(applicationDirs.dataRoot) },
            installEnvironment = {
                InstallEnvironment(UpdateConfig.isWindows(), UpdateConfig.appDir(), UpdateConfig.runningJar(), serverConfig.port.value)
            },
            // the updater shows its progress in the app's own console window, which stays open while it runs
            launcher = { command, workingDir -> ProcessBuilder(UpdateLogic.inNewWindow(command)).directory(workingDir).start() },
            exit = { shutdownApp(ExitCode.Success) },
            currentVersion = UpdateConfig.currentVersion,
        )
    }

    @Volatile
    var testManager: UpdateManager? = null

    val manager: UpdateManager get() = testManager ?: default

    /** Called once at start-up (ServerSetup), never in the tests. */
    fun start() {
        manager.start()
    }
}
