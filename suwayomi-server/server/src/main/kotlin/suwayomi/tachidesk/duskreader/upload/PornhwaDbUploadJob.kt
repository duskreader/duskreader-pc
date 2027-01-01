/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader.upload

// Feature 12. Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.feature.librarysync.LibrarySync and LibrarySyncWorker). The Android app runs the upload in a WorkManager
// worker; here it is a coroutine on the server, so it goes on when the browser is closed.
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

import io.github.oshai.kotlinlogging.KotlinLogging
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import suwayomi.tachidesk.duskreader.PornhwaDbApiKeyStore
import suwayomi.tachidesk.duskreader.PornhwaDbClient
import suwayomi.tachidesk.duskreader.PornhwaDbException
import suwayomi.tachidesk.duskreader.PornhwaDbKeyStore
import suwayomi.tachidesk.duskreader.PornhwaDbLibraryException
import suwayomi.tachidesk.duskreader.PornhwaDbMatchRepository
import suwayomi.tachidesk.duskreader.PornhwaDbRequestProblem
import suwayomi.tachidesk.duskreader.PornhwaDbRequestStatus
import suwayomi.tachidesk.duskreader.PornhwaDbSeriesStatus
import suwayomi.tachidesk.duskreader.PornhwaDbService
import suwayomi.tachidesk.duskreader.toRequestProblem
import java.util.concurrent.ConcurrentHashMap
import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds

enum class PornhwaDbUploadPhase {
    /** Choosing the categories. */
    IDLE,

    /** Finding the matches of the entries, in the background. */
    FINDING,

    /** Waiting for the user to check the matches and choose what to send. */
    REVIEW,

    /** Sending, in the background. */
    UPLOADING,
    DONE,
    FAILED,

    /** The server was stopped while finding, reviewing or uploading. */
    STOPPED,
}

/**
 * Where the user's upload is. [current] and [total] count entries while finding and changes while uploading.
 *
 * @param pausedUntil while uploading, when PornhwaDB takes changes again after asking to wait more than a minute, in
 * milliseconds since the epoch.
 * @param problem why the upload failed; null with [PornhwaDbUploadPhase.FAILED] means an unexpected error, which the
 * server log describes.
 * @param isMatching whether a new match is being stored, during which nothing can be uploaded, so the progress never
 * goes to the series the user just rejected.
 */
data class PornhwaDbUploadState(
    val phase: PornhwaDbUploadPhase,
    val current: Int = 0,
    val total: Int = 0,
    val uploadedCount: Int = 0,
    val failedCount: Int = 0,
    val pausedUntil: Long? = null,
    val problem: PornhwaDbRequestProblem? = null,
    val titles: List<PornhwaDbUploadTitle> = emptyList(),
    val unmatched: List<PornhwaDbUploadEntry> = emptyList(),
    val isMatching: Boolean = false,
    val uploads: List<PornhwaDbUpload> = emptyList(),
) {
    /** What an upload would send now (while reviewing), or sends (while uploading). */
    val pendingUploads: List<PornhwaDbUpload>
        get() = if (phase == PornhwaDbUploadPhase.REVIEW) titles.mapNotNull { it.upload } else uploads

    val isRunning: Boolean
        get() = phase == PornhwaDbUploadPhase.FINDING || phase == PornhwaDbUploadPhase.UPLOADING

    fun toRun() =
        PornhwaDbUploadRun(
            phase = phase,
            total = total,
            uploadedCount = uploadedCount,
            failedCount = failedCount,
            status = problem?.status?.name,
            missingPermission = problem?.missingPermission,
        )

    companion object {
        val IDLE = PornhwaDbUploadState(PornhwaDbUploadPhase.IDLE)

        /** What the page shows after a restart, from the stored end of the last upload. */
        fun of(run: PornhwaDbUploadRun?): PornhwaDbUploadState =
            when (run?.phase) {
                PornhwaDbUploadPhase.DONE, PornhwaDbUploadPhase.FAILED, PornhwaDbUploadPhase.STOPPED -> {
                    PornhwaDbUploadState(
                        phase = run.phase,
                        total = run.total,
                        uploadedCount = run.uploadedCount,
                        failedCount = run.failedCount,
                        problem =
                            run.status
                                ?.let { status -> PornhwaDbRequestStatus.entries.find { it.name == status } }
                                ?.let { PornhwaDbRequestProblem(it, run.missingPermission) },
                    )
                }

                else -> {
                    IDLE
                }
            }
    }
}

