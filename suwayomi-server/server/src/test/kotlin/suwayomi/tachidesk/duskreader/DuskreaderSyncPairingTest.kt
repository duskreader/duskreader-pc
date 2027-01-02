/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

import io.javalin.Javalin
import io.javalin.apibuilder.ApiBuilder.path
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import suwayomi.tachidesk.duskreader.sync.DuskreaderSyncApi
import suwayomi.tachidesk.duskreader.sync.DuskreaderSyncListener
import suwayomi.tachidesk.duskreader.sync.DuskreaderSyncPairCodeTable
import suwayomi.tachidesk.duskreader.sync.SyncDevices
import suwayomi.tachidesk.duskreader.sync.SyncSettings
import suwayomi.tachidesk.duskreader.sync.SyncStatus
import suwayomi.tachidesk.graphql.types.AuthMode
import suwayomi.tachidesk.server.serverConfig
import suwayomi.tachidesk.server.user.UserPermission
import suwayomi.tachidesk.server.user.UserType
import javax.net.ssl.SSLException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Pairing, tokens, HTTPS with a pinned certificate, plain HTTP and the settings page's GraphQL. */
class DuskreaderSyncPairingTest : DuskreaderSyncTestBase() {
    @Test
    fun rightWrongUsedAndExpiredCodes() {
        val phone = FakeSyncPhone(baseUrl, fingerprint(), "First phone")
        val wrong = phone.pair("AAAA-AAAA")
        assertEquals(401, wrong.status)
        assertEquals("wrong-code", wrong.error())

        val code = code()
        assertTrue(Regex("[A-Z2-9]{4}-[A-Z2-9]{4}").matches(code), code)
        // typed in lower case without the dash, as on a phone keyboard
        val paired = phone.pair(code.lowercase().replace("-", " "))
        assertEquals(200, paired.status, paired.text)
        assertNotNull(phone.token)

        val second = FakeSyncPhone(baseUrl, fingerprint(), "Second phone")
        val used = second.pair(code)
        assertEquals(401, used.status)
        assertEquals("used-code", used.error())

        val later = code()
        val now = System.currentTimeMillis()
        SyncDevices.clock = { now + SyncDevices.CODE_MILLIS + 60_000 }
        val expired = second.pair(later)
        assertEquals(401, expired.status)
        assertEquals("expired-code", expired.error())
        SyncDevices.clock = System::currentTimeMillis

        // the code is stored only as a hash
        val stored = transaction { DuskreaderSyncPairCodeTable.selectAll().map { it[DuskreaderSyncPairCodeTable.codeHash] } }
        assertTrue(stored.none { it.contains(code.replace("-", "")) || it.contains(later.replace("-", "")) })

        val devices = gql("{ duskreaderSyncDevices { id name } }").also { it.assertNoErrors() }.dataPath("duskreaderSyncDevices") as List<*>
        assertEquals(listOf("First phone"), devices.map { (it as Map<*, *>)["name"] })
    }

    @Test
    fun aNewCodeStopsTheEarlierUnusedOne() {
        val first = code()
        val second = code()
        val phone = FakeSyncPhone(baseUrl, fingerprint())
        assertEquals("wrong-code", phone.pair(first).error())
        assertEquals(200, phone.pair(second).status)
    }

    @Test
    fun tooManyWrongCodesWaitAMinute() {
        val phone = FakeSyncPhone(baseUrl, fingerprint())
        repeat(10) { assertEquals(401, phone.pair("BBBB-BBBB").status) }
        val blocked = phone.pair(code())
        assertEquals(429, blocked.status)
        assertEquals("too-many-tries", blocked.error())
        SyncDevices.resetFailedTries()
        assertEquals(200, phone.pair(code()).status)
    }

    @Test
    fun anUnpairedTokenIsRefused() {
        val phone = pairedPhone("Lost phone")
        assertEquals(200, phone.request("POST", "/pull", "{}".toByteArray()).status)
        val response =
            gql(
                "mutation(\$id: Int!) { unpairDuskreaderDevice(input: { id: \$id }) { result devices { id } } }",
                mapOf("id" to phone.deviceId),
            )
        response.assertNoErrors()
        assertEquals("DONE", response.dataPath("unpairDuskreaderDevice", "result"))
        val refused = phone.request("POST", "/pull", "{}".toByteArray())
        assertEquals(401, refused.status)
        assertEquals("unknown-token", refused.error())

        // a phone can unpair itself too
        val other = pairedPhone("Other phone")
        assertEquals(204, other.request("POST", "/unpair", "{}".toByteArray()).status)
        assertEquals(401, other.request("POST", "/pull", "{}".toByteArray()).status)
        assertEquals(emptyList<Any>(), gql("{ duskreaderSyncDevices { id } }").dataPath("duskreaderSyncDevices"))

        // no token, or a made-up one
        val stranger = FakeSyncPhone(baseUrl, fingerprint())
        assertEquals(401, stranger.request("POST", "/pull", "{}".toByteArray()).status)
        stranger.token = "made-up-token"
        assertEquals(401, stranger.request("POST", "/pull", "{}".toByteArray()).status)
        val events = status()["events"] as List<*>
        assertTrue(events.any { (it as Map<*, *>)["type"] == "unpaired" && it["device"] == "Lost phone" })
    }

