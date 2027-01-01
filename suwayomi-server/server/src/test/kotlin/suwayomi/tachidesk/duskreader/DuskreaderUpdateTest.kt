/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

import com.expediagroup.graphql.server.types.GraphQLResponse
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeAll
import org.junit.jupiter.api.BeforeEach
import suwayomi.tachidesk.duskreader.FakeReleaseServer.FakeRelease
import suwayomi.tachidesk.duskreader.update.DuskreaderUpdates
import suwayomi.tachidesk.duskreader.update.GitHubReleaseClient
import suwayomi.tachidesk.duskreader.update.InstallEnvironment
import suwayomi.tachidesk.duskreader.update.UpdateConfig
import suwayomi.tachidesk.duskreader.update.UpdateManager
import suwayomi.tachidesk.duskreader.update.UpdateSettingsStore
import suwayomi.tachidesk.server.user.UserPermission
import suwayomi.tachidesk.server.user.UserType
import suwayomi.tachidesk.test.GraphQLTest
import java.io.File
import java.nio.file.Files
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

private class InMemoryUpdateSettings : UpdateSettingsStore {
    override var autoCheck = true
    override var skippedVersion: String? = null
    override var lastCheckAt = 0L
    override var lastReleasesJson: String? = null
}

/**
 * Updating from inside the app, end to end through GraphQL, against a fake release server in the test JVM with
 * made-up releases and tiny fake packages. Nothing contacts GitHub, and nothing is ever started: the launcher only
 * records the command it would run.
 */
class DuskreaderUpdateTest : GraphQLTest() {
    private val server = FakeReleaseServer()
    private lateinit var root: File
    private lateinit var dataDir: File
    private lateinit var appDir: File
    private lateinit var settings: InMemoryUpdateSettings
    private lateinit var scope: CoroutineScope
    private val launched = CopyOnWriteArrayList<List<String>>()
    private val launchedIn = CopyOnWriteArrayList<File>()
    private val exits = AtomicInteger()
    private var environment = InstallEnvironment(isWindows = false, appDir = null, runningJar = null, port = 4590)

    private val stagingDir get() = File(dataDir, "duskreader/update")

    @BeforeEach
    fun setUp() {
        root = Files.createTempDirectory("duskreader-update").toFile()
        dataDir = File(root, "data").apply { mkdirs() }
        appDir = File(root, "DuskreaderPC").apply { mkdirs() }
        // made-up user data that an update must never touch
        File(dataDir, "database.mv.db").writeText("made-up library")
        File(dataDir, "duskreader/images").mkdirs()
        File(dataDir, "duskreader/images/one.png").writeText("made-up image")
        settings = InMemoryUpdateSettings()
        launched.clear()
        launchedIn.clear()
        exits.set(0)
        environment = InstallEnvironment(isWindows = false, appDir = null, runningJar = null, port = 4590)
        newManager()
    }

    private fun newManager(): UpdateManager {
        scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
        val manager =
            UpdateManager(
                source = GitHubReleaseClient(releasesUrl = { server.baseUrl + server.releasesPath }),
                settings = settings,
                stagingDir = { stagingDir },
                dataDir = { dataDir },
                installEnvironment = { environment },
                launcher = { command, workingDir ->
                    launched += command
                    launchedIn += workingDir
                },
                exit = { exits.incrementAndGet() },
                currentVersion = "0.1.0",
                baseUrlIsDefault = { false },
                scope = scope,
            )
        DuskreaderUpdates.testManager = manager
        return manager
    }

    @AfterEach
    fun cleanUp() {
        scope.cancel()
        DuskreaderUpdates.testManager = null
        server.requests.clear()
        root.deleteRecursively()
    }

    @BeforeAll
    fun neverGitHub() {
        // even the server's own manager, should anything reach it, asks a closed local port and never GitHub
        System.setProperty(UpdateConfig.BASE_URL_PROPERTY, "http://127.0.0.1:1")
    }

    @AfterAll
    fun stopServer() {
        server.close()
        System.clearProperty(UpdateConfig.BASE_URL_PROPERTY)
    }

