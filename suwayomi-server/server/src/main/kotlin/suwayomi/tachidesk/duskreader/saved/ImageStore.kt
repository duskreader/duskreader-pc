/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.saved

import suwayomi.tachidesk.duskreader.DuskreaderServerSettings
import suwayomi.tachidesk.server.ApplicationDirs
import uy.kohesive.injekt.injectLazy
import java.io.File
import java.nio.file.Files
import java.nio.file.LinkOption
import java.util.UUID

/** An image type the browser can show, found by the first bytes of the file rather than by its name. */
enum class ImageType(
    val extension: String,
    val mimeType: String,
) {
    JPEG("jpg", "image/jpeg"),
    PNG("png", "image/png"),
    WEBP("webp", "image/webp"),
    GIF("gif", "image/gif"),
    AVIF("avif", "image/avif"),
    ;

    companion object {
        fun of(bytes: ByteArray): ImageType? {
            fun at(
                offset: Int,
                text: String,
            ) = bytes.size >= offset + text.length && text.indices.all { bytes[offset + it] == text[it].code.toByte() }
            return when {
                bytes.size >= 3 && bytes[0] == 0xFF.toByte() && bytes[1] == 0xD8.toByte() && bytes[2] == 0xFF.toByte() -> JPEG
                bytes.size >= 8 && bytes[0] == 0x89.toByte() && at(1, "PNG\r\n") -> PNG
                at(0, "RIFF") && at(8, "WEBP") -> WEBP
                at(0, "GIF87a") || at(0, "GIF89a") -> GIF
                at(4, "ftypavif") || at(4, "ftypavis") -> AVIF
                else -> null
            }
        }

        fun ofFileName(name: String): ImageType? = entries.firstOrNull { name.endsWith(".${it.extension}", ignoreCase = true) }
    }
}

class ImageTooLargeException : IllegalArgumentException("The image is larger than ${ImageStore.MAX_BYTES / 1024 / 1024} MB")

class NotAnImageException : IllegalArgumentException("The file isn't a JPEG, PNG, WebP, GIF or AVIF image")

/** What the store makes of an image file named in a backup. */
enum class ExistingImageStatus {
    /** A JPEG, PNG, WebP, GIF or AVIF file of at most [ImageStore.MAX_BYTES] under a name the store accepts. */
    ACCEPTED,

    /** Nothing of that name in the images folders. */
    MISSING,

    /**
     * The name isn't one the store would give, or the file isn't an image it serves, is too large, or is a link that
     * leads out of the folder.
     */
    REFUSED,
}

/**
 * The files of the images users keep for chapters: in the folder chosen in the server settings (such as a copy of the
 * Android app's images folder, used as it is), or in the server's data folder without one. Only files with a name this
 * store would give, right inside one of its folders, are opened, so a name from a backup can't reach other files.
 */
object ImageStore {
    const val MAX_BYTES = 30 * 1024 * 1024

    /** Enough for every signature [ImageType.of] looks for. */
    private const val HEAD_BYTES = 16

    private val applicationDirs: ApplicationDirs by injectLazy()
    private val namePattern = Regex("[A-Za-z0-9][A-Za-z0-9._-]{0,150}")

    /** Set by tests; then only this folder is used. */
    var directoryOverride: File? = null

    /** The folder in the server's data folder, used when no other one is chosen. */
    val defaultDirectory: File
        get() = File(applicationDirs.dataRoot, "duskreader/images")

    /** Where new images go: the chosen folder, or the default one. */
    val directory: File
        get() = directoryOverride ?: DuskreaderServerSettings.imagesFolder() ?: defaultDirectory

    /**
     * Where images are looked for: the chosen folder first, then the ones chosen before it and the default one, so
     * images added while another folder was chosen still show. Files are never moved between them.
     */
    private val searchDirectories: List<File>
        get() =
            directoryOverride?.let { listOf(it) }
                ?: (listOf(directory) + DuskreaderServerSettings.earlierImagesFolders() + defaultDirectory)
                    .distinctBy { it.absolutePath }

    /** Checks the image and writes it under a new name, which it returns. */
    fun add(bytes: ByteArray): String {
        if (bytes.size > MAX_BYTES) throw ImageTooLargeException()
        val type = ImageType.of(bytes) ?: throw NotAnImageException()
        val dir = directory.apply { mkdirs() }
        val name = "${UUID.randomUUID()}.${type.extension}"
        val file = File(dir, name)
        try {
            file.writeBytes(bytes)
        } catch (e: Exception) {
            file.delete()
            throw e
        }
        return name
    }

    /**
     * The file of [name], or null when the name isn't one of ours or the file is gone. A link inside the folder that
     * leads elsewhere doesn't count, since its real parent is another folder (Java 21's canonicalFile doesn't follow
     * links on Windows).
     */
    fun file(name: String): File? {
        if (!namePattern.matches(name) || ".." in name) return null
        return searchDirectories.firstNotNullOfOrNull { dir ->
            File(dir, name).takeIf { it.isFile && it.toPath().toRealPath().parent == dir.toPath().toRealPath() }
        }
    }

    /**
     * Whether an image named in a backup can be used as it is: a name the store accepts, with an image extension, and
     * a file whose first bytes are of a type the store serves. The file is only read, never moved or changed.
     */
    fun existingImageStatus(name: String): ExistingImageStatus {
        if (!namePattern.matches(name) || ".." in name || ImageType.ofFileName(name) == null) {
            return ExistingImageStatus.REFUSED
        }
        val file =
            file(name) ?: run {
                // something under that name that file() doesn't open, such as a link that leads out of the folder
                val isThere = searchDirectories.any { Files.exists(File(it, name).toPath(), LinkOption.NOFOLLOW_LINKS) }
                return if (isThere) ExistingImageStatus.REFUSED else ExistingImageStatus.MISSING
            }
        if (file.length() > MAX_BYTES) return ExistingImageStatus.REFUSED
        val head =
            try {
                file.inputStream().use { it.readNBytes(HEAD_BYTES) }
            } catch (e: Exception) {
                return ExistingImageStatus.REFUSED
            }
        return if (ImageType.of(head) != null) ExistingImageStatus.ACCEPTED else ExistingImageStatus.REFUSED
    }

    fun delete(name: String) {
        file(name)?.delete()
    }
}