    @Test
    fun withoutLoginOnlyThePcItselfMayPair() {
        val original = serverConfig.authMode.value
        try {
            serverConfig.authMode.value = AuthMode.NONE
            assertEquals("NOT_FROM_THIS_PC", createCode(address = "192.168.1.20")["result"])
            assertNull(createCode(address = "192.168.1.20")["pairingCode"])
            assertEquals("NOT_FROM_THIS_PC", status(address = "192.168.1.20")["pairRefusal"])
            assertEquals(true, status(address = "192.168.1.20")["loginOff"])
            assertEquals("DONE", createCode(address = "127.0.0.1")["result"])
            assertNull(status()["pairRefusal"])

            // with a login, any signed-in user may pair a phone for themselves, from any computer
            serverConfig.authMode.value = AuthMode.UI_LOGIN
            val user = UserType.User(createTestUser("made-up-reader-${System.nanoTime()}"), emptyList())
            assertEquals("DONE", createCode(user = user, address = "192.168.1.20")["result"])
            assertEquals(false, status(user = user, address = "192.168.1.20")["loginOff"])
        } finally {
            serverConfig.authMode.value = original
        }
        SyncSettings.enabled = false
        assertEquals("SYNC_OFF", createCode()["result"])
    }

    @Test
    fun theQrCodeHoldsTheCodeAddressesAndFingerprint() {
        val created = createCode()["pairingCode"] as Map<*, *>
        val qr =
            kotlinx.serialization.json.Json
                .parseToJsonElement(created["qrText"] as String) as kotlinx.serialization.json.JsonObject
        assertEquals(created["code"], (qr["code"] as kotlinx.serialization.json.JsonPrimitive).content)
        assertEquals(fingerprint(), (qr["fingerprint"] as kotlinx.serialization.json.JsonPrimitive).content)
        assertNotNull(qr["addresses"])
        assertTrue(Regex("([0-9A-F]{2}:){31}[0-9A-F]{2}").matches(fingerprint()))
    }

    @Test
    fun thePhoneAcceptsOnlyThePinnedCertificate() {
        val impostor = FakeSyncPhone(baseUrl, "00:" + fingerprint().drop(3))
        assertFailsWith<SSLException> { impostor.pair(code()) }
        val phone = FakeSyncPhone(baseUrl, fingerprint())
        assertEquals(200, phone.pair(code()).status)
        // the listener serves the sync API only
        val root = FakeSyncPhone("https://127.0.0.1:${DuskreaderSyncListener.port}", fingerprint())
        assertEquals(404, root.request("POST", "/api/graphql", "{}".toByteArray()).status)
        assertEquals(404, root.request("GET", "/").status)
    }

    @Test
    fun turnedOffSyncRefusesEverything() {
        val phone = pairedPhone()
        SyncSettings.enabled = false
        val refused = phone.request("POST", "/pull", "{}".toByteArray())
        assertEquals(503, refused.status)
        assertEquals("sync-off", refused.error())
    }

    @Test
    fun plainHttpOnlyWhenBothSidesAllowIt() {
        val http =
            Javalin
                .create { config ->
                    config.startup.showJavalinBanner = false
                    config.jetty.port = 0
                    config.jetty.host = "127.0.0.1"
                    config.routes.apiBuilder { path(DuskreaderSyncApi.PATH) { DuskreaderSyncApi.routes(secure = false) } }
                }.start()
        try {
            val url = "http://127.0.0.1:${http.port()}${DuskreaderSyncApi.PATH}"
            val phone = FakeSyncPhone(url, null, "Plain phone")
            val refused = phone.pair(code(), allowUnencrypted = true)
            assertEquals(403, refused.status)
            assertEquals("https-only", refused.error())

            SyncSettings.allowUnencrypted = true
            val notTicked = phone.pair(code(), allowUnencrypted = false)
            assertEquals(403, notTicked.status)
            assertEquals(200, phone.pair(code(), allowUnencrypted = true).status)
            assertEquals(200, phone.request("POST", "/pull", "{}".toByteArray()).status)

            // a phone paired over HTTPS without the tick may not switch to plain HTTP
            val secure = pairedPhone("Careful phone")
            val plain = FakeSyncPhone(url, null).also { it.token = secure.token }
            assertEquals(403, plain.request("POST", "/pull", "{}".toByteArray()).status)
            assertTrue(status()["unencryptedAddresses"] is List<*>)
        } finally {
            http.stop()
        }
        listOf("192.168.1.5", "10.1.2.3", "172.16.0.1", "100.101.102.103", "127.0.0.1", "fd12::1", "fe80::1").forEach {
            assertTrue(DuskreaderSyncApi.isPrivateAddress(it), it)
        }
        listOf("8.8.8.8", "172.32.0.1", "100.128.0.1", "2001:db8::1", "example.com", "", null).forEach {
            assertFalse(DuskreaderSyncApi.isPrivateAddress(it), it.toString())
        }
    }