    private val statusFields =
        """
        canUpdate currentVersion autoCheck state problem lastCheckedAt retryAt skippedVersion installBlockedBy
        downloadVersion downloadedBytes totalBytes releasesPage
        release { version name notes url assetName assetSize }
        newerReleases { version notes }
        lastInstall { fromVersion toVersion status message }
        """.trimIndent()

    private fun status(user: UserType = admin): Map<*, *> {
        val response = graphql("query { duskreaderUpdate { $statusFields } }", user = user)
        response.assertNoErrors()
        return response.dataPath("duskreaderUpdate") as Map<*, *>
    }

    private fun mutate(
        name: String,
        input: Map<String, Any?> = emptyMap(),
        user: UserType = admin,
    ): GraphQLResponse<*> {
        val inputType =
            when (name) {
                "downloadDuskreaderUpdate", "installDuskreaderUpdate" -> "DuskreaderUpdateVersionInput"
                else -> "${name.replaceFirstChar { it.uppercase() }}Input"
            }
        return graphql(
            "mutation(${'$'}input: $inputType!) { $name(input: ${'$'}input) { update { $statusFields } } }",
            mapOf("input" to input),
            user = user,
        )
    }

    private fun check(): Map<*, *> {
        val response = mutate("checkDuskreaderUpdate")
        response.assertNoErrors()
        return response.dataPath("checkDuskreaderUpdate", "update") as Map<*, *>
    }

    private fun waitForState(
        vararg states: String,
        timeoutMs: Long = 10_000,
    ): Map<*, *> {
        val start = System.currentTimeMillis()
        while (System.currentTimeMillis() - start < timeoutMs) {
            val status = status()
            if (status["state"] in states) return status
            Thread.sleep(50)
        }
        error("The state never became ${states.toList()}: ${status()}")
    }

    private fun serveNormal(vararg extra: FakeRelease) {
        server.serve(
            listOf(
                FakeRelease("v0.1.0"),
                FakeRelease("v0.2.0", notes = "## What's new\n- Made-up bookmarks change"),
                FakeRelease("v0.3.0", notes = "## What's new\n- Made-up update change"),
                FakeRelease("v0.4.0", draft = true),
                FakeRelease("v0.5.0-beta.1", prerelease = true),
            ) + extra,
        )
    }

    private fun userDataFingerprint(): Map<String, String> =
        dataDir
            .walkTopDown()
            .filter { it.isFile && !it.startsWith(stagingDir) }
            .associate { it.relativeTo(dataDir).path to it.readText() }

    private fun makePackagedApp() {
        File(appDir, "Duskreader-PC-Server.jar").writeText("made-up running jar")
        File(appDir, "Start-DuskreaderPC.ps1").writeText("# made-up")
        environment =
            InstallEnvironment(isWindows = true, appDir = appDir, runningJar = File(appDir, "Duskreader-PC-Server.jar"), port = 4590)
    }

    @Test
    fun findsTheNewestReleaseAndWhatIsNewSinceThisVersion() {
        serveNormal()
        assertEquals("IDLE", status()["state"])
        val status = check()
        assertEquals("AVAILABLE", status["state"])
        assertEquals("0.1.0", status["currentVersion"])
        assertEquals("0.3.0", status.path("release", "version"))
        assertEquals("DuskreaderPC-windows-0.3.0.zip", status.path("release", "assetName"))
        assertEquals("https://github.com/duskreader/duskreader-pc/releases/tag/v0.3.0", status.path("release", "url"))
        // drafts and pre-releases are left out; both newer releases' notes are there, newest first
        assertEquals(listOf("0.3.0", "0.2.0"), (status["newerReleases"] as List<*>).map { it.path("version") })
        assertNull(status["problem"])
        // checking downloads nothing
        assertEquals(listOf(server.releasesPath), server.requests.toList())
    }

    @Test
    fun upToDateWhenNothingIsNewer() {
        server.serve(listOf(FakeRelease("v0.0.9"), FakeRelease("v0.1.0")))
        val status = check()
        assertEquals("UP_TO_DATE", status["state"])
        assertNull(status["release"])
    }

