/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Adapted from Duskreader for Android, https://github.com/duskreader/duskreader
// (tachiyomi.domain.release.interactor.GetApplicationRelease: the version comparison).
// Copyright 2015 Javier Tomás, 2024 Mihon Open Source Project, and the Duskreader contributors.
// Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

// Pure logic of "Update from inside the app", without imports, so tests/webui/updates-logic.test.ts can run it with
// node --test. The server (duskreader/update/UpdateLogic.kt) makes the real decisions with the same rules; the rules
// are repeated here so the web interface can explain them (which file it looks for) and so one table of cases in the
// node tests pins them down.

const stripV = (version: string) => version.trim().replace(/^v/i, '');

/** The zip of a Windows release: "DuskreaderPC-windows-0.2.0.zip", holding one folder "DuskreaderPC". */
export const getWindowsAssetName = (version: string): string => `DuskreaderPC-windows-${stripV(version)}.zip`;

/** The checksum file of a release, in the format sha256sum writes: "<64 hex digits>  <file name>" per line. */
export const CHECKSUM_ASSET_NAME = 'SHA256SUMS.txt';

interface ParsedVersion {
    numbers: number[];
    suffix: string;
}

/** "v1.2.3" and "1.2.3-beta.1"; null for anything else, like a tag named "latest". */
export const parseVersion = (version: string): ParsedVersion | null => {
    const match = /^(\d{1,6}(?:\.\d{1,6}){0,3})(?:-([0-9A-Za-z.-]{1,40}))?$/.exec(stripV(version));
    if (!match) {
        return null;
    }
    return { numbers: match[1].split('.').map(Number), suffix: match[2] ?? '' };
};

/**
 * -1 when a is older than b, 1 when newer, 0 when the same; null when either isn't a version. Missing parts count as 0
 * ("1.2" is "1.2.0"), like the Android app. A version with a suffix ("0.2.0-beta.1") comes before the same one without.
 */
export const compareVersions = (a: string, b: string): -1 | 0 | 1 | null => {
    const left = parseVersion(a);
    const right = parseVersion(b);
    if (!left || !right) {
        return null;
    }
    for (let i = 0; i < Math.max(left.numbers.length, right.numbers.length); i += 1) {
        const l = left.numbers[i] ?? 0;
        const r = right.numbers[i] ?? 0;
        if (l !== r) {
            return l < r ? -1 : 1;
        }
    }
    if (left.suffix === right.suffix) {
        return 0;
    }
    if (!left.suffix || !right.suffix) {
        return left.suffix ? -1 : 1;
    }
    return left.suffix < right.suffix ? -1 : 1;
};

export const isNewerVersion = (candidate: string, current: string): boolean =>
    compareVersions(candidate, current) === 1;

export interface ReleaseAssetLike {
    name: string;
    size: number;
    url: string;
}

export interface ReleaseLike {
    tagName: string;
    draft: boolean;
    prerelease: boolean;
    assets: ReleaseAssetLike[];
}

export type AssetPick =
    | { zip: ReleaseAssetLike; sums: ReleaseAssetLike; problem: null }
    | { zip: ReleaseAssetLike | null; sums: ReleaseAssetLike | null; problem: 'NO_WINDOWS_FILE' | 'NO_CHECKSUM' };

/** The release's Windows zip and checksum file, found by their exact names. */
export const pickWindowsAsset = (release: ReleaseLike): AssetPick => {
    const zip = release.assets.find((asset) => asset.name === getWindowsAssetName(release.tagName)) ?? null;
    const sums = release.assets.find((asset) => asset.name === CHECKSUM_ASSET_NAME) ?? null;
    if (!zip) {
        return { zip, sums, problem: 'NO_WINDOWS_FILE' };
    }
    if (!sums) {
        return { zip, sums, problem: 'NO_CHECKSUM' };
    }
    return { zip, sums, problem: null };
};

