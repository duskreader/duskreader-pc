/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

import javax.imageio.ImageIO
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull

class DuskreaderBrandingTest {
    @Test
    fun theTrayIconIsDuskreaders() {
        val url = assertNotNull(javaClass.getResource("/duskreader/icon.png"), "the tray icon is missing")
        val image = assertNotNull(ImageIO.read(url))
        assertEquals(128 to 128, image.width to image.height)
    }
}
