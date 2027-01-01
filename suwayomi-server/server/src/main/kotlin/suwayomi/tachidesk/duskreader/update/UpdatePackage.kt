/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.update

import java.io.File
import java.security.MessageDigest
import java.util.zip.ZipInputStream

/** The downloaded zip isn't a Duskreader for PC package of the expected version. */
class BadPackageException(
    message: String,
) : Exception(message)

/** Why this copy of the app can't replace itself. It can still check for updates and show what's new. */
enum class DuskreaderInstallBlock {
    /** The updater is a PowerShell script; other systems update by hand for now. */
    NOT_WINDOWS,

    /** Not started from a Duskreader for PC folder by Start-DuskreaderPC.ps1 (for example from source). */
    NOT_PACKAGED,

    /** The data folder is inside the app folder, so replacing the app folder would lose the library. */
    DATA_INSIDE_APP_FOLDER,
}

object UpdatePackage {
    /** Far more than a package needs (about 150 MB now), but a limit all the same. */
    const val MAX_DOWNLOAD_BYTES = 600L * 1024 * 1024
    const val MAX_EXTRACTED_BYTES = 1_500L * 1024 * 1024
    const val MAX_ENTRIES = 20_000

    fun sha256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(64 * 1024)
            while (true) {
                val count = input.read(buffer)
                if (count < 0) break
                digest.update(buffer, 0, count)
            }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }

    /**
     * Extracts [zip] into [target] (emptied first). Every entry must stay inside [target], and the entries and their
     * sizes are limited, so a broken or hostile zip can't write elsewhere or fill the disk.
     */
    fun extract(
        zip: File,
        target: File,
        maxBytes: Long = MAX_EXTRACTED_BYTES,
        maxEntries: Int = MAX_ENTRIES,
    ) {
        target.deleteRecursively()
        target.mkdirs()
        val root = target.canonicalFile.toPath()
        var total = 0L
        var entries = 0
        ZipInputStream(zip.inputStream().buffered()).use { input ->
            while (true) {
                val entry = input.nextEntry ?: break
                entries += 1
                if (entries > maxEntries) throw BadPackageException("The zip has too many files")
                if (!UpdateLogic.isSafeEntryName(entry.name)) throw BadPackageException("The zip has a file outside its folder")
                val file = File(target, entry.name.replace('\\', '/'))
                if (!file.canonicalFile.toPath().startsWith(root)) {
                    throw BadPackageException("The zip has a file outside its folder")
                }
                if (entry.isDirectory) {
                    file.mkdirs()
                    continue
                }
                file.parentFile.mkdirs()
                file.outputStream().use { output ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        val count = input.read(buffer)
                        if (count < 0) break
                        total += count
                        if (total > maxBytes) throw BadPackageException("The zip unpacks to more than expected")
                        output.write(buffer, 0, count)
                    }
                }
            }
        }
        if (entries == 0) throw BadPackageException("The zip is empty or not a zip")
    }

    /**
     * Checks that [extracted] holds one DuskreaderPC folder with the server, the web interface, the scripts and a
     * version file naming [expectedVersion], and returns that folder.
     */
    fun validate(
        extracted: File,
        expectedVersion: String,
    ): File {
        val app = File(extracted, UpdateLogic.PACKAGE_FOLDER)
        val required =
            listOf(
                UpdateConfig.SERVER_JAR_NAME,
                UpdateConfig.START_SCRIPT_NAME,
                UpdateConfig.UPDATER_SCRIPT_NAME,
                UpdateConfig.VERSION_FILE_NAME,
                "webUI/index.html",
            )
        val missing = required.filterNot { File(app, it).isFile }
        if (missing.isNotEmpty()) {
            throw BadPackageException("The package is missing ${missing.joinToString(", ")}")
        }
        val version = File(app, UpdateConfig.VERSION_FILE_NAME).readText().trim()
        if (UpdateLogic.compare(version, expectedVersion) != 0) {
            throw BadPackageException("The package says it is version ${version.take(40)}, not $expectedVersion")
        }
        return app
    }

    /** Why this copy can't replace itself, or null when it can. */
    fun installBlock(
        isWindows: Boolean,
        appDir: File?,
        runningJar: File?,
        dataDir: File,
    ): DuskreaderInstallBlock? {
        if (!isWindows) return DuskreaderInstallBlock.NOT_WINDOWS
        if (appDir == null || runningJar == null) return DuskreaderInstallBlock.NOT_PACKAGED
        val app = appDir.canonicalFile
        val hasPackageFiles =
            File(app, UpdateConfig.SERVER_JAR_NAME).isFile && File(app, UpdateConfig.START_SCRIPT_NAME).isFile
        // the running jar must be the package's own, so a start with another jar can't replace some other folder
        if (!hasPackageFiles || runningJar.canonicalFile != File(app, UpdateConfig.SERVER_JAR_NAME).canonicalFile) {
            return DuskreaderInstallBlock.NOT_PACKAGED
        }
        if (dataDir.canonicalFile.toPath().startsWith(app.toPath())) return DuskreaderInstallBlock.DATA_INSIDE_APP_FOLDER
        return null
    }
}
