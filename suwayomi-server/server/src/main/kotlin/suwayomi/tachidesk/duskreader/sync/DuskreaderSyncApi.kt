/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.sync

import io.github.oshai.kotlinlogging.KotlinLogging
import io.javalin.apibuilder.ApiBuilder.get
import io.javalin.apibuilder.ApiBuilder.post
import io.javalin.apibuilder.ApiBuilder.put
import io.javalin.http.Context
import io.javalin.http.Handler
import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerializationException
import suwayomi.tachidesk.duskreader.saved.ImageStore
import suwayomi.tachidesk.duskreader.saved.ImageType
import suwayomi.tachidesk.server.util.ServerSubpath
import java.net.Inet4Address
import java.net.Inet6Address
import java.net.InetAddress

/**
 * The JSON sync API for phones, at /api/v1/duskreader/sync/. It is served over HTTPS by our own listener
 * ([DuskreaderSyncListener]) and, only when "Allow unencrypted sync" is on, over plain HTTP on the server's own port
 * to private network addresses. Phones sign in with their device token, never with Suwayomi's login.
 */
object DuskreaderSyncApi {
    private val logger = KotlinLogging.logger {}

    const val PATH = "/api/v1/duskreader/sync"
    private const val MAX_JSON_BYTES = 64 * 1024 * 1024
    private const val MAX_SMALL_JSON_BYTES = 1024 * 1024

    /** Whether a request is for the sync API, which checks device tokens itself instead of Suwayomi's login. */
    fun skipsLogin(path: String): Boolean {
        val prefix = ServerSubpath.maybeAddAsPrefix(PATH)
        return path == prefix || path.startsWith("$prefix/")
    }

    /** The routes, inside a `path` for [PATH]; [secure] is true on the HTTPS listener. */
    fun routes(secure: Boolean) {
        post("pair", handler(secure, needsDevice = false) { ctx, _ -> pair(ctx, secure) })
        post("pull", handler(secure) { ctx, device -> pull(ctx, device!!) })
        post("push", handler(secure) { ctx, device -> push(ctx, device!!) })
        post("unpair", handler(secure) { ctx, device -> unpair(ctx, device!!) })
        post("images/missing", handler(secure) { ctx, device -> missing(ctx, device!!) })
        get("images/{sha256}", handler(secure) { ctx, device -> getImage(ctx, device!!) })
        put("images/{sha256}", handler(secure) { ctx, device -> putImage(ctx, device!!) })
    }

    private class SyncHttpException(
        val status: Int,
        val error: String,
        override val message: String,
    ) : Exception(message)

    private fun handler(
        secure: Boolean,
        needsDevice: Boolean = true,
        block: (Context, SyncDevice?) -> Unit,
    ) = Handler { ctx ->
        ctx.header("cache-control", "no-store")
        try {
            if (!SyncSettings.enabled) throw SyncHttpException(503, "sync-off", "Phone sync is turned off on the PC")
            if (!secure) checkUnencrypted(ctx)
            val device =
                if (needsDevice) {
                    val token =
                        ctx
                            .header("Authorization")
                            ?.takeIf { it.startsWith("Bearer ") }
                            ?.removePrefix("Bearer ")
                            ?.trim()
                    val device =
                        token?.let(SyncDevices::deviceForToken)
                            ?: throw SyncHttpException(401, "unknown-token", "This phone isn't paired, or was unpaired")
                    if (!secure && !device.unencryptedAllowed) {
                        throw SyncHttpException(403, "https-only", "This phone didn't allow unencrypted sync; use HTTPS")
                    }
                    device
                } else {
                    null
                }
            block(ctx, device)
        } catch (e: SyncHttpException) {
            error(ctx, e.status, e.error, e.message)
        } catch (e: SyncBackupFailedException) {
            error(ctx, 500, "backup-failed", "The PC could not back up before the first sync; nothing was changed")
        } catch (e: SerializationException) {
            error(ctx, 400, "bad-request", "The request isn't valid JSON for this call")
        } catch (e: IllegalArgumentException) {
            error(ctx, 400, "bad-request", e.message ?: "Bad request")
        } catch (e: Exception) {
            logger.error(e) { "Phone sync request failed" }
            error(ctx, 500, "failed", "The PC could not handle the request")
        }
    }

    private fun checkUnencrypted(ctx: Context) {
        if (!SyncSettings.allowUnencrypted) {
            throw SyncHttpException(403, "https-only", "Unencrypted sync isn't allowed; use HTTPS on port ${SyncSettings.httpsPort}")
        }
        if (!isPrivateAddress(ctx.req().remoteAddr)) {
            throw SyncHttpException(403, "not-private-network", "Unencrypted sync works only from the home network or a VPN")
        }
    }

    /** A literal address, or null. Jetty gives IPv6 ones in brackets: a browser on Windows opens localhost as [::1]. */
    fun parseAddress(address: String?): InetAddress? {
        val plain = address?.removeSurrounding("[", "]")?.substringBefore('%')
        if (plain.isNullOrBlank() || !plain.all { it.isLetterOrDigit() || it == '.' || it == ':' }) return null
        return runCatching { InetAddress.getByName(plain) }.getOrNull()
    }

    /** Home network, VPN (Tailscale's 100.64.0.0/10), link-local and this computer. */
    fun isPrivateAddress(address: String?): Boolean {
        val inet = parseAddress(address) ?: return false
        if (inet.isLoopbackAddress || inet.isSiteLocalAddress || inet.isLinkLocalAddress) return true
        val bytes = inet.address
        return when (inet) {
            is Inet4Address -> bytes[0] == 100.toByte() && (bytes[1].toInt() and 0xC0) == 64
            is Inet6Address -> (bytes[0].toInt() and 0xFE) == 0xFC
            else -> false
        }
    }

