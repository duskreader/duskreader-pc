/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

import com.expediagroup.graphql.generator.annotations.GraphQLDescription

/** How a request for similar series, the user's opinion or reviews went. Used by features 8 and 9. */
@GraphQLDescription("How a PornhwaDB request for similar series, ratings or reviews went")
enum class PornhwaDbRequestStatus {
    OK,
    NO_API_KEY,
    KEY_REJECTED,

    /** The library entry isn't matched with a PornhwaDB series, or PornhwaDB no longer has it. */
    NO_MATCH,
    OFFLINE,
    RATE_LIMITED,

    /** The key lacks a permission the request needs, named in missingPermission. Other features keep working. */
    PERMISSION_MISSING,

    /** PornhwaDB refused a change, for example because new accounts have to wait a day before they can rate. */
    NOT_ALLOWED,
}

/** A request's status, and the permission that is missing when it is [PornhwaDbRequestStatus.PERMISSION_MISSING]. */
data class PornhwaDbRequestProblem(
    val status: PornhwaDbRequestStatus,
    val missingPermission: String? = null,
)

fun PornhwaDbException.toRequestProblem(): PornhwaDbRequestProblem =
    when (this) {
        is PornhwaDbException.KeyRejected -> PornhwaDbRequestProblem(PornhwaDbRequestStatus.KEY_REJECTED)
        is PornhwaDbException.RateLimited -> PornhwaDbRequestProblem(PornhwaDbRequestStatus.RATE_LIMITED)
        is PornhwaDbException.NotFound -> PornhwaDbRequestProblem(PornhwaDbRequestStatus.NO_MATCH)
        is PornhwaDbException.Offline -> PornhwaDbRequestProblem(PornhwaDbRequestStatus.OFFLINE)
    }

fun PornhwaDbLibraryException.toRequestProblem(): PornhwaDbRequestProblem =
    when (this) {
        is PornhwaDbLibraryException.PermissionMissing -> PornhwaDbRequestProblem(PornhwaDbRequestStatus.PERMISSION_MISSING, scope)
        is PornhwaDbLibraryException.NotAllowed -> PornhwaDbRequestProblem(PornhwaDbRequestStatus.NOT_ALLOWED)
    }

/** The problem [e] stands for, or null when it isn't a failed PornhwaDB request (so the caller throws it again). */
fun pornhwaDbProblemOf(e: Throwable): PornhwaDbRequestProblem? =
    when (e) {
        is PornhwaDbException -> e.toRequestProblem()
        is PornhwaDbLibraryException -> e.toRequestProblem()
        else -> null
    }
