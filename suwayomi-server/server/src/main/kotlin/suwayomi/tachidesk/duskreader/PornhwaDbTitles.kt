/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (mihon.domain.pornhwadb.model.SeriesTitles).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

/** Sources add notes such as "(Uncensored)" or "[Official]" to titles. */
private val bracketedRegex = """\([^)]*\)|\[[^]]*]""".toRegex()

private val whitespaceRegex = Regex("\\s+")

fun String.withoutBracketedNotes(): String = replace(bracketedRegex, " ").trim().ifEmpty { this.trim() }

/** The title without case and punctuation, which vary between sources, or null when nothing is left of it. */
fun String.toComparableTitle(): String? = lowercase().filter { it.isLetterOrDigit() }.ifEmpty { null }

/** The text with either kind of apostrophe, since the search only finds the one a series is listed with. */
fun String.withApostropheVariants(): Set<String> = linkedSetOf(this, replace('\u2019', '\''), replace('\'', '\u2019'))

/** The comparable forms of [titles], for checking whether a series is listed under one of them. */
fun comparableTitles(titles: Collection<String>): Set<String> = titles.mapNotNullTo(HashSet()) { it.toComparableTitle() }

private fun String.toComparableWords(): Set<String> = split(whitespaceRegex).mapNotNullTo(mutableSetOf()) { it.toComparableTitle() }

object PornhwaDbTitleSearch {
    private const val WORDS_IN_PART = 2

    /**
     * The searches to try for [title], in order. The search only finds exact phrases, so parts of the title are tried
     * while nothing is found: the whole title, then the first two words, the last two words and the longest word.
     */
    fun queriesFor(title: String): List<String> {
        val phrase = title.withoutBracketedNotes()
        val words = phrase.split(whitespaceRegex).filter { it.isNotBlank() }
        if (words.isEmpty()) return emptyList()
        val startOfTitle = words.take(WORDS_IN_PART).joinToString(" ")
        val endOfTitle = words.takeLast(WORDS_IN_PART).joinToString(" ")
        val longestWord = words.maxBy { it.length }
        return listOf(phrase, startOfTitle, endOfTitle, longestWord)
            .flatMap { it.withApostropheVariants() }
            .distinct()
    }

    /** Puts the series that share the most words with [title] first, keeping the order of the others. */
    fun sortByRelevance(
        title: String,
        results: List<PornhwaDbSearchResult>,
    ): List<PornhwaDbSearchResult> {
        val comparableWords = title.withoutBracketedNotes().toComparableWords()
        return results.sortedByDescending { series -> series.title.toComparableWords().count { it in comparableWords } }
    }
}