    @Test
    fun manualChecksWithinAMinuteAnswerFromTheLastCheck() {
        serveNormal()
        check()
        check()
        assertEquals(1, server.requests.count { it == server.releasesPath })
    }

    @Test
    fun offlineAndRateLimitedKeepWhatWasKnown() {
        server.routes[server.releasesPath] = { FakeReleaseServer.Reply(500, "{}".toByteArray()) }
        var status = check()
        assertEquals("IDLE", status["state"])
        assertEquals("OFFLINE", status["problem"])

        val resetAt = System.currentTimeMillis() / 1000 + 600
        server.routes[server.releasesPath] = {
            FakeReleaseServer.Reply(
                403,
                """{"message":"API rate limit exceeded"}""".toByteArray(),
                headers = mapOf("X-RateLimit-Remaining" to "0", "X-RateLimit-Reset" to resetAt.toString()),
            )
        }
        status = check()
        assertEquals("RATE_LIMITED", status["problem"])
        assertEquals((resetAt * 1000).toString(), status["retryAt"])
        // while limited, another check asks nobody
        val before = server.requests.size
        check()
        assertEquals(before, server.requests.size)
    }

    @Test
    fun downloadsOnlyOnTheClickChecksTheSha256AndKeepsUserData() {
        serveNormal()
        val userData = userDataFingerprint()
        check()
        assertEquals(emptyList(), server.downloads())
        mutate("downloadDuskreaderUpdate", mapOf("version" to "0.3.0")).assertNoErrors()
        val status = waitForState("READY", "FAILED")
        assertEquals("READY", status["state"], "problem: ${status["problem"]}")
        assertEquals("0.3.0", status["downloadVersion"])
        assertEquals(
            listOf("/download/v0.3.0/SHA256SUMS.txt", "/download/v0.3.0/DuskreaderPC-windows-0.3.0.zip"),
            server.downloads(),
        )
        assertTrue(File(stagingDir, "download/DuskreaderPC-windows-0.3.0.zip").isFile)
        assertTrue(File(stagingDir, "download/0.3.0/DuskreaderPC/Duskreader-PC-Server.jar").isFile)
        assertEquals(userData, userDataFingerprint(), "the data folder outside the update folder changed")
        // downloading installs nothing
        assertEquals(emptyList(), launched.toList())
        assertEquals(0, exits.get())
    }

    @Test
    fun onlyTheNewestVersionCanBeDownloaded() {
        serveNormal()
        check()
        mutate("downloadDuskreaderUpdate", mapOf("version" to "0.2.0")).assertHasError()
        assertEquals(emptyList(), server.downloads())
    }

    @Test
    fun aWrongChecksumIsRefusedAndTheFileDeleted() {
        server.serve(listOf(FakeRelease("v0.3.0", wrongSum = true)))
        check()
        mutate("downloadDuskreaderUpdate", mapOf("version" to "0.3.0")).assertNoErrors()
        val status = waitForState("READY", "FAILED")
        assertEquals("FAILED", status["state"])
        assertEquals("CHECKSUM_MISMATCH", status["problem"])
        assertFalse(File(stagingDir, "download").exists())
        // a failed download can be tried again
        assertEquals("0.3.0", status.path("release", "version"))
    }

    @Test
    fun aReleaseWithoutAChecksumFileOrWindowsZipCantBeDownloaded() {
        server.serve(listOf(FakeRelease("v0.3.0", withChecksum = false)))
        var status = check()
        assertEquals("AVAILABLE", status["state"])
        assertEquals("NO_CHECKSUM", status["problem"])
        mutate("downloadDuskreaderUpdate", mapOf("version" to "0.3.0")).assertHasError()

        settings.lastCheckAt = 0
        server.serve(listOf(FakeRelease("v0.3.1", withPackage = false)))
        status = check()
        assertEquals("NO_WINDOWS_FILE", status["problem"])
        assertEquals(emptyList(), server.downloads())
    }

