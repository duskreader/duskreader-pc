/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

import com.sun.net.httpserver.HttpServer
import java.io.ByteArrayOutputStream
import java.net.InetSocketAddress
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/**
 * A stand-in for GitHub's release API inside the test JVM, with made-up releases of Duskreader for PC and tiny fake
 * packages (a few bytes pretending to be the jar and the web interface). Nothing contacts GitHub.
 */
class FakeReleaseServer : AutoCloseable {
    data class Reply(
        val status: Int,
        val body: ByteArray,
        val contentType: String = "application/json",
        val headers: Map<String, String> = emptyMap(),
    )

    val requests = CopyOnWriteArrayList<String>()

    /** Path → answer; replace entries to change what the server says. */
    val routes = ConcurrentHashMap<String, () -> Reply>()

    private val server =
        HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/") { exchange ->
                val path = exchange.requestURI.path
                requests += path
                val reply = routes[path]?.invoke() ?: Reply(404, """{"message":"Not Found"}""".toByteArray())
                reply.headers.forEach { (name, value) -> exchange.responseHeaders.add(name, value) }
                exchange.responseHeaders.add("Content-Type", reply.contentType)
                exchange.sendResponseHeaders(reply.status, if (reply.body.isEmpty()) -1 else reply.body.size.toLong())
                if (reply.body.isNotEmpty()) exchange.responseBody.use { it.write(reply.body) }
                exchange.close()
            }
            start()
        }

    val baseUrl: String = "http://127.0.0.1:${server.address.port}"
    val releasesPath = "/repos/duskreader/duskreader-pc/releases"

    override fun close() {
        server.stop(0)
    }

    fun downloads(): List<String> = requests.filter { it.startsWith("/download/") }

    /** Serves [releases] as GitHub's release list, with their fake packages and checksum files. */
    fun serve(releases: List<FakeRelease>) {
        routes.clear()
        val json =
            releases.joinToString(",", "[", "]") { release ->
                val version = release.tag.removePrefix("v")
                val zipName = "DuskreaderPC-windows-$version.zip"
                val assets = mutableListOf<String>()
                if (release.withPackage) {
                    val zip = fakePackage(release.packageVersion ?: version, release.extraEntries, release.leaveOut)
                    routes["/download/${release.tag}/$zipName"] = { Reply(200, zip, "application/zip") }
                    assets += asset(zipName, zip.size.toLong(), release.tag)
                    if (release.withChecksum) {
                        val hash = if (release.wrongSum) "0".repeat(64) else sha256(zip)
                        val sums = "$hash  $zipName\n${"1".repeat(64)}  other-file.zip\n".toByteArray()
                        routes["/download/${release.tag}/SHA256SUMS.txt"] = { Reply(200, sums, "text/plain") }
                        assets += asset("SHA256SUMS.txt", sums.size.toLong(), release.tag)
                    }
                }
                """
                {"tag_name":"${release.tag}","name":"Duskreader for PC ${release.tag}","body":${quote(release.notes)},
                 "draft":${release.draft},"prerelease":${release.prerelease},
                 "html_url":"https://github.com/duskreader/duskreader-pc/releases/tag/${release.tag}",
                 "published_at":"2026-12-0${(version.hashCode() and 7) + 1}T10:00:00Z","assets":[${assets.joinToString(",")}]}
                """.trimIndent()
            }
        routes[releasesPath] = { Reply(200, json.toByteArray()) }
    }

    private fun asset(
        name: String,
        size: Long,
        tag: String,
    ) = """{"name":"$name","size":$size,"browser_download_url":"$baseUrl/download/$tag/$name"}"""

    data class FakeRelease(
        val tag: String,
        val notes: String = "- Made-up change in $tag",
        val draft: Boolean = false,
        val prerelease: Boolean = false,
        val withPackage: Boolean = true,
        val withChecksum: Boolean = true,
        val wrongSum: Boolean = false,
        val packageVersion: String? = null,
        val extraEntries: Map<String, String> = emptyMap(),
        val leaveOut: Set<String> = emptySet(),
    )

    companion object {
        fun sha256(bytes: ByteArray): String = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

        private fun quote(text: String) = "\"" + text.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", "\\n") + "\""

        /** A zip shaped like the Windows package: one DuskreaderPC folder with the files the app checks for. */
        fun fakePackage(
            version: String,
            extraEntries: Map<String, String> = emptyMap(),
            leaveOut: Set<String> = emptySet(),
        ): ByteArray {
            val files =
                mapOf(
                    "DuskreaderPC/Duskreader-PC-Server.jar" to "not a real jar, made up for a test",
                    "DuskreaderPC/Start-DuskreaderPC.ps1" to "# made-up start script",
                    "DuskreaderPC/Start Duskreader PC.bat" to "rem made-up",
                    "DuskreaderPC/Update-DuskreaderPC.ps1" to "# made-up updater",
                    "DuskreaderPC/version.txt" to version,
                    "DuskreaderPC/webUI/index.html" to "<!doctype html><title>made up</title>",
                    "DuskreaderPC/licenses/NOTICE.md" to "made up",
                ).filterKeys { it.removePrefix("DuskreaderPC/") !in leaveOut } + extraEntries
            val bytes = ByteArrayOutputStream()
            ZipOutputStream(bytes).use { zip ->
                files.forEach { (name, content) ->
                    zip.putNextEntry(ZipEntry(name))
                    zip.write(content.toByteArray())
                    zip.closeEntry()
                }
            }
            return bytes.toByteArray()
        }
    }
}
