/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

import com.expediagroup.graphql.server.types.GraphQLRequest
import com.expediagroup.graphql.server.types.GraphQLResponse
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.neq
import org.jetbrains.exposed.v1.jdbc.deleteAll
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import org.jetbrains.exposed.v1.jdbc.update
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeAll
import suwayomi.tachidesk.duskreader.graphql.DuskreaderSyncRequest
import suwayomi.tachidesk.duskreader.saved.DuskreaderBookmarkTable
import suwayomi.tachidesk.duskreader.saved.DuskreaderBookmarkTypeTable
import suwayomi.tachidesk.duskreader.saved.DuskreaderChapterImageTable
import suwayomi.tachidesk.duskreader.saved.DuskreaderChapterNoteTable
import suwayomi.tachidesk.duskreader.saved.DuskreaderCollectionTable
import suwayomi.tachidesk.duskreader.saved.DuskreaderUserSettingTable
import suwayomi.tachidesk.duskreader.saved.ImageStore
import suwayomi.tachidesk.duskreader.sync.DuskreaderSync
import suwayomi.tachidesk.duskreader.sync.DuskreaderSyncDeviceTable
import suwayomi.tachidesk.duskreader.sync.DuskreaderSyncListener
import suwayomi.tachidesk.duskreader.sync.DuskreaderSyncPairCodeTable
import suwayomi.tachidesk.duskreader.sync.DuskreaderSyncPendingTable
import suwayomi.tachidesk.duskreader.sync.DuskreaderSyncRecordTable
import suwayomi.tachidesk.duskreader.sync.SyncBackups
import suwayomi.tachidesk.duskreader.sync.SyncCertificate
import suwayomi.tachidesk.duskreader.sync.SyncDevices
import suwayomi.tachidesk.duskreader.sync.SyncEntryRef
import suwayomi.tachidesk.duskreader.sync.SyncRecordDto
import suwayomi.tachidesk.duskreader.sync.SyncSettings
import suwayomi.tachidesk.graphql.server.toGraphQLContext
import suwayomi.tachidesk.manga.model.table.CategoryTable
import suwayomi.tachidesk.manga.model.table.ChapterTable
import suwayomi.tachidesk.manga.model.table.MangaTable
import suwayomi.tachidesk.manga.model.table.MangaUserTable
import suwayomi.tachidesk.server.JavalinSetup
import suwayomi.tachidesk.server.user.UserType
import suwayomi.tachidesk.test.GraphQLTest
import suwayomi.tachidesk.test.clearTables
import suwayomi.tachidesk.test.createLibraryManga
import java.io.File
import java.nio.file.Files
import kotlin.test.assertEquals

/**
 * Phone sync against the real HTTPS listener on a free port, with its own certificate, settings and images folder, and
 * made-up phones ([FakeSyncPhone]). Made-up data only.
 */
abstract class DuskreaderSyncTestBase : GraphQLTest() {
    protected lateinit var tempDir: File
    private var previousStore: DuskreaderSettingsStore? = null

    @BeforeAll
    fun startSync() {
        tempDir = Files.createTempDirectory("duskreader-sync-test").toFile()
        previousStore = DuskreaderServerSettings.store
        DuskreaderServerSettings.store = InMemoryDuskreaderSettingsStore()
        SyncCertificate.directoryOverride = File(tempDir, "certificate")
        SyncCertificate.reset()
        ImageStore.directoryOverride = File(tempDir, "images").apply { mkdirs() }
        SyncBackups.directoryOverride = File(tempDir, "backups")
        DuskreaderSyncListener.portOverride = 0
        SyncSettings.enabled = true
        DuskreaderSyncListener.apply()
    }

    @AfterAll
    fun stopSync() {
        DuskreaderSyncListener.stop()
        DuskreaderSyncListener.portOverride = null
        SyncCertificate.directoryOverride = null
        SyncCertificate.reset()
        ImageStore.directoryOverride = null
        SyncBackups.directoryOverride = null
        previousStore?.let { DuskreaderServerSettings.store = it }
        tempDir.deleteRecursively()
    }

    @AfterEach
    fun cleanSync() {
        DuskreaderSync.clock = System::currentTimeMillis
        SyncDevices.clock = System::currentTimeMillis
        SyncDevices.resetFailedTries()
        SyncSettings.enabled = true
        SyncSettings.allowUnencrypted = false
        transaction {
            DuskreaderSyncRecordTable.deleteAll()
            DuskreaderSyncPendingTable.deleteAll()
            DuskreaderSyncPairCodeTable.deleteAll()
            DuskreaderSyncDeviceTable.deleteAll()
            DuskreaderBookmarkTable.deleteAll()
            DuskreaderChapterNoteTable.deleteAll()
            DuskreaderChapterImageTable.deleteAll()
            DuskreaderCollectionTable.deleteAll()
            DuskreaderUserSettingTable.deleteAll()
            DuskreaderBookmarkTypeTable.deleteWhere { DuskreaderBookmarkTypeTable.name neq "" }
            PornhwaDbMatchTable.deleteAll()
            CategoryTable.deleteWhere { CategoryTable.isDefaultCategory eq false }
        }
        clearTables(ChapterTable, MangaTable)
    }