/**
 * The newest published release (no drafts, no pre-releases, a tag that is a version) that is newer than [current],
 * and every such newer release, newest first, whose notes together say what's new.
 */
export const pickNewerReleases = <T extends ReleaseLike>(releases: T[], current: string): T[] =>
    releases
        .filter((release) => !release.draft && !release.prerelease && isNewerVersion(release.tagName, current))
        .sort((a, b) => compareVersions(b.tagName, a.tagName) ?? 0);

/** File name → lower-case SHA-256, from a sha256sum file ("hash  name" or "hash *name"). Bad lines are skipped. */
export const parseSha256Sums = (text: string): Record<string, string> => {
    const sums: Record<string, string> = {};
    text.split(/\r?\n/).forEach((line) => {
        const match = /^([0-9a-fA-F]{64}) [ *](.+)$/.exec(line.trim());
        if (match) {
            sums[match[2].trim()] = match[1].toLowerCase();
        }
    });
    return sums;
};

// --- Release notes ------------------------------------------------------------------------------------------------

export type NoteInline =
    | { type: 'text'; text: string }
    | { type: 'link'; text: string; href: string }
    | { type: 'code'; text: string };

export type NoteBlock =
    | { type: 'heading'; text: string }
    | { type: 'paragraph'; inlines: NoteInline[] }
    | { type: 'list'; items: NoteInline[][] };

export const MAX_NOTES_LENGTH = 20_000;

const isSafeLink = (href: string) => /^https:\/\/[^\s<>"']+$/i.test(href);

/** Links to https addresses, `code`, and plain text; ** and __ emphasis marks are dropped. */
export const parseInlines = (text: string): NoteInline[] => {
    const inlines: NoteInline[] = [];
    const pattern = /\[([^\]]{1,200})\]\(([^)\s]{1,500})\)|`([^`]{1,200})`|(https:\/\/[^\s<>()"']{1,500})/g;
    let last = 0;
    const pushText = (value: string) => {
        const cleaned = value.replaceAll(/\*\*|__/g, '');
        if (!cleaned) {
            return;
        }
        const previous = inlines[inlines.length - 1];
        if (previous?.type === 'text') {
            previous.text += cleaned;
        } else {
            inlines.push({ type: 'text', text: cleaned });
        }
    };
    for (const match of text.matchAll(pattern)) {
        pushText(text.slice(last, match.index));
        const [whole, linkText, linkHref, code, bareUrl] = match;
        if (linkText !== undefined) {
            if (isSafeLink(linkHref)) {
                inlines.push({ type: 'link', text: linkText.replaceAll(/\*\*|__/g, ''), href: linkHref });
            } else {
                pushText(linkText);
            }
        } else if (code !== undefined) {
            inlines.push({ type: 'code', text: code });
        } else if (bareUrl !== undefined) {
            // a full stop or comma after an address ends the sentence, not the address
            const trimmed = bareUrl.replace(/[.,;:!?]+$/, '');
            inlines.push({ type: 'link', text: trimmed, href: trimmed });
            pushText(bareUrl.slice(trimmed.length));
        } else {
            pushText(whole);
        }
        last = (match.index ?? 0) + whole.length;
    }
    pushText(text.slice(last));
    return inlines;
};

/**
 * Release notes written in GitHub's Markdown, as a few plain blocks: headings (#, ## or ###), lists (- or *) and
 * paragraphs. Everything else shows as text, so nothing from a release is ever put into the page as HTML.
 */
export const parseReleaseNotes = (markdown: string): NoteBlock[] => {
    const blocks: NoteBlock[] = [];
    let paragraph: string[] = [];
    let list: NoteInline[][] | null = null;
    const endParagraph = () => {
        if (paragraph.length) {
            blocks.push({ type: 'paragraph', inlines: parseInlines(paragraph.join(' ')) });
            paragraph = [];
        }
    };
    const endList = () => {
        if (list) {
            blocks.push({ type: 'list', items: list });
            list = null;
        }
    };
    markdown
        .slice(0, MAX_NOTES_LENGTH)
        .replaceAll(/<!--[\s\S]*?-->/g, '')
        .split(/\r?\n/)
        .forEach((rawLine) => {
            const line = rawLine.trim();
            const heading = /^#{1,6}\s+(.+)$/.exec(line);
            const item = /^[-*+]\s+(.+)$/.exec(line);
            if (!line) {
                endParagraph();
                endList();
            } else if (heading) {
                endParagraph();
                endList();
                blocks.push({ type: 'heading', text: heading[1].replaceAll(/\*\*|__|#+$/g, '').trim() });
            } else if (item) {
                endParagraph();
                list ??= [];
                list.push(parseInlines(item[1]));
            } else if (list && /^\s{2,}/.test(rawLine)) {
                // an indented line carries on the list item above it
                const lastItem = list[list.length - 1];
                lastItem.push({ type: 'text', text: ' ' }, ...parseInlines(line));
            } else {
                endList();
                paragraph.push(line);
            }
        });
    endParagraph();
    endList();
    return blocks;
};

/** The plain text of some inlines, for keys. */
export const inlinesText = (inlines: NoteInline[]): string => inlines.map((inline) => inline.text).join('');

/** The plain text of a block, for keys. */
export const noteBlockText = (block: NoteBlock): string => {
    switch (block.type) {
        case 'heading':
            return block.text;
        case 'paragraph':
            return inlinesText(block.inlines);
        default:
            return block.items.map(inlinesText).join('\n');
    }
};

/**
 * Keys for a list from the content of its entries: the first "x" is "x", the next "x#2" and so on, so repeated lines
 * in release notes still get unique keys.
 */
export const createKeyMaker = () => {
    const seen = new Map<string, number>();
    return (base: string): string => {
        const count = (seen.get(base) ?? 0) + 1;
        seen.set(base, count);
        return count === 1 ? base : `${base}#${count}`;
    };
};