    @Test
    fun aZipWithFilesOutsideItsFolderIsRefused() {
        server.serve(listOf(FakeRelease("v0.3.0", extraEntries = mapOf("../escaped.txt" to "made up"))))
        check()
        mutate("downloadDuskreaderUpdate", mapOf("version" to "0.3.0")).assertNoErrors()
        val status = waitForState("READY", "FAILED")
        assertEquals("BAD_PACKAGE", status["problem"])
        assertFalse(File(stagingDir, "escaped.txt").exists())
        assertFalse(File(stagingDir, "download/escaped.txt").exists())
    }

    @Test
    fun aPackageOfAnotherVersionOrWithoutTheServerIsRefused() {
        server.serve(listOf(FakeRelease("v0.3.0", packageVersion = "0.2.9")))
        check()
        mutate("downloadDuskreaderUpdate", mapOf("version" to "0.3.0")).assertNoErrors()
        assertEquals("BAD_PACKAGE", waitForState("READY", "FAILED")["problem"])

        server.serve(listOf(FakeRelease("v0.3.0", leaveOut = setOf("Duskreader-PC-Server.jar"))))
        mutate("downloadDuskreaderUpdate", mapOf("version" to "0.3.0")).assertNoErrors()
        assertEquals("BAD_PACKAGE", waitForState("READY", "FAILED")["problem"])
    }

    @Test
    fun installHandsOverToTheUpdaterOnlyOnTheSecondClick() {
        serveNormal()
        makePackagedApp()
        val userData = userDataFingerprint()
        check()
        mutate("downloadDuskreaderUpdate", mapOf("version" to "0.3.0")).assertNoErrors()
        assertEquals("READY", waitForState("READY", "FAILED")["state"])
        assertNull(status()["installBlockedBy"])
        assertEquals(emptyList(), launched.toList())

        mutate("installDuskreaderUpdate", mapOf("version" to "0.3.0")).assertNoErrors()
        assertEquals("INSTALLING", status()["state"])
        val command = launched.single()

        fun argument(name: String) = command[command.indexOf(name) + 1]
        assertEquals("powershell.exe", command.first())
        assertEquals(File(stagingDir, "Update-DuskreaderPC.ps1").absolutePath, argument("-File"))
        assertTrue(File(stagingDir, "Update-DuskreaderPC.ps1").isFile, "the updater is run from the update folder")
        assertEquals(appDir.canonicalPath, argument("-AppDir"))
        assertEquals(File(stagingDir, "download/0.3.0/DuskreaderPC").canonicalPath, argument("-NewAppDir"))
        assertEquals(dataDir.canonicalPath, argument("-DataDir"))
        assertEquals("0.3.0", argument("-ToVersion"))
        assertEquals("0.1.0", argument("-FromVersion"))
        assertEquals(stagingDir, launchedIn.single(), "the updater must not start inside the app folder")
        assertEquals(ProcessHandle.current().pid().toString(), argument("-ServerPid"))
        // the server stops a moment later so the updater can replace the app folder
        val start = System.currentTimeMillis()
        while (exits.get() == 0 && System.currentTimeMillis() - start < 5_000) Thread.sleep(50)
        assertEquals(1, exits.get())
        assertEquals(userData, userDataFingerprint())
    }

    @Test
    fun installIsRefusedWhenThisCopyCantReplaceItself() {
        serveNormal()
        check()
        mutate("downloadDuskreaderUpdate", mapOf("version" to "0.3.0")).assertNoErrors()
        waitForState("READY")

        // not Windows (as in this test run)
        assertEquals("NOT_WINDOWS", status()["installBlockedBy"])
        mutate("installDuskreaderUpdate", mapOf("version" to "0.3.0")).assertHasError()

        // Windows, but not started from a package by its start script
        environment = InstallEnvironment(isWindows = true, appDir = null, runningJar = null, port = 4590)
        assertEquals("NOT_PACKAGED", status()["installBlockedBy"])
        makePackagedApp()
        environment = environment.copy(runningJar = File(root, "somewhere-else.jar").apply { writeText("x") })
        assertEquals("NOT_PACKAGED", status()["installBlockedBy"])

        // the data folder inside the app folder would be lost with it
        makePackagedApp()
        val nestedData = File(appDir, "data").apply { mkdirs() }
        dataDir.copyRecursively(nestedData)
        dataDir = nestedData
        assertEquals("DATA_INSIDE_APP_FOLDER", status()["installBlockedBy"])
        mutate("installDuskreaderUpdate", mapOf("version" to "0.3.0")).assertHasError()

        assertEquals(emptyList(), launched.toList())
        assertEquals(0, exits.get())
    }

