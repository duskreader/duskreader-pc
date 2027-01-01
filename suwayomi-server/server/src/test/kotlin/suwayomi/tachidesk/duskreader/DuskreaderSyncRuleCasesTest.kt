/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import suwayomi.tachidesk.duskreader.sync.SyncKeys
import suwayomi.tachidesk.duskreader.sync.SyncKind
import suwayomi.tachidesk.duskreader.sync.SyncMergeContext
import suwayomi.tachidesk.duskreader.sync.SyncRules
import suwayomi.tachidesk.duskreader.sync.SyncState
import java.io.File
import java.time.ZoneId
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** Runs the shared rule cases in tests/sync/rule-cases.json, which the Android tests will read too. */
class DuskreaderSyncRuleCasesTest {
    private fun casesFile(): File {
        var dir: File? = File("").absoluteFile
        while (dir != null) {
            val file = File(dir, "tests/sync/rule-cases.json")
            if (file.isFile) return file
            dir = dir.parentFile
        }
        error("tests/sync/rule-cases.json not found above ${File("").absolutePath}")
    }

    private fun state(element: kotlinx.serialization.json.JsonElement?): SyncState? {
        if (element == null || element is JsonNull) return null
        val obj = element.jsonObject
        return SyncState(
            obj["value"]?.takeIf { it !is JsonNull }?.jsonObject,
            obj.getValue("updatedAt").jsonPrimitive.long,
            obj["deleted"]?.jsonPrimitive?.content == "true",
        )
    }

    @Test
    fun everyCaseGivesTheExpectedResult() {
        val root = Json.parseToJsonElement(casesFile().readText()).jsonObject
        val cases = root.getValue("cases").jsonArray
        assertTrue(cases.size >= 30, "expected the rule cases")
        val kinds = mutableSetOf<SyncKind>()
        cases.forEach { element ->
            val case = element.jsonObject
            val name = case.getValue("name").jsonPrimitive.content
            val kind = SyncKind.ofWire(case.getValue("kind").jsonPrimitive.content) ?: error("$name: unknown kind")
            kinds += kind
            val context = case["context"]?.jsonObject ?: JsonObject(emptyMap())
            val result =
                SyncRules.merge(
                    kind,
                    state(case["pc"]),
                    state(case["phone"])!!,
                    SyncMergeContext(
                        concurrent = context["concurrent"]?.jsonPrimitive?.content == "true",
                        pcLatestEntryAddedAt = context["pcLatestEntryAddedAt"]?.jsonPrimitive?.content?.toLongOrNull(),
                        phoneLatestEntryAddedAt = context["phoneLatestEntryAddedAt"]?.jsonPrimitive?.content?.toLongOrNull(),
                        zone = ZoneId.of(context["zone"]?.jsonPrimitive?.content ?: "UTC"),
                    ),
                )
            val expected = state(case.getValue("expect"))!!
            assertEquals(expected.deleted, result.deleted, "$name: deleted")
            assertEquals(expected.updatedAt, result.updatedAt, "$name: updatedAt")
            assertEquals(SyncKeys.canonical(expected.value), SyncKeys.canonical(result.value), "$name: value")
        }
        // every kind has a case
        assertEquals(SyncKind.entries.toSet(), kinds)
    }

    @Test
    fun keysIgnoreCaseAndTrailingZeros() {
        val entry =
            suwayomi.tachidesk.duskreader.sync
                .SyncEntryRef("42", "/series/moonlit", "Moonlit Workshop")

        fun key(
            type: String,
            number: Double,
        ) = SyncKeys.key(
            SyncKind.BOOKMARK,
            entry,
            JsonObject(
                mapOf(
                    "chapterNumber" to kotlinx.serialization.json.JsonPrimitive(number),
                    "sceneId" to kotlinx.serialization.json.JsonPrimitive(0),
                    "type" to kotlinx.serialization.json.JsonPrimitive(type),
                ),
            ),
        )
        assertEquals(key("Favourite scenes", 7.1), key("favourite SCENES", 7.0999999))
        assertEquals("12", SyncKeys.formatNumber(12.0))
        assertEquals("7.1", SyncKeys.formatNumber(7.0999999))
    }
}
