/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.graphql

import com.expediagroup.graphql.generator.annotations.GraphQLDescription
import com.expediagroup.graphql.generator.annotations.GraphQLIgnore
import suwayomi.tachidesk.duskreader.stats.ReadingStatisticsRepository
import suwayomi.tachidesk.graphql.directives.RequireAuth

/** Reading statistics of the signed-in user. */
class DuskreaderStatisticsQuery {
    @RequireAuth
    @GraphQLDescription(
        "The tags, characters and artists the user read the most. The browser gives the starts of the current month " +
            "and year in the user's time zone, in seconds since the epoch, because the server doesn't know that zone.",
    )
    fun duskreaderReadingStatistics(
        @GraphQLIgnore userId: Int,
        monthStart: Long,
        yearStart: Long,
    ): DuskreaderReadingStatistics = DuskreaderReadingStatistics.of(ReadingStatisticsRepository.highlights(userId, monthStart, yearStart))
}
