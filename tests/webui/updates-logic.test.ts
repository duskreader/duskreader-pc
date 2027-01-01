/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// Tests for the logic of updating from inside the app, with made-up releases. The version cases are the Android app's
// (GetApplicationReleaseTest) plus suffixes; the server's UpdateLogicTest uses the same ones.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
    CHECKSUM_ASSET_NAME,
    compareVersions,
    createKeyMaker,
    formatBytes,
    getDownloadPercent,
    getWindowsAssetName,
    isBusyState,
    isNewerVersion,
    noteBlockText,
    parseInlines,
    parseReleaseNotes,
    parseSha256Sums,
    pickNewerReleases,
    pickWindowsAsset,
    REMIND_LATER_MS,
    shouldNotify,
} from '../../suwayomi-webui/src/features/duskreader/updates/Updates.logic.ts';

describe('versions', () => {
    test('offers a newer version (the Android cases)', () => {
        for (const [current, latest] of [
            ['1.1.0', 'v1.1.1'],
            ['1.1.0', 'v1.2.0'],
            ['1.9.0', 'v1.10.0'],
            ['1.9.9', 'v2.0.0'],
            ['1.2', 'v1.2.1'],
            ['0.2.0-beta.1', 'v0.2.0'],
        ]) {
            assert.equal(isNewerVersion(latest, current), true, `${latest} after ${current}`);
        }
    });

    test('offers nothing for the same or an older version', () => {
        for (const [current, latest] of [
            ['1.2.0', 'v1.2.0'],
            ['1.2.0', 'v1.2'],
            ['1.2.0', 'v1.1.5'],
            ['2.0.0', 'v1.9.9'],
            ['1.10.0', 'v1.9.0'],
            ['0.2.0', 'v0.2.0-beta.1'],
        ]) {
            assert.equal(isNewerVersion(latest, current), false, `${latest} after ${current}`);
        }
    });

    test('suffixes sort among themselves, and tags that are no version compare as nothing', () => {
        assert.equal(compareVersions('0.2.0-beta.1', '0.2.0-beta.2'), -1);
        assert.equal(compareVersions('0.2.0-rc.1', '0.2.0-beta.2'), 1);
        assert.equal(compareVersions('latest', '0.1.0'), null);
        assert.equal(compareVersions('0.1.0', 'v0.1.0; rm -rf'), null);
        assert.equal(isNewerVersion('nightly', '0.1.0'), false);
    });
});

const asset = (name: string, size = 100) => ({ name, size, url: `http://127.0.0.1:4602/download/${name}` });
const release = (tagName: string, names: string[], extra: Partial<{ draft: boolean; prerelease: boolean }> = {}) => ({
    tagName,
    draft: false,
    prerelease: false,
    assets: names.map((name) => asset(name)),
    ...extra,
});

describe('release files', () => {
    test('the zip and the checksum file are found by their exact names', () => {
        assert.equal(getWindowsAssetName('v0.2.0'), 'DuskreaderPC-windows-0.2.0.zip');
        const pick = pickWindowsAsset(release('v0.2.0', ['notes.txt', 'DuskreaderPC-windows-0.2.0.zip', CHECKSUM_ASSET_NAME]));
        assert.equal(pick.problem, null);
        assert.equal(pick.zip?.name, 'DuskreaderPC-windows-0.2.0.zip');
        assert.equal(pick.sums?.name, 'SHA256SUMS.txt');
    });

    test('another version in the name, no zip, or no checksum file means it cannot be downloaded', () => {
        assert.equal(pickWindowsAsset(release('v0.2.0', ['DuskreaderPC-windows-0.1.9.zip', CHECKSUM_ASSET_NAME])).problem, 'NO_WINDOWS_FILE');
        assert.equal(pickWindowsAsset(release('v0.2.0', ['DuskreaderPC-linux-0.2.0.zip'])).problem, 'NO_WINDOWS_FILE');
        assert.equal(pickWindowsAsset(release('v0.2.0', ['DuskreaderPC-windows-0.2.0.zip'])).problem, 'NO_CHECKSUM');
    });

    test('newer releases, newest first, without drafts, pre-releases or tags that are no version', () => {
        const releases = [
            release('v0.1.0', []),
            release('v0.3.0', [], { draft: true }),
            release('v0.2.1', []),
            release('v0.4.0-beta.1', [], { prerelease: true }),
            release('weekly', []),
            release('v0.2.0', []),
        ];
        assert.deepEqual(
            pickNewerReleases(releases, '0.1.0').map((r) => r.tagName),
            ['v0.2.1', 'v0.2.0'],
        );
        assert.deepEqual(pickNewerReleases(releases, '0.2.1'), []);
    });

    test('checksum files in sha256sum format, text and binary mode, skipping bad lines', () => {
        const hash = 'AB'.repeat(32);
        const sums = parseSha256Sums(
            `${hash}  DuskreaderPC-windows-0.2.0.zip\r\n${'c'.repeat(64)} *other.zip\nnot a line\n${'d'.repeat(63)}  short.zip\n`,
        );
        assert.deepEqual(sums, { 'DuskreaderPC-windows-0.2.0.zip': 'ab'.repeat(32), 'other.zip': 'c'.repeat(64) });
    });
});

