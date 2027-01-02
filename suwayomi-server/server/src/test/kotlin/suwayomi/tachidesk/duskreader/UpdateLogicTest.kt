/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

import org.junit.jupiter.api.assertThrows
import suwayomi.tachidesk.duskreader.update.AssetProblem
import suwayomi.tachidesk.duskreader.update.BadPackageException
import suwayomi.tachidesk.duskreader.update.DuskreaderInstallBlock
import suwayomi.tachidesk.duskreader.update.GitHubAsset
import suwayomi.tachidesk.duskreader.update.GitHubRelease
import suwayomi.tachidesk.duskreader.update.UpdateLogic
import suwayomi.tachidesk.duskreader.update.UpdatePackage
import java.io.File
import java.nio.file.Files
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The rules of updating, with made-up releases; the version cases are the Android app's plus suffixes. */
class UpdateLogicTest {
    @Test
    fun offersANewerVersion() {
        val cases =
            listOf(
                "1.1.0" to "v1.1.1",
                "1.1.0" to "v1.2.0",
                "1.9.0" to "v1.10.0",
                "1.9.9" to "v2.0.0",
                "1.2" to "v1.2.1",
                "0.2.0-beta.1" to "v0.2.0",
            )
        for ((current, latest) in cases) {
            assertTrue(UpdateLogic.isNewer(latest, current), "$latest after $current")
        }
    }

    @Test
    fun offersNothingForTheSameAnOlderOrNoVersion() {
        val cases =
            listOf(
                "1.2.0" to "v1.2.0",
                "1.2.0" to "v1.2",
                "1.2.0" to "v1.1.5",
                "2.0.0" to "v1.9.9",
                "1.10.0" to "v1.9.0",
                "0.2.0" to "v0.2.0-beta.1",
                "0.1.0" to "nightly",
            )
        for ((current, latest) in cases) {
            assertFalse(UpdateLogic.isNewer(latest, current), "$latest after $current")
        }
    }

    private fun release(
        tag: String,
        vararg names: String,
        draft: Boolean = false,
        prerelease: Boolean = false,
    ) = GitHubRelease(
        tagName = tag,
        draft = draft,
        prerelease = prerelease,
        assets = names.map { GitHubAsset(it, 10, "https://example.com/$it") },
    )

    @Test
    fun newerReleasesNewestFirstWithoutDraftsOrPreReleases() {
        val releases =
            listOf(
                release("v0.1.0"),
                release("v0.3.0", draft = true),
                release("v0.2.1"),
                release("v0.4.0-beta.1", prerelease = true),
                release("weekly"),
                release("v0.2.0"),
            )
        assertEquals(listOf("v0.2.1", "v0.2.0"), UpdateLogic.newerReleases(releases, "0.1.0").map { it.tagName })
    }

    @Test
    fun theZipAndChecksumFileAreFoundByTheirExactNames() {
        val pick = UpdateLogic.pickAssets(release("v0.2.0", "notes.txt", "DuskreaderPC-windows-0.2.0.zip", "SHA256SUMS.txt"))
        assertNull(pick.problem)
        assertEquals("DuskreaderPC-windows-0.2.0.zip", pick.zip?.name)
        assertEquals(
            AssetProblem.NO_WINDOWS_FILE,
            UpdateLogic.pickAssets(release("v0.2.0", "DuskreaderPC-windows-0.1.9.zip", "SHA256SUMS.txt")).problem,
        )
        assertEquals(AssetProblem.NO_CHECKSUM, UpdateLogic.pickAssets(release("v0.2.0", "DuskreaderPC-windows-0.2.0.zip")).problem)
    }

    @Test
    fun checksumFilesInSha256sumFormat() {
        val text = "${"AB".repeat(32)}  a.zip\r\n${"c".repeat(64)} *b.zip\nnot a line\n${"d".repeat(63)}  c.zip"
        val sums = UpdateLogic.parseSha256Sums(text)
        assertEquals(mapOf("a.zip" to "ab".repeat(32), "b.zip" to "c".repeat(64)), sums)
    }

