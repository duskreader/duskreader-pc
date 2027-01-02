/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.sync

import io.github.oshai.kotlinlogging.KotlinLogging
import io.javalin.Javalin
import io.javalin.apibuilder.ApiBuilder.path
import org.bouncycastle.asn1.ASN1EncodableVector
import org.bouncycastle.asn1.ASN1Integer
import org.bouncycastle.asn1.DERBitString
import org.bouncycastle.asn1.DERSequence
import org.bouncycastle.asn1.x500.X500Name
import org.bouncycastle.asn1.x509.AlgorithmIdentifier
import org.bouncycastle.asn1.x509.Certificate
import org.bouncycastle.asn1.x509.SubjectPublicKeyInfo
import org.bouncycastle.asn1.x509.Time
import org.bouncycastle.asn1.x509.V3TBSCertificateGenerator
import org.bouncycastle.asn1.x9.X9ObjectIdentifiers
import org.eclipse.jetty.server.HttpConfiguration
import org.eclipse.jetty.server.HttpConnectionFactory
import org.eclipse.jetty.server.SecureRequestCustomizer
import org.eclipse.jetty.server.ServerConnector
import org.eclipse.jetty.server.SslConnectionFactory
import org.eclipse.jetty.util.ssl.SslContextFactory
import suwayomi.tachidesk.server.ApplicationDirs
import suwayomi.tachidesk.server.serverConfig
import uy.kohesive.injekt.injectLazy
import java.io.ByteArrayInputStream
import java.io.File
import java.math.BigInteger
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.Signature
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import java.security.spec.ECGenParameterSpec
import java.util.Base64
import java.util.Date

/**
 * The PC's own certificate for the sync listener, made the first time sync is turned on and kept in the data folder
 * (`duskreader/sync/certificate.p12`). The phone pins its SHA-256 fingerprint from the pairing QR code, so no
 * certificate authority is involved and nobody else can pose as the PC.
 */
object SyncCertificate {
    private const val ALIAS = "duskreader-sync"
    private const val YEARS = 20L
    private val applicationDirs: ApplicationDirs by injectLazy()

    /** Set by tests. */
    var directoryOverride: File? = null

    private val file: File
        get() = File(directoryOverride ?: File(applicationDirs.dataRoot, "duskreader/sync"), "certificate.p12")

    class Loaded(
        val keyStore: KeyStore,
        val password: String,
        val certificate: X509Certificate,
    ) {
        /** SHA-256 of the certificate, as upper-case hex pairs with colons. */
        val fingerprint: String =
            MessageDigest.getInstance("SHA-256").digest(certificate.encoded).joinToString(":") { "%02X".format(it) }
    }

    @Volatile private var cached: Loaded? = null

    /** The stored certificate, or a new one when there is none or it can't be read. */
    @Synchronized
    fun loadOrCreate(): Loaded {
        cached?.let { return it }
        val password = SyncSettings.keystorePassword()
        val loaded =
            if (file.isFile) {
                try {
                    val keyStore = KeyStore.getInstance("PKCS12").apply { file.inputStream().use { load(it, password.toCharArray()) } }
                    Loaded(keyStore, password, keyStore.getCertificate(ALIAS) as X509Certificate)
                } catch (e: Exception) {
                    null
                }
            } else {
                null
            } ?: create(password)
        cached = loaded
        return loaded
    }

    /** The fingerprint if a certificate was made already, without making one. */
    fun fingerprintIfMade(): String? = if (cached != null || file.isFile) runCatching { loadOrCreate().fingerprint }.getOrNull() else null

