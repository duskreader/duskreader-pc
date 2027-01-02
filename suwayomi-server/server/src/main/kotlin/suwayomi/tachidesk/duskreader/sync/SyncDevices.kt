/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.sync

import org.jetbrains.exposed.v1.core.ResultRow
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.greater
import org.jetbrains.exposed.v1.core.isNull
import org.jetbrains.exposed.v1.core.less
import org.jetbrains.exposed.v1.core.or
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.insertAndGetId
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import org.jetbrains.exposed.v1.jdbc.update
import suwayomi.tachidesk.global.impl.util.Bcrypt
import java.security.SecureRandom
import java.util.Base64

data class SyncDevice(
    val id: Int,
    val userId: Int,
    val name: String,
    val pairedAt: Long,
    val lastSeenAt: Long,
    val lastAddress: String?,
    val cursor: Long,
    val unencryptedAllowed: Boolean,
    /** Null until its first push. */
    val firstPushAt: Long? = null,
)

enum class SyncPairStatus {
    PAIRED,
    WRONG_CODE,
    USED_CODE,
    EXPIRED_CODE,
    TOO_MANY_TRIES,
    BAD_NAME,
}

class SyncPairResult(
    val status: SyncPairStatus,
    val device: SyncDevice? = null,
    /** Given once, at pairing; only its hash is kept. */
    val token: String? = null,
)

class SyncPairCode(
    /** Like K7QM-4XPD. */
    val code: String,
    val expiresAt: Long,
)

/** Pairing codes, the paired phones and their tokens. */
object SyncDevices {
    const val CODE_MILLIS = 10L * 60 * 1000
    private const val KEEP_CODES_MILLIS = 24L * 60 * 60 * 1000
    private const val MAX_FAILED_TRIES_PER_MINUTE = 10

    /** No 0, O, 1, I or L, so a code can be read off the screen. */
    private const val ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
    private const val CODE_LENGTH = 8
    private const val TOKEN_BYTES = 32

    private val random = SecureRandom()
    private val failedTries = ArrayDeque<Long>()

    /** Set by tests. */
    var clock: () -> Long = System::currentTimeMillis

    /** A new one-time code for the user, valid for 10 minutes. The user's earlier unused codes stop working. */
    fun createCode(userId: Int): SyncPairCode {
        val now = clock()
        val raw = (1..CODE_LENGTH).map { ALPHABET[random.nextInt(ALPHABET.length)] }.joinToString("")
        transaction {
            DuskreaderSyncPairCodeTable.deleteWhere {
                ((DuskreaderSyncPairCodeTable.user eq userId) and (DuskreaderSyncPairCodeTable.usedAt.isNull())) or
                    (DuskreaderSyncPairCodeTable.createdAt less now - KEEP_CODES_MILLIS)
            }
            DuskreaderSyncPairCodeTable.insert {
                it[user] = userId
                it[codeHash] = Bcrypt.encryptPassword(raw)
                it[createdAt] = now
                it[expiresAt] = now + CODE_MILLIS
            }
        }
        return SyncPairCode("${raw.take(4)}-${raw.drop(4)}", now + CODE_MILLIS)
    }

    /** Forgets the wrong codes of the last minute, for tests. */
    internal fun resetFailedTries() {
        synchronized(failedTries) { failedTries.clear() }
    }

    /** Upper case without dashes or spaces, as typed on the phone. */
    fun normalizeCode(code: String): String = code.uppercase().filter { it.isLetterOrDigit() }

    fun pair(
        code: String,
        name: String,
        allowUnencrypted: Boolean,
        address: String?,
    ): SyncPairResult {
        val now = clock()
        val trimmedName = name.trim()
        if (trimmedName.isEmpty() || trimmedName.length > DuskreaderSyncDeviceTable.MAX_NAME_LENGTH) {
            return SyncPairResult(SyncPairStatus.BAD_NAME)
        }
        synchronized(failedTries) {
            while (failedTries.isNotEmpty() && failedTries.first() < now - 60_000) failedTries.removeFirst()
            if (failedTries.size >= MAX_FAILED_TRIES_PER_MINUTE) return SyncPairResult(SyncPairStatus.TOO_MANY_TRIES)
        }
        val normalized = normalizeCode(code)
        val result =
            transaction {
                val row =
                    if (normalized.length != CODE_LENGTH) {
                        null
                    } else {
                        DuskreaderSyncPairCodeTable
                            .selectAll()
                            .where { DuskreaderSyncPairCodeTable.createdAt greater now - KEEP_CODES_MILLIS }
                            .firstOrNull { Bcrypt.verify(it[DuskreaderSyncPairCodeTable.codeHash], normalized) }
                    }
                when {
                    row == null -> {
                        SyncPairResult(SyncPairStatus.WRONG_CODE)
                    }

                    row[DuskreaderSyncPairCodeTable.usedAt] != null -> {
                        SyncPairResult(SyncPairStatus.USED_CODE)
                    }

                    row[DuskreaderSyncPairCodeTable.expiresAt] <= now -> {
                        SyncPairResult(SyncPairStatus.EXPIRED_CODE)
                    }

                    else -> {
                        DuskreaderSyncPairCodeTable.update({ DuskreaderSyncPairCodeTable.id eq row[DuskreaderSyncPairCodeTable.id] }) {
                            it[usedAt] = now
                        }
                        val token = newToken()
                        val userId = row[DuskreaderSyncPairCodeTable.user].value
                        val deviceId =
                            DuskreaderSyncDeviceTable
                                .insertAndGetId {
                                    it[user] = userId
                                    it[this.name] = trimmedName
                                    it[tokenHash] = SyncKeys.sha256(token)
                                    it[pairedAt] = now
                                    it[lastSeenAt] = now
                                    it[lastAddress] = address?.take(64)
                                    it[unencryptedAllowed] = allowUnencrypted
                                }.value
                        SyncPairResult(SyncPairStatus.PAIRED, device(deviceId), token)
                    }
                }
            }
        if (result.status != SyncPairStatus.PAIRED) {
            synchronized(failedTries) { failedTries.addLast(now) }
        }
        return result
    }