    @Test
    fun onlyAdminsSeeReleasesAndUpdate() {
        serveNormal()
        check()
        val settingsManager = UserType.User(createTestUser("update-reader-${System.nanoTime()}"), listOf(UserPermission.MANAGE_SETTINGS))
        val status = status(settingsManager)
        assertEquals(false, status["canUpdate"])
        assertEquals("0.1.0", status["currentVersion"])
        assertNull(status["release"])
        assertEquals(emptyList<Any>(), status["newerReleases"])
        mutate("checkDuskreaderUpdate", user = settingsManager).assertHasError()
        mutate("downloadDuskreaderUpdate", mapOf("version" to "0.3.0"), user = settingsManager).assertHasError()
        mutate("installDuskreaderUpdate", mapOf("version" to "0.3.0"), user = settingsManager).assertHasError()
        mutate("setDuskreaderUpdateSettings", mapOf("autoCheck" to false), user = settingsManager).assertHasError()
        assertEquals(emptyList(), server.downloads())
        assertTrue(settings.autoCheck)
    }

    @Test
    fun theAutomaticCheckIsOnByDefaultCanBeTurnedOffAndVersionsSkipped() {
        assertEquals(true, status()["autoCheck"])
        mutate("setDuskreaderUpdateSettings", mapOf("autoCheck" to false)).assertNoErrors()
        assertEquals(false, status()["autoCheck"])
        mutate("setDuskreaderUpdateSettings", mapOf("skippedVersion" to "v0.3.0")).assertNoErrors()
        assertEquals("0.3.0", status()["skippedVersion"])
        mutate("setDuskreaderUpdateSettings", mapOf("skippedVersion" to "not a version")).assertNoErrors()
        assertNull(status()["skippedVersion"])
    }

    @Test
    fun theAutomaticCheckOnlyChecks() {
        serveNormal()
        runBlocking { DuskreaderUpdates.manager.checkForUpdates(manual = false) }
        assertEquals("AVAILABLE", status()["state"])
        assertEquals(emptyList(), server.downloads())
        assertEquals(emptyList(), launched.toList())
    }

    @Test
    fun aRestartRemembersTheCheckTheDownloadAndWhatTheUpdaterSaid() {
        serveNormal()
        check()
        mutate("downloadDuskreaderUpdate", mapOf("version" to "0.3.0")).assertNoErrors()
        waitForState("READY")

        // a restart (no new check): the release and the checked download are still there
        scope.cancel()
        newManager()
        var status = status()
        assertEquals("READY", status["state"])
        assertEquals("0.3.0", status["downloadVersion"])
        assertEquals("0.3.0", status.path("release", "version"))

        // the updater ran and wrote its result: it shows, and the download is cleared away
        File(stagingDir, "result.json").writeText(
            """{"from":"0.1.0","to":"0.3.0","status":"rolled-back","message":"Made-up failure","finishedAt":"2026-12-31T10:00:00Z"}""",
        )
        scope.cancel()
        newManager()
        status = status()
        assertEquals("AVAILABLE", status["state"])
        assertEquals("rolled-back", status.path("lastInstall", "status"))
        assertEquals("Made-up failure", status.path("lastInstall", "message"))
        assertFalse(File(stagingDir, "download").exists())
        assertFalse(File(stagingDir, "result.json").exists())
        assertTrue(File(stagingDir, "last-result.json").isFile)

        // and a later restart doesn't clear a new download because of that old result
        mutate("downloadDuskreaderUpdate", mapOf("version" to "0.3.0")).assertNoErrors()
        waitForState("READY")
        scope.cancel()
        newManager()
        assertEquals("READY", status()["state"])
    }
}