    private fun create(password: String): Loaded {
        val keyPair = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()
        val now = System.currentTimeMillis()
        val name = X500Name("CN=Duskreader PC")
        val algorithm = AlgorithmIdentifier(X9ObjectIdentifiers.ecdsa_with_SHA256)
        val tbs =
            V3TBSCertificateGenerator()
                .apply {
                    setSerialNumber(ASN1Integer(BigInteger(63, SecureRandom())))
                    setIssuer(name)
                    setSubject(name)
                    setStartDate(Time(Date(now - 24L * 60 * 60 * 1000)))
                    setEndDate(Time(Date(now + YEARS * 365 * 24 * 60 * 60 * 1000)))
                    setSubjectPublicKeyInfo(SubjectPublicKeyInfo.getInstance(keyPair.public.encoded))
                    setSignature(algorithm)
                }.generateTBSCertificate()
        val signature =
            Signature
                .getInstance("SHA256withECDSA")
                .apply {
                    initSign(keyPair.private)
                    update(tbs.encoded)
                }.sign()
        val certificateBytes =
            Certificate
                .getInstance(
                    DERSequence(
                        ASN1EncodableVector().apply {
                            add(tbs)
                            add(algorithm)
                            add(DERBitString(signature))
                        },
                    ),
                ).encoded
        val certificate =
            CertificateFactory.getInstance("X.509").generateCertificate(ByteArrayInputStream(certificateBytes)) as X509Certificate
        val keyStore =
            KeyStore.getInstance("PKCS12").apply {
                load(null, null)
                setKeyEntry(ALIAS, keyPair.private, password.toCharArray(), arrayOf(certificate))
            }
        file.parentFile.mkdirs()
        val temporary = File(file.parentFile, "${file.name}.part")
        temporary.outputStream().use { keyStore.store(it, password.toCharArray()) }
        temporary.setReadable(false, false)
        temporary.setReadable(true, true)
        if (!temporary.renameTo(file)) {
            file.delete()
            temporary.renameTo(file)
        }
        return Loaded(keyStore, password, certificate)
    }

    /** Forgets the cached certificate, for tests. */
    fun reset() {
        cached = null
    }
}

internal fun SyncSettings.keystorePassword(): String {
    val store = suwayomi.tachidesk.duskreader.DuskreaderServerSettings.store
    store.get(KEYSTORE_PASSWORD_KEY)?.let { return it }
    val password = Base64.getUrlEncoder().withoutPadding().encodeToString(ByteArray(24).also(SecureRandom()::nextBytes))
    store.set(KEYSTORE_PASSWORD_KEY, password)
    return password
}

/**
 * Our own small HTTPS server for the sync API, on its own port (4591 by default), apart from Suwayomi's web server. It
 * serves nothing but the sync API and runs only while phone sync is on.
 */
object DuskreaderSyncListener {
    private val logger = KotlinLogging.logger {}
    private var app: Javalin? = null

    /** Why it isn't running although sync is on, such as a port that is taken. */
    @Volatile var error: String? = null
        private set

    /** Set by tests: 0 picks a free port. */
    var portOverride: Int? = null

    /** The port it listens on, or null when it isn't running. */
    val port: Int?
        @Synchronized get() = app?.let { runCatching { it.port() }.getOrNull() }

    /** Starts or stops it to match the settings. Called at start-up and when the settings change. */
    @Synchronized
    fun apply() {
        stop()
        error = null
        if (!SyncSettings.enabled) return
        val port = portOverride ?: SyncSettings.httpsPort
        try {
            val certificate = SyncCertificate.loadOrCreate()
            val host = runCatching { serverConfig.ip.value }.getOrDefault("0.0.0.0")
            app =
                Javalin
                    .create { config ->
                        config.startup.showJavalinBanner = false
                        config.startup.showOldJavalinVersionWarning = false
                        config.jetty.addConnector { server, httpConfiguration ->
                            val ssl =
                                SslContextFactory.Server().apply {
                                    keyStore = certificate.keyStore
                                    keyStorePassword = certificate.password
                                }
                            val https =
                                HttpConfiguration(httpConfiguration).apply {
                                    // phones connect by IP address, which a certificate without names can't match
                                    addCustomizer(SecureRequestCustomizer().apply { isSniHostCheck = false })
                                }
                            ServerConnector(server, SslConnectionFactory(ssl, "http/1.1"), HttpConnectionFactory(https)).apply {
                                this.host = host
                                this.port = port
                            }
                        }
                        config.routes.apiBuilder {
                            path(DuskreaderSyncApi.PATH) { DuskreaderSyncApi.routes(secure = true) }
                        }
                    }.start()
            logger.info { "Phone sync listens on https port ${this.port}" }
        } catch (e: Exception) {
            logger.warn(e) { "Phone sync could not listen on port $port" }
            error =
                if (e.cause is java.net.BindException ||
                    e is java.net.BindException
                ) {
                    "Port $port is in use"
                } else {
                    "Could not start: ${e.message}"
                }
            stop()
        }
    }

    @Synchronized
    fun stop() {
        app?.let { runCatching { it.stop() } }
        app = null
    }
}