    private fun newToken(): String {
        val bytes = ByteArray(TOKEN_BYTES).also(random::nextBytes)
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)
    }

    /** The paired device of a token, or null for an unknown or unpaired one. */
    fun deviceForToken(token: String): SyncDevice? {
        if (token.isBlank() || token.length > 200) return null
        return transaction {
            DuskreaderSyncDeviceTable
                .selectAll()
                .where { (DuskreaderSyncDeviceTable.tokenHash eq SyncKeys.sha256(token)) and DuskreaderSyncDeviceTable.revokedAt.isNull() }
                .firstOrNull()
                ?.toDevice()
        }
    }

    fun device(deviceId: Int): SyncDevice? =
        transaction {
            DuskreaderSyncDeviceTable
                .selectAll()
                .where { DuskreaderSyncDeviceTable.id eq deviceId }
                .firstOrNull()
                ?.toDevice()
        }

    /** The user's paired devices, the one paired last first. */
    fun devices(userId: Int): List<SyncDevice> =
        transaction {
            DuskreaderSyncDeviceTable
                .selectAll()
                .where { (DuskreaderSyncDeviceTable.user eq userId) and DuskreaderSyncDeviceTable.revokedAt.isNull() }
                .map { it.toDevice() }
                .sortedByDescending { it.pairedAt }
        }

    fun rename(
        userId: Int,
        deviceId: Int,
        name: String,
    ): Boolean {
        val trimmed = name.trim()
        if (trimmed.isEmpty() || trimmed.length > DuskreaderSyncDeviceTable.MAX_NAME_LENGTH) return false
        return transaction {
            DuskreaderSyncDeviceTable.update({ ownActive(userId, deviceId) }) { it[this.name] = trimmed } > 0
        }
    }

    /** Stops the device's token at once. Nothing it synced is deleted. */
    fun unpair(
        userId: Int,
        deviceId: Int,
    ): SyncDevice? =
        transaction {
            val device = devices(userId).find { it.id == deviceId } ?: return@transaction null
            DuskreaderSyncDeviceTable.update({ ownActive(userId, deviceId) }) { it[revokedAt] = clock() }
            device
        }

    fun seen(
        deviceId: Int,
        address: String?,
        cursor: Long? = null,
    ) {
        transaction {
            DuskreaderSyncDeviceTable.update({ DuskreaderSyncDeviceTable.id eq deviceId }) {
                it[lastSeenAt] = clock()
                it[lastAddress] = address?.take(64)
                if (cursor != null) it[this.cursor] = cursor
            }
        }
    }

    fun markFirstPush(deviceId: Int) {
        transaction {
            DuskreaderSyncDeviceTable.update({
                (DuskreaderSyncDeviceTable.id eq deviceId) and DuskreaderSyncDeviceTable.firstPushAt.isNull()
            }) { it[firstPushAt] = clock() }
        }
    }

    private fun ownActive(
        userId: Int,
        deviceId: Int,
    ) = (DuskreaderSyncDeviceTable.id eq deviceId) and
        (DuskreaderSyncDeviceTable.user eq userId) and
        DuskreaderSyncDeviceTable.revokedAt.isNull()

    private fun ResultRow.toDevice() =
        SyncDevice(
            id = this[DuskreaderSyncDeviceTable.id].value,
            userId = this[DuskreaderSyncDeviceTable.user].value,
            name = this[DuskreaderSyncDeviceTable.name],
            pairedAt = this[DuskreaderSyncDeviceTable.pairedAt],
            lastSeenAt = this[DuskreaderSyncDeviceTable.lastSeenAt],
            lastAddress = this[DuskreaderSyncDeviceTable.lastAddress],
            cursor = this[DuskreaderSyncDeviceTable.cursor],
            unencryptedAllowed = this[DuskreaderSyncDeviceTable.unencryptedAllowed],
            firstPushAt = this[DuskreaderSyncDeviceTable.firstPushAt],
        )
}