    @Test
    fun onlyHttpsDownloadsUnlessTheOwnerPointedTheAppElsewhere() {
        assertTrue(UpdateLogic.isAllowedDownloadUrl("https://github.com/x.zip", baseUrlIsDefault = true))
        assertFalse(UpdateLogic.isAllowedDownloadUrl("http://github.com/x.zip", baseUrlIsDefault = true))
        assertFalse(UpdateLogic.isAllowedDownloadUrl("file:///C:/x.zip", baseUrlIsDefault = true))
        assertTrue(UpdateLogic.isAllowedDownloadUrl("http://127.0.0.1:4602/x.zip", baseUrlIsDefault = false))
    }

    @Test
    fun zipEntriesMustStayInTheirFolder() {
        assertTrue(UpdateLogic.isSafeEntryName("DuskreaderPC/webUI/index.html"))
        for (name in listOf("../x", "DuskreaderPC/../../x", "/etc/x", "C:/x", "DuskreaderPC\\..\\..\\x", "")) {
            assertFalse(UpdateLogic.isSafeEntryName(name), name)
        }
    }

    @Test
    fun aPackageIsExtractedAndCheckedOrRefused() {
        val dir = Files.createTempDirectory("duskreader-package").toFile()
        try {
            val zip = File(dir, "p.zip").apply { writeBytes(FakeReleaseServer.fakePackage("0.3.0")) }
            UpdatePackage.extract(zip, File(dir, "out"))
            assertEquals(File(dir, "out/DuskreaderPC"), UpdatePackage.validate(File(dir, "out"), "v0.3.0"))
            assertThrows<BadPackageException> { UpdatePackage.validate(File(dir, "out"), "0.3.1") }

            zip.writeBytes(FakeReleaseServer.fakePackage("0.3.0", extraEntries = mapOf("../../escaped.txt" to "x")))
            assertThrows<BadPackageException> { UpdatePackage.extract(zip, File(dir, "out")) }
            assertFalse(File(dir, "escaped.txt").exists())

            zip.writeBytes(FakeReleaseServer.fakePackage("0.3.0"))
            assertThrows<BadPackageException> { UpdatePackage.extract(zip, File(dir, "out"), maxBytes = 20) }

            zip.writeText("not a zip")
            assertThrows<BadPackageException> { UpdatePackage.extract(zip, File(dir, "out")) }
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test
    fun onlyAPackagedCopyOnWindowsWithItsDataElsewhereCanReplaceItself() {
        val dir = Files.createTempDirectory("duskreader-install").toFile()
        try {
            val app = File(dir, "DuskreaderPC").apply { mkdirs() }
            val jar = File(app, "Duskreader-PC-Server.jar").apply { writeText("x") }
            File(app, "Start-DuskreaderPC.ps1").writeText("x")
            val data = File(dir, "data").apply { mkdirs() }
            assertNull(UpdatePackage.installBlock(true, app, jar, data))
            assertEquals(DuskreaderInstallBlock.NOT_WINDOWS, UpdatePackage.installBlock(false, app, jar, data))
            assertEquals(DuskreaderInstallBlock.NOT_PACKAGED, UpdatePackage.installBlock(true, null, jar, data))
            assertEquals(DuskreaderInstallBlock.NOT_PACKAGED, UpdatePackage.installBlock(true, app, null, data))
            assertEquals(
                DuskreaderInstallBlock.NOT_PACKAGED,
                UpdatePackage.installBlock(true, app, File(dir, "other.jar").apply { writeText("x") }, data),
            )
            assertEquals(DuskreaderInstallBlock.DATA_INSIDE_APP_FOLDER, UpdatePackage.installBlock(true, app, jar, File(app, "data")))
            assertEquals(DuskreaderInstallBlock.DATA_INSIDE_APP_FOLDER, UpdatePackage.installBlock(true, app, jar, app))
            // a folder whose name only starts the same is not inside
            assertNull(UpdatePackage.installBlock(true, app, jar, File(dir, "DuskreaderPC-data")))
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test
    fun theUpdaterGetsItsOwnWindowAndQuotedPaths() {
        assertEquals(
            listOf("cmd.exe", "/c", "start", "\"Duskreader\"", "\"powershell.exe\"", "\"C:\\A & B\\update.ps1\""),
            UpdateLogic.inNewWindow(listOf("powershell.exe", "C:\\A & B\\update.ps1")),
        )
    }
}