/** How entries are matched with series, so that it can be replaced in tests. */
interface PornhwaDbUploadMatcher {
    /**
     * Matches an entry that was never matched by its title, like the series page does. The series id, or null when
     * there is no single match.
     *
     * @throws PornhwaDbException when PornhwaDB can't be asked.
     */
    suspend fun matchByTitle(mangaId: Int): Long?

    /** Matches the entry with the series the user picked, as "Find series" on the series page does. */
    suspend fun link(
        mangaId: Int,
        seriesId: Long,
    )
}

/**
 * Matches through the first version's [PornhwaDbService], so matches are stored where the series page finds them.
 * [service] is the series page's unless a test gives its own.
 */
class PornhwaDbServiceMatcher(
    private val service: () -> PornhwaDbService = { PornhwaDbService.instance },
) : PornhwaDbUploadMatcher {
    override suspend fun matchByTitle(mangaId: Int): Long? {
        val state = service().series(mangaId, refresh = false)
        return when (state.status) {
            PornhwaDbSeriesStatus.MATCHED -> state.details?.seriesId

            PornhwaDbSeriesStatus.NO_MATCH -> null

            PornhwaDbSeriesStatus.NO_API_KEY, PornhwaDbSeriesStatus.KEY_REJECTED -> throw PornhwaDbException.KeyRejected()

            PornhwaDbSeriesStatus.RATE_LIMITED -> throw PornhwaDbException.RateLimited(
                PornhwaDbClient.sharedRateGate.waitTime() ?: 10.seconds,
            )

            PornhwaDbSeriesStatus.OFFLINE -> throw PornhwaDbException.Offline("PornhwaDB could not be reached while matching")
        }
    }

    override suspend fun link(
        mangaId: Int,
        seriesId: Long,
    ) {
        // The match is stored before the details are fetched, so it counts even when they can't be fetched now
        service().link(mangaId, seriesId)
    }
}

/** What a job uses, so that tests can replace PornhwaDB, the key and the waiting. */
data class PornhwaDbUploadDependencies(
    val api: PornhwaDbTrackingApi,
    val matcher: PornhwaDbUploadMatcher,
    val keyStore: PornhwaDbKeyStore,
    val connectionRetryDelay: Duration,
    val pacer: PornhwaDbWritePacer,
    val now: () -> Long,
)

/**
 * One user's upload. It finds the matches of the entries the user started in the chosen categories, waits while the
 * user checks them and chooses what to send for each series, then sends them one by one. Finding and uploading run in
 * [scope], so they go on when the page is closed; the page asks for [state].
 */