    private fun error(
        ctx: Context,
        status: Int,
        error: String,
        message: String,
    ) {
        ctx.status(status)
        json(ctx, SyncErrorResponse.serializer(), SyncErrorResponse(error, message))
    }

    private fun <T> json(
        ctx: Context,
        serializer: KSerializer<T>,
        value: T,
    ) {
        ctx.contentType("application/json")
        ctx.result(syncJson.encodeToString(serializer, value))
    }

    private fun readBody(
        ctx: Context,
        max: Int,
    ): ByteArray {
        val bytes = ctx.req().inputStream.readNBytes(max + 1)
        if (bytes.size > max) throw SyncHttpException(413, "too-large", "The request is larger than ${max / 1024 / 1024} MB")
        return bytes
    }

    private fun <T> body(
        ctx: Context,
        serializer: KSerializer<T>,
        max: Int = MAX_SMALL_JSON_BYTES,
    ): T = syncJson.decodeFromString(serializer, readBody(ctx, max).decodeToString())

    private fun pair(
        ctx: Context,
        secure: Boolean,
    ) {
        val request = body(ctx, SyncPairRequest.serializer())
        if (!secure && !request.allowUnencrypted) {
            throw SyncHttpException(403, "https-only", "Tick \"Allow unencrypted sync\" on the phone too, or use HTTPS")
        }
        val result = SyncDevices.pair(request.code, request.name, request.allowUnencrypted, ctx.req().remoteAddr)
        when (result.status) {
            SyncPairStatus.PAIRED -> {
                val device = result.device!!
                SyncEvents.add(device.userId, "paired", "Paired", device.name)
                json(ctx, SyncPairResponse.serializer(), SyncPairResponse(device.id, result.token!!, System.currentTimeMillis()))
            }

            SyncPairStatus.WRONG_CODE -> {
                throw SyncHttpException(401, "wrong-code", "The code is wrong")
            }

            SyncPairStatus.USED_CODE -> {
                throw SyncHttpException(401, "used-code", "The code was used already; make a new one on the PC")
            }

            SyncPairStatus.EXPIRED_CODE -> {
                throw SyncHttpException(401, "expired-code", "The code expired; make a new one on the PC")
            }

            SyncPairStatus.TOO_MANY_TRIES -> {
                throw SyncHttpException(429, "too-many-tries", "Too many wrong codes; wait a minute")
            }

            SyncPairStatus.BAD_NAME -> {
                throw SyncHttpException(400, "bad-name", "The phone's name must have 1 to 100 characters")
            }
        }
    }

    private fun pull(
        ctx: Context,
        device: SyncDevice,
    ) {
        val request = body(ctx, SyncPullRequest.serializer())
        json(ctx, SyncPullResponse.serializer(), DuskreaderSync.pull(device, request, ctx.req().remoteAddr))
    }

    private fun push(
        ctx: Context,
        device: SyncDevice,
    ) {
        val request = body(ctx, SyncPushRequest.serializer(), MAX_JSON_BYTES)
        if (request.changes.size > DuskreaderSync.MAX_PUSH_CHANGES) {
            throw SyncHttpException(413, "too-many-changes", "At most ${DuskreaderSync.MAX_PUSH_CHANGES} changes in one push")
        }
        json(ctx, SyncPushResponse.serializer(), DuskreaderSync.push(device, request, ctx.req().remoteAddr))
    }

    private fun unpair(
        ctx: Context,
        device: SyncDevice,
    ) {
        SyncDevices.unpair(device.userId, device.id)
        SyncEvents.add(device.userId, "unpaired", "Unpaired from the phone", device.name)
        ctx.status(204)
    }

    private fun missing(
        ctx: Context,
        device: SyncDevice,
    ) {
        val request = body(ctx, SyncMissingRequest.serializer())
        json(ctx, SyncMissingResponse.serializer(), SyncMissingResponse(DuskreaderSync.missingFiles(device.userId, request.hashes)))
    }

    private fun getImage(
        ctx: Context,
        device: SyncDevice,
    ) {
        val file =
            DuskreaderSync.imageFile(device.userId, ctx.pathParam("sha256"))
                ?: throw SyncHttpException(404, "not-found", "No image with this file")
        val type = ImageType.ofFileName(file.name) ?: throw SyncHttpException(404, "not-found", "No image with this file")
        ctx.contentType(type.mimeType)
        ctx.header("x-content-type-options", "nosniff")
        ctx.result(file.inputStream())
    }

    private fun putImage(
        ctx: Context,
        device: SyncDevice,
    ) {
        // at most one byte more than allowed is read, so a larger file is refused without reading it all
        val bytes = ctx.req().inputStream.readNBytes(ImageStore.MAX_BYTES + 1)
        when (DuskreaderSync.storeFile(device, ctx.pathParam("sha256"), bytes)) {
            SyncStoreFileResult.STORED -> ctx.status(204)

            SyncStoreFileResult.TOO_LARGE -> throw SyncHttpException(413, "too-large", "The image is larger than 30 MB")

            SyncStoreFileResult.WRONG_HASH -> throw SyncHttpException(400, "wrong-hash", "The file doesn't match its SHA-256")

            SyncStoreFileResult.NOT_AN_IMAGE -> throw SyncHttpException(
                400,
                "not-an-image",
                "The file isn't a JPEG, PNG, WebP, GIF or AVIF image",
            )

            SyncStoreFileResult.NOT_EXPECTED -> throw SyncHttpException(
                409,
                "not-expected",
                "No image waits for this file; push its record first",
            )
        }
    }
}