describe('release notes', () => {
    test('headings, lists and paragraphs, as plain blocks', () => {
        const blocks = parseReleaseNotes(
            '## What\'s new\n\n- Bookmarks can be **sorted**\n- Notes on scenes\n  that wrap\n\nThanks to everyone.\nSee you soon.\n\n### Fixes\n* A crash',
        );
        assert.deepEqual(blocks, [
            { type: 'heading', text: "What's new" },
            {
                type: 'list',
                items: [
                    [{ type: 'text', text: 'Bookmarks can be sorted' }],
                    [
                        { type: 'text', text: 'Notes on scenes' },
                        { type: 'text', text: ' ' },
                        { type: 'text', text: 'that wrap' },
                    ],
                ],
            },
            { type: 'paragraph', inlines: [{ type: 'text', text: 'Thanks to everyone. See you soon.' }] },
            { type: 'heading', text: 'Fixes' },
            { type: 'list', items: [[{ type: 'text', text: 'A crash' }]] },
        ]);
    });

    test('only https links become links; HTML stays text', () => {
        assert.deepEqual(parseInlines('Read [the guide](https://example.com/guide) or [this](javascript:alert(1)).'), [
            { type: 'text', text: 'Read ' },
            { type: 'link', text: 'the guide', href: 'https://example.com/guide' },
            { type: 'text', text: ' or this).' },
        ]);
        assert.deepEqual(parseInlines('Open https://example.com/a. Run `Start Duskreader PC.bat` <b>now</b>'), [
            { type: 'text', text: 'Open ' },
            { type: 'link', text: 'https://example.com/a', href: 'https://example.com/a' },
            { type: 'text', text: '. Run ' },
            { type: 'code', text: 'Start Duskreader PC.bat' },
            { type: 'text', text: ' <b>now</b>' },
        ]);
        assert.deepEqual(parseReleaseNotes('<!-- hidden -->\n'), []);
    });
});

describe('showing the state', () => {
    test('sizes and progress', () => {
        assert.equal(formatBytes(512), '512 B');
        assert.equal(formatBytes(1536), '1.5 KB');
        assert.equal(formatBytes(150 * 1024 * 1024), '150 MB');
        assert.equal(formatBytes(-1), '');
        assert.equal(getDownloadPercent(50, 200), 25);
        assert.equal(getDownloadPercent(50, null), null);
        assert.equal(getDownloadPercent(300, 200), 100);
    });

    test('only admins are told, not about a skipped version, and not again until Later has passed', () => {
        const base = { canUpdate: true, state: 'AVAILABLE', releaseVersion: '0.2.0', skippedVersion: null, remindAfter: 0, now: 1000 };
        assert.equal(shouldNotify(base), true);
        assert.equal(shouldNotify({ ...base, state: 'READY' }), true);
        assert.equal(shouldNotify({ ...base, canUpdate: false }), false);
        assert.equal(shouldNotify({ ...base, skippedVersion: '0.2.0' }), false);
        assert.equal(shouldNotify({ ...base, skippedVersion: '0.1.9' }), true);
        assert.equal(shouldNotify({ ...base, remindAfter: 1000 + REMIND_LATER_MS }), false);
        assert.equal(shouldNotify({ ...base, state: 'UP_TO_DATE' }), false);
        assert.equal(shouldNotify({ ...base, state: 'DOWNLOADING' }), false);
        assert.equal(isBusyState('VERIFYING'), true);
        assert.equal(isBusyState('READY'), false);
    });

    test('release note keys come from the text and stay unique for repeated lines', () => {
        const keyOf = createKeyMaker();
        assert.deepEqual(['a', 'b', 'a', 'a'].map(keyOf), ['a', 'b', 'a#2', 'a#3']);
        const [heading, list] = parseReleaseNotes('## Fixes\n\n- One\n- One');
        assert.equal(noteBlockText(heading), 'Fixes');
        assert.equal(noteBlockText(list), 'One\nOne');
    });
});