class PornhwaDbUploadJob internal constructor(
    private val userId: Int,
    private val deps: PornhwaDbUploadDependencies,
    private val scope: CoroutineScope,
) {
    private val logger = KotlinLogging.logger {}

    private val mutableState = MutableStateFlow(PornhwaDbUploadState.of(PornhwaDbUploadRepository.loadRun(userId)))
    val state: StateFlow<PornhwaDbUploadState> = mutableState

    @Volatile
    private var job: Job? = null

    /** PornhwaDB's progress when the matches were found, by series. */
    @Volatile
    private var remote = emptyMap<Long, PornhwaDbReadingProgress>()

    @Volatile
    private var keepPrivate = true

    /** Starts finding the matches, unless the job is already finding or uploading. */
    @Synchronized
    fun startFinding(): Boolean {
        if (state.value.isRunning) return false
        set(PornhwaDbUploadState(PornhwaDbUploadPhase.FINDING))
        job = scope.launch { findMatches() }
        return true
    }

    /** Starts sending what the user chose, unless nothing was chosen or a match is being stored. */
    @Synchronized
    fun startUpload(): Boolean {
        val review = state.value
        if (review.phase != PornhwaDbUploadPhase.REVIEW || review.isMatching) return false
        val uploads = review.pendingUploads
        if (uploads.isEmpty()) return false
        val uploading = PornhwaDbUploadState(PornhwaDbUploadPhase.UPLOADING, total = uploads.size, uploads = uploads)
        set(uploading)
        job = scope.launch { upload(uploading) }
        return true
    }

    /** Stops finding (back to the categories) or uploading (what was sent so far stays sent). */
    suspend fun cancel() {
        job?.cancelAndJoin()
        val current = state.value
        when (current.phase) {
            PornhwaDbUploadPhase.FINDING -> {
                set(PornhwaDbUploadState.IDLE)
            }

            PornhwaDbUploadPhase.UPLOADING -> {
                set(current.copy(phase = PornhwaDbUploadPhase.DONE, pausedUntil = null))
            }

            else -> {}
        }
    }

    /** Back to choosing the categories, stopping whatever runs. */
    suspend fun reset() {
        job?.cancelAndJoin()
        set(PornhwaDbUploadState.IDLE)
    }

    /** Chooses what to send for the series [seriesId], or for all series when it is null. */
    fun choose(
        seriesId: Long?,
        choice: PornhwaDbUploadChoice,
    ) {
        mutableState.update { review ->
            if (review.phase != PornhwaDbUploadPhase.REVIEW) return@update review
            review.copy(titles = review.titles.map { if (seriesId == null || it.seriesId == seriesId) it.choose(choice) else it })
        }
    }

    /**
     * Matches the entries [mangaIds] with the series the user picked, instead of the one they were matched with
     * before, if any, and works out what to send for that series again.
     *
     * @return false when the job isn't waiting for the user's choices, another match is being stored, or none of the
     * entries is in the list being reviewed (only those can be matched from here).
     */
    suspend fun match(
        mangaIds: List<Int>,
        seriesId: Long,
    ): Boolean {
        var entries = emptyList<PornhwaDbUploadEntry>()
        mutableState.update { review ->
            entries = emptyList()
            if (review.phase != PornhwaDbUploadPhase.REVIEW || review.isMatching) return@update review
            entries =
                (review.titles.flatMap { it.entries } + review.unmatched)
                    .filter { it.mangaId in mangaIds }
                    .distinctBy { it.mangaId }
            if (entries.isEmpty()) review else review.copy(isMatching = true)
        }
        if (entries.isEmpty()) return false
        val ids = entries.map { it.mangaId }.toSet()
        try {
            ids.forEach { deps.matcher.link(it, seriesId) }
            val review = state.value
            val previous = review.titles.find { title -> title.entries.map { it.mangaId }.toSet() == ids }
            val sameSeries = review.titles.find { it.seriesId == seriesId && it != previous }
            val title = title(seriesId, sameSeries?.entries.orEmpty() + entries)
            val replacedId = (previous ?: sameSeries)?.seriesId
            mutableState.update { current ->
                val titles =
                    current.titles.mapNotNull { other ->
                        when (other.seriesId) {
                            replacedId -> title
                            seriesId -> null
                            else -> other
                        }
                    }
                current.copy(
                    titles = if (replacedId == null) listOfNotNull(title) + titles else titles,
                    unmatched = current.unmatched.filter { it.mangaId !in ids },
                )
            }
        } finally {
            mutableState.update { it.copy(isMatching = false) }
        }
        return true
    }

    private fun set(newState: PornhwaDbUploadState) {
        mutableState.value = newState
        PornhwaDbUploadRepository.saveRun(userId, newState.toRun(), deps.now())
    }

    private fun failed(
        from: PornhwaDbUploadState,
        problem: PornhwaDbRequestProblem?,
    ) = from.copy(phase = PornhwaDbUploadPhase.FAILED, problem = problem, pausedUntil = null, titles = emptyList(), unmatched = emptyList())

    private suspend fun findMatches() {
        try {
            val apiKey =
                deps.keyStore.get() ?: return set(failed(state.value, PornhwaDbRequestProblem(PornhwaDbRequestStatus.NO_API_KEY)))
            val settings = PornhwaDbUploadRepository.settings(userId)
            keepPrivate = settings.keepNewEntriesPrivate
            val entries =
                PornhwaDbUploadRepository
                    .startedEntries(userId)
                    .filter { PornhwaDbUploadLogic.isIncluded(it.categoryIds, settings.excludedCategoryIds) }
                    .map { it.entry }
            // Asked for first, so a rejected key or a missing permission stops this before any title is sent
            remote = retrying { deps.api.getAllProgress(apiKey) }

            val matches = linkedMapOf<Long, MutableList<PornhwaDbUploadEntry>>()
            val unmatched = mutableListOf<PornhwaDbUploadEntry>()
            var failedInARow = 0
            entries.forEachIndexed { index, entry ->
                set(PornhwaDbUploadState(PornhwaDbUploadPhase.FINDING, current = index + 1, total = entries.size))
                val seriesId =
                    try {
                        findSeriesId(entry.mangaId).also { failedInARow = 0 }
                    } catch (e: PornhwaDbException.Offline) {
                        // One title PornhwaDB can't handle shouldn't stop all others, but several in a row mean it's down
                        failedInARow += 1
                        if (failedInARow >= MAX_FAILED_IN_A_ROW) throw e
                        logger.warn { "PornhwaDB upload: an entry could not be matched: ${e.message}" }
                        null
                    }
                if (seriesId == null) {
                    unmatched += entry
                } else {
                    matches.getOrPut(seriesId, ::mutableListOf) += entry
                }
            }
            val titles = matches.mapNotNull { (seriesId, group) -> title(seriesId, group) }
            set(PornhwaDbUploadState(PornhwaDbUploadPhase.REVIEW, titles = PornhwaDbUploadLogic.sortTitles(titles), unmatched = unmatched))
        } catch (e: CancellationException) {
            throw e
        } catch (e: PornhwaDbException) {
            logger.info { "PornhwaDB upload: finding the matches failed: ${e.message}" }
            set(failed(state.value, e.toRequestProblem()))
        } catch (e: PornhwaDbLibraryException) {
            // Such as a key without library:read, found before any title is sent
            logger.info { "PornhwaDB upload: finding the matches failed: ${e.message}" }
            set(failed(state.value, e.toRequestProblem()))
        } catch (e: Exception) {
            logger.error(e) { "PornhwaDB upload: finding the matches failed" }
            set(failed(state.value, null))
        }
    }

    /** The stored match, which is none when the user removed it, or a new match by title. */
    private suspend fun findSeriesId(mangaId: Int): Long? {
        val stored = PornhwaDbMatchRepository.get(mangaId)
        if (stored != null) return stored.seriesId
        return retrying { deps.matcher.matchByTitle(mangaId) }
    }

    private fun title(
        seriesId: Long,
        entries: List<PornhwaDbUploadEntry>,
    ): PornhwaDbUploadTitle? {
        if (entries.isEmpty()) return null
        val seriesTitle = entries.firstNotNullOfOrNull { PornhwaDbMatchRepository.get(it.mangaId)?.details?.title }.orEmpty()
        return PornhwaDbUploadLogic.title(
            seriesId = seriesId,
            seriesTitle = seriesTitle,
            entries = entries,
            chapters = PornhwaDbUploadRepository.chapters(userId, entries.map { it.mangaId }),
            remote = remote[seriesId],
            keepPrivate = keepPrivate,
        )
    }

    private suspend fun upload(start: PornhwaDbUploadState) {
        var progress = start
        try {
            val apiKey = deps.keyStore.get() ?: return set(failed(progress, PornhwaDbRequestProblem(PornhwaDbRequestStatus.NO_API_KEY)))
            while (progress.current < progress.uploads.size) {
                val upload = progress.uploads[progress.current]
                progress =
                    try {
                        retrying {
                            pace()
                            deps.api.setProgress(apiKey, upload.seriesId, upload.progress)
                        }
                        progress.copy(uploadedCount = progress.uploadedCount + 1, current = progress.current + 1)
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: PornhwaDbException.KeyRejected) {
                        // Every other change would fail the same way
                        return set(failed(progress, e.toRequestProblem()))
                    } catch (e: PornhwaDbLibraryException.PermissionMissing) {
                        return set(failed(progress, e.toRequestProblem()))
                    } catch (e: PornhwaDbException) {
                        logger.warn { "PornhwaDB upload: a change failed: ${e.message}" }
                        progress.copy(failedCount = progress.failedCount + 1, current = progress.current + 1)
                    } catch (e: PornhwaDbLibraryException.NotAllowed) {
                        logger.warn { "PornhwaDB upload: a change wasn't allowed: ${e.message}" }
                        progress.copy(failedCount = progress.failedCount + 1, current = progress.current + 1)
                    }
                set(progress.copy(pausedUntil = null))
            }
            set(progress.copy(phase = PornhwaDbUploadPhase.DONE, pausedUntil = null))
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            logger.error(e) { "PornhwaDB upload: uploading failed" }
            set(failed(progress, null))
        }
    }

    /** Waits until one more change fits in the minute. */
    private suspend fun pace() {
        val wait = deps.pacer.waitTime(deps.now())
        if (wait > 0) delay(wait.milliseconds)
        deps.pacer.record(deps.now())
    }

    /** Tries again when PornhwaDB asks to wait or can't be reached, like the Android app. */
    private suspend fun <T> retrying(block: suspend () -> T): T {
        repeat(MAX_ATTEMPTS - 1) {
            try {
                return block()
            } catch (e: PornhwaDbException.RateLimited) {
                waitFor(e.retryAfter)
            } catch (e: PornhwaDbException.Offline) {
                waitFor(deps.connectionRetryDelay)
            }
        }
        return block()
    }

    private suspend fun waitFor(wait: Duration) {
        // The limit per minute is reached all the time, only a longer wait is worth showing
        if (wait > 1.minutes) setPause(deps.now() + wait.inWholeMilliseconds)
        delay(wait)
        setPause(null)
    }

    private fun setPause(pausedUntil: Long?) {
        mutableState.update { if (it.phase == PornhwaDbUploadPhase.UPLOADING) it.copy(pausedUntil = pausedUntil) else it }
    }

    companion object {
        private const val MAX_ATTEMPTS = 5

        /** Entries in a row that PornhwaDB couldn't be asked about before finding the matches stops. */
        private const val MAX_FAILED_IN_A_ROW = 3
    }
}

/** The upload of each user. Each user has their own, and the one sending to PornhwaDB uses the server's key. */
object PornhwaDbUploads {
    /** Replaced by tests. */
    @Volatile
    internal var dependencies =
        PornhwaDbUploadDependencies(
            api = PornhwaDbTrackingClient(),
            matcher = PornhwaDbServiceMatcher(),
            keyStore = PornhwaDbApiKeyStore,
            connectionRetryDelay = 10.seconds,
            pacer = PornhwaDbWritePacer(),
            now = System::currentTimeMillis,
        )

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val jobs = ConcurrentHashMap<Int, PornhwaDbUploadJob>()

    fun of(userId: Int): PornhwaDbUploadJob = jobs.getOrPut(userId) { PornhwaDbUploadJob(userId, dependencies, scope) }

    /** For tests: stops and forgets every job. */
    internal suspend fun clear() {
        jobs.values.forEach { it.reset() }
        jobs.clear()
    }
}
