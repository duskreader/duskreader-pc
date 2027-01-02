/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

import org.junit.jupiter.api.io.TempDir
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class PornhwaDbGalleryTest {
    private val adHosts = AdHosts(setOf("ads.example", "track.site.example"))

    @Test
    fun adHostsIncludeEverythingBelowThem() {
        assertTrue("ads.example" in adHosts)
        assertTrue("cdn.Ads.example" in adHosts)
        assertTrue("a.track.site.example" in adHosts)
        assertFalse("site.example" in adHosts)
        assertFalse("example" in adHosts)
        assertFalse("myads.example" in adHosts)
    }

    @Test
    fun onlyRulesThatBlockAWholeHostAreRead() {
        val rules =
            sequenceOf(
                "! a comment",
                "||ads.example^",
                "||third.example^\$third-party",
                "||popup.example^\$popup,third-party",
                "||images.example^\$image",
                "||some.example^\$third-party,domain=site.example",
                "||path.example/banner^",
                "@@||allowed.example^",
                "site.example##.banner",
            )
        assertEquals(setOf("ads.example", "third.example", "popup.example"), AdHosts.parse(rules))
    }

    @Test
    fun theGalleryStaysOnTheWebsiteAndLoadsNoAds() {
        val rules = PornhwaDbGalleryRules(adHosts) { "https://db.example" }

        assertTrue(rules.isOpenedHere("https://db.example/pornhwa/101/moonlit-workshop/gallery"))
        assertTrue(rules.isOpenedHere("about:blank"))
        assertFalse(rules.isOpenedHere("https://db.example.ads.example/"))
        assertFalse(rules.isOpenedHere("https://elsewhere.example/?from=db.example"))
        assertFalse(rules.isOpenedHere("file:///C:/"))

        assertTrue(rules.isAd("https://cdn.ads.example/banner.js"))
        assertFalse(rules.isAd("https://images.db.example/1.webp"))
        assertFalse(rules.isAd("data:image/png;base64,AA"))
    }

    @Test
    fun theListIsKeptForAWeekAndWhileItCantBeUpdated(
        @TempDir folder: File,
    ) {
        FakePornhwaDbServer().use { server ->
            server.handler = { FakePornhwaDbServer.Reply(200, "||ads.example^") }
            val file = File(folder, "cache/ad-hosts.txt")
            var now = System.currentTimeMillis()
            val store = AdHostStore(file, { now }) { server.baseUrl }

            assertTrue("ads.example" in store.get())
            assertTrue("ads.example" in store.get())
            assertEquals(1, server.requests.size)

            now += 8L * 24 * 60 * 60 * 1000
            server.handler = { FakePornhwaDbServer.Reply(503, "") }
            assertTrue("ads.example" in store.get())
            assertEquals(2, server.requests.size)
        }
    }
}
