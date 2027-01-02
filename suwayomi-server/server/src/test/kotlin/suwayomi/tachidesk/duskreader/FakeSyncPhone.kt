/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

import kotlinx.serialization.json.Json
import suwayomi.tachidesk.duskreader.sync.SyncErrorResponse
import suwayomi.tachidesk.duskreader.sync.SyncMissingRequest
import suwayomi.tachidesk.duskreader.sync.SyncMissingResponse
import suwayomi.tachidesk.duskreader.sync.SyncPairRequest
import suwayomi.tachidesk.duskreader.sync.SyncPairResponse
import suwayomi.tachidesk.duskreader.sync.SyncPullRequest
import suwayomi.tachidesk.duskreader.sync.SyncPullResponse
import suwayomi.tachidesk.duskreader.sync.SyncPushRequest
import suwayomi.tachidesk.duskreader.sync.SyncPushResponse
import suwayomi.tachidesk.duskreader.sync.SyncRecordDto
import java.net.HttpURLConnection
import java.net.Proxy
import java.net.URI
import java.security.MessageDigest
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLContext
import javax.net.ssl.TrustManager
import javax.net.ssl.X509TrustManager
import kotlin.test.assertEquals

/**
 * A made-up phone: a small client of the sync API, as the Android app will be. Over HTTPS it accepts only the
 * certificate whose SHA-256 fingerprint it was given, like a phone that scanned the pairing QR code.
 */
class FakeSyncPhone(
    private val baseUrl: String,
    private val fingerprint: String?,
    val name: String = "Made-up phone",
) {
    var token: String? = null
    var deviceId: Int? = null

    /** The cursor the phone has stored; it moves only after a pull was stored. */
    var cursor: Long = 0

    /** The phone's clock, which may be off. */
    var clock: () -> Long = System::currentTimeMillis

    /** What the phone has, by key, as it last pulled it. */
    val records = linkedMapOf<String, SyncRecordDto>()

    private val json =
        Json {
            ignoreUnknownKeys = true
            explicitNulls = false
            encodeDefaults = true
        }

    class Response(
        val status: Int,
        val bytes: ByteArray,
    ) {
        val text: String get() = bytes.decodeToString()

        fun error(): String? =
            runCatching {
                Json { ignoreUnknownKeys = true }.decodeFromString(SyncErrorResponse.serializer(), text).error
            }.getOrNull()
    }

    private val pinned =
        object : X509TrustManager {
            override fun checkClientTrusted(
                chain: Array<out X509Certificate>,
                authType: String,
            ) = throw CertificateException("A phone doesn't check clients")

            override fun checkServerTrusted(
                chain: Array<out X509Certificate>,
                authType: String,
            ) {
                val actual = MessageDigest.getInstance("SHA-256").digest(chain[0].encoded).joinToString(":") { "%02X".format(it) }
                if (actual != fingerprint) throw CertificateException("Not the PC's certificate")
            }

            override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
        }

    fun request(
        method: String,
        path: String,
        body: ByteArray? = null,
        contentType: String = "application/json",
        withToken: Boolean = true,
    ): Response {
        val connection = URI("$baseUrl$path").toURL().openConnection(Proxy.NO_PROXY) as HttpURLConnection
        if (connection is HttpsURLConnection) {
            connection.sslSocketFactory =
                SSLContext.getInstance("TLS").apply { init(null, arrayOf<TrustManager>(pinned), null) }.socketFactory
            // the certificate has no names; the pinned fingerprint says it is the PC
            connection.hostnameVerifier = javax.net.ssl.HostnameVerifier { _, _ -> true }
        }
        connection.requestMethod = method
        connection.connectTimeout = 10_000
        connection.readTimeout = 60_000
        if (withToken) token?.let { connection.setRequestProperty("Authorization", "Bearer $it") }
        if (body != null) {
            connection.doOutput = true
            connection.setRequestProperty("Content-Type", contentType)
            // streamed only when large: HttpURLConnection drops the body of a 401 answer to a streamed request
            if (body.size > 1024 * 1024) connection.setFixedLengthStreamingMode(body.size.toLong())
            connection.outputStream.use { it.write(body) }
        }
        val status = connection.responseCode
        val stream = if (status >= 400) connection.errorStream else connection.inputStream
        val bytes = stream?.use { it.readBytes() } ?: ByteArray(0)
        connection.disconnect()
        return Response(status, bytes)
    }

    fun pair(
        code: String,
        allowUnencrypted: Boolean = false,
    ): Response {
        val response =
            request(
                "POST",
                "/pair",
                json.encodeToString(SyncPairRequest.serializer(), SyncPairRequest(code, name, allowUnencrypted)).toByteArray(),
                withToken = false,
            )
        if (response.status == 200) {
            val paired = json.decodeFromString(SyncPairResponse.serializer(), response.text)
            token = paired.token
            deviceId = paired.deviceId
        }
        return response
    }

    /** One pull page, without storing anything. */
    fun pullPage(
        from: Long = cursor,
        limit: Int? = null,
    ): SyncPullResponse {
        val response =
            request(
                "POST",
                "/pull",
                json.encodeToString(SyncPullRequest.serializer(), SyncPullRequest(from, clock(), limit)).toByteArray(),
            )
        assertEquals(200, response.status, response.text)
        return json.decodeFromString(SyncPullResponse.serializer(), response.text)
    }

    /** Pulls every page and stores it, then moves the cursor. Returns what came. */
    fun pull(limit: Int? = null): List<SyncRecordDto> {
        val pulled = mutableListOf<SyncRecordDto>()
        do {
            val page = pullPage(cursor, limit)
            page.records.forEach { records[it.key!!] = it }
            pulled += page.records
            cursor = page.cursor
        } while (page.more)
        return pulled
    }

    fun pushRaw(changes: List<SyncRecordDto>): Response =
        request(
            "POST",
            "/push",
            json.encodeToString(SyncPushRequest.serializer(), SyncPushRequest(cursor, clock(), changes)).toByteArray(),
        )

    fun push(changes: List<SyncRecordDto>): SyncPushResponse {
        val response = pushRaw(changes)
        assertEquals(200, response.status, response.text)
        val pushed = json.decodeFromString(SyncPushResponse.serializer(), response.text)
        pushed.merged.forEach { records[it.key!!] = it }
        cursor = pushed.cursor
        return pushed
    }

    fun missing(hashes: List<String>): List<String> {
        val response =
            request(
                "POST",
                "/images/missing",
                json.encodeToString(SyncMissingRequest.serializer(), SyncMissingRequest(hashes)).toByteArray(),
            )
        assertEquals(200, response.status, response.text)
        return json.decodeFromString(SyncMissingResponse.serializer(), response.text).missing
    }

    fun putImage(
        sha256: String,
        bytes: ByteArray,
    ): Response = request("PUT", "/images/$sha256", bytes, "application/octet-stream")

    fun getImage(sha256: String): Response = request("GET", "/images/$sha256")
}