// --- Showing the state ----------------------------------------------------------------------------------------------

/** "12.3 MB", in the binary units Windows Explorer uses. */
export const formatBytes = (bytes: number): string => {
    if (!Number.isFinite(bytes) || bytes < 0) {
        return '';
    }
    if (bytes < 1024) {
        return `${bytes} B`;
    }
    const units = ['KB', 'MB', 'GB'];
    let value = bytes / 1024;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit += 1;
    }
    return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
};

/** 0–100, or null while the size is unknown. */
export const getDownloadPercent = (downloaded: number, total: number | null | undefined): number | null => {
    if (!total || total <= 0) {
        return null;
    }
    return Math.max(0, Math.min(100, Math.floor((downloaded / total) * 100)));
};

export interface NotifyInput {
    canUpdate: boolean;
    state: string;
    releaseVersion: string | null;
    skippedVersion: string | null;
    /** The time until which the user asked not to be reminded (ms), from "Later". */
    remindAfter: number;
    now: number;
}

/**
 * Whether to tell the user about a new version outside Settings → About: only admins, who can update; only for a
 * version they didn't skip; not again until "Later" has passed.
 */
export const shouldNotify = ({
    canUpdate,
    state,
    releaseVersion,
    skippedVersion,
    remindAfter,
    now,
}: NotifyInput): boolean =>
    canUpdate &&
    !!releaseVersion &&
    (state === 'AVAILABLE' || state === 'READY') &&
    releaseVersion !== skippedVersion &&
    now >= remindAfter;

/** "Later" waits a day, like Suwayomi's own update reminder waits an hour and the Android app waits six. */
export const REMIND_LATER_MS = 24 * 60 * 60 * 1000;

/** The states in which the server is working and the page should ask again soon. */
export const isBusyState = (state: string): boolean =>
    state === 'CHECKING' || state === 'DOWNLOADING' || state === 'VERIFYING' || state === 'INSTALLING';