    protected val baseUrl: String
        get() = "https://127.0.0.1:${DuskreaderSyncListener.port}/api/v1/duskreader/sync"

    /** GraphQL as [user], from [address] (the PC itself by default). */
    protected fun gql(
        query: String,
        variables: Map<String, Any?>? = null,
        user: UserType = admin,
        address: String = "127.0.0.1",
    ): GraphQLResponse<*> =
        runBlocking {
            val context =
                mapOf(
                    JavalinSetup.Attribute.TachideskUser to user,
                    DuskreaderSyncRequest.ADDRESS_KEY to address,
                ).toGraphQLContext()
            @Suppress("UNCHECKED_CAST")
            requestHandler.executeRequest(GraphQLRequest(query = query, variables = variables), context) as GraphQLResponse<*>
        }

    protected fun status(
        user: UserType = admin,
        address: String = "127.0.0.1",
    ): Map<*, *> {
        val response =
            gql(
                """
                {
                    duskreaderSyncStatus {
                        enabled listening httpsPort listenerError allowUnencrypted canChangeSettings certificateFingerprint
                        addresses unencryptedAddresses listenAddress loginOff pairRefusal pending
                        sourcesToInstall { sourceId entries titles }
                        events { at type device text }
                    }
                }
                """.trimIndent(),
                user = user,
                address = address,
            )
        response.assertNoErrors()
        return response.dataPath("duskreaderSyncStatus") as Map<*, *>
    }

    protected fun fingerprint(): String = status()["certificateFingerprint"] as String

    /** A new pairing code, or the reason there is none. */
    protected fun createCode(
        user: UserType = admin,
        address: String = "127.0.0.1",
    ): Map<*, *> {
        val response =
            gql(
                "mutation { createDuskreaderPairingCode(input: {}) { result pairingCode { code expiresAt qrText addresses certificateFingerprint } } }",
                user = user,
                address = address,
            )
        response.assertNoErrors()
        return response.dataPath("createDuskreaderPairingCode") as Map<*, *>
    }

    protected fun code(user: UserType = admin): String = (createCode(user)["pairingCode"] as Map<*, *>)["code"] as String

    /**
     * A paired phone. Unless [firstRoundDone] is false, it has already pushed once (nothing), so the backup is made and
     * its pushes may delete, as after a phone's first round.
     */
    protected fun pairedPhone(
        name: String = "Made-up phone",
        user: UserType = admin,
        firstRoundDone: Boolean = true,
    ): FakeSyncPhone {
        val phone = FakeSyncPhone(baseUrl, fingerprint(), name)
        val response = phone.pair(code(user))
        assertEquals(200, response.status, response.text)
        if (firstRoundDone) assertEquals(0L, phone.push(emptyList()).cursor)
        return phone
    }

    protected fun entry(
        title: String,
        userId: Int = 1,
    ): Pair<Int, SyncEntryRef> {
        val mangaId = createLibraryManga(title, userId)
        transaction {
            MangaUserTable.update({ MangaUserTable.manga eq mangaId }) { it[inLibraryAt] = 1_700_000_000 }
        }
        return mangaId to SyncEntryRef("1", title, title)
    }

    protected fun json(vararg pairs: Pair<String, Any?>): JsonObject = JsonObject(pairs.associate { (key, value) -> key to element(value) })

    private fun element(value: Any?): JsonElement =
        when (value) {
            null -> JsonNull
            is JsonElement -> value
            is String -> JsonPrimitive(value)
            is Number -> JsonPrimitive(value)
            is Boolean -> JsonPrimitive(value)
            is List<*> -> kotlinx.serialization.json.JsonArray(value.map(::element))
            else -> error("Not JSON: $value")
        }

    protected fun record(
        kind: String,
        entry: SyncEntryRef? = null,
        id: JsonObject = JsonObject(emptyMap()),
        value: JsonObject? = JsonObject(emptyMap()),
        deleted: Boolean = false,
        updatedAt: Long = System.currentTimeMillis(),
        base: Long? = null,
        details: JsonElement? = null,
    ) = SyncRecordDto(
        kind = kind,
        entry = entry,
        id = id,
        value = if (deleted) null else value,
        deleted = deleted,
        updatedAt = updatedAt,
        base = base,
        details = details,
    )

    /** A small file the store takes for a PNG; [seed] makes its hash differ. */
    protected fun png(seed: Int): ByteArray =
        byteArrayOf(0x89.toByte(), 'P'.code.toByte(), 'N'.code.toByte(), 'G'.code.toByte(), 13, 10, 26, 10) +
            "made-up image $seed".toByteArray()

    protected fun List<SyncRecordDto>.ofKind(kind: String) = filter { it.kind == kind }
}
