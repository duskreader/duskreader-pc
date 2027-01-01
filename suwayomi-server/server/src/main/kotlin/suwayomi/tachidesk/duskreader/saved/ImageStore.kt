/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.saved

import suwayomi.tachidesk.server.ApplicationDirs
import uy.kohesive.injekt.injectLazy
import java.io.File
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

/**
 * The files of the images users keep for chapters, in the server's data folder. Only files with a name this store
 * would give are opened, so a name from a backup can't reach other files.
 */
object ImageStore {
    const val MAX_BYTES = 30 * 1024 * 1024

    private val applicationDirs: ApplicationDirs by injectLazy()
    private val namePattern = Regex("[A-Za-z0-9][A-Za-z0-9._-]{0,150}")

    /** Set by tests. */
    var directoryOverride: File? = null

    val directory: File
        get() = directoryOverride ?: File(applicationDirs.dataRoot, "duskreader/images")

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

    /** The file of [name], or null when the name isn't one of ours or the file is gone. */
    fun file(name: String): File? {
        if (!namePattern.matches(name) || ".." in name) return null
        val file = File(directory, name)
        return file.takeIf { it.isFile && it.parentFile.canonicalFile == directory.canonicalFile }
    }

    fun delete(name: String) {
        file(name)?.delete()
    }
}