    @Test
    fun aBrowserOnThePcCountsAsThePcOverIpv6Too() {
        listOf("127.0.0.1", "::1", "[::1]", "[0:0:0:0:0:0:0:1]").forEach { assertTrue(SyncStatus.isThisComputer(it), it) }
        listOf("192.0.2.1", "[2001:db8::1]", "localhost.example.com", "", null).forEach {
            assertFalse(SyncStatus.isThisComputer(it), it.toString())
        }
        listOf("[fd12::1]", "[fe80::1%3]").forEach { assertTrue(DuskreaderSyncApi.isPrivateAddress(it), it) }
        assertFalse(DuskreaderSyncApi.isPrivateAddress("[2001:db8::1]"))
    }

    @Test
    fun onlyUsersWhoManageSettingsChangeThem() {
        val user = UserType.User(createTestUser("made-up-viewer-${System.nanoTime()}"), emptyList())
        val mutation = "mutation(\$port: Int) { setDuskreaderSyncSettings(input: { httpsPort: \$port }) { result status { httpsPort } } }"
        gql(mutation, mapOf("port" to 4700), user = user).assertHasError()
        assertEquals(false, status(user = user)["canChangeSettings"])

        val invalid = gql(mutation, mapOf("port" to 70000))
        invalid.assertNoErrors()
        assertEquals("INVALID_PORT", invalid.dataPath("setDuskreaderSyncSettings", "result"))
        val serverPort = gql(mutation, mapOf("port" to serverConfig.port.value))
        assertEquals("INVALID_PORT", serverPort.dataPath("setDuskreaderSyncSettings", "result"))

        val unencrypted =
            gql("mutation { setDuskreaderSyncSettings(input: { allowUnencrypted: true }) { result status { allowUnencrypted } } }")
        unencrypted.assertNoErrors()
        assertEquals(true, unencrypted.dataPath("setDuskreaderSyncSettings", "status", "allowUnencrypted"))

        // turning sync off stops the listener; on starts it again (on a free port in the tests)
        val off = gql("mutation { setDuskreaderSyncSettings(input: { enabled: false }) { result status { enabled listening } } }")
        off.assertNoErrors()
        assertEquals(false, off.dataPath("setDuskreaderSyncSettings", "status", "listening"))
        assertNull(DuskreaderSyncListener.port)
        val on = gql("mutation { setDuskreaderSyncSettings(input: { enabled: true }) { result status { enabled listening } } }")
        assertEquals(true, on.dataPath("setDuskreaderSyncSettings", "status", "listening"))
        assertEquals(200, pairedPhone().request("POST", "/pull", "{}".toByteArray()).status)
    }

    @Test
    fun devicesCanBeRenamedAndAreEachUsersOwn() {
        val phone = pairedPhone("Old name")
        val rename =
            "mutation(\$id: Int!, \$name: String!) " +
                "{ renameDuskreaderDevice(input: { id: \$id, name: \$name }) { result devices { name } } }"
        assertEquals(
            "DONE",
            gql(rename, mapOf("id" to phone.deviceId, "name" to "Reading phone")).dataPath("renameDuskreaderDevice", "result"),
        )
        assertEquals("INVALID_NAME", gql(rename, mapOf("id" to phone.deviceId, "name" to " ")).dataPath("renameDuskreaderDevice", "result"))

        val other = UserType.User(createTestUser("made-up-other-${System.nanoTime()}"), listOf(UserPermission.MANAGE_SETTINGS))
        assertEquals(emptyList<Any>(), gql("{ duskreaderSyncDevices { id } }", user = other).dataPath("duskreaderSyncDevices"))
        assertEquals(
            "NOT_FOUND",
            gql(rename, mapOf("id" to phone.deviceId, "name" to "Mine now"), user = other).dataPath("renameDuskreaderDevice", "result"),
        )
        val unpair = "mutation(\$id: Int!) { unpairDuskreaderDevice(input: { id: \$id }) { result } }"
        assertEquals("NOT_FOUND", gql(unpair, mapOf("id" to phone.deviceId), user = other).dataPath("unpairDuskreaderDevice", "result"))
        assertEquals(200, phone.request("POST", "/pull", "{}".toByteArray()).status)
        val names =
            (
                gql(
                    "{ duskreaderSyncDevices { name } }",
                ).dataPath("duskreaderSyncDevices") as List<*>
            ).map { (it as Map<*, *>)["name"] }
        assertEquals(listOf("Reading phone"), names)
    }
}
