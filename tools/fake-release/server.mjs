// A stand-in for GitHub's release API, with made-up releases of Duskreader for PC and tiny fake packages, for
// developing and testing "Update from inside the app" without GitHub. Plain Node (v18 or newer), no dependencies.
// It answers the one endpoint the app reads (GET /repos/duskreader/duskreader-pc/releases) in the shape GitHub's REST
// API documents, and serves the release files under /download/.
//
// Copyright (C) Contributors to the Duskreader project
//
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Usage: node server.mjs   (see README.md), or import { startFakeReleaseServer } from a test.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

export const RELEASES_PATH = '/repos/duskreader/duskreader-pc/releases';

/**
 * normal: two newer releases (the newest with its zip and SHA256SUMS.txt), a draft and a pre-release
 * up-to-date: only old releases
 * bad-checksum: SHA256SUMS.txt has the wrong hash for the zip
 * no-checksum: the newest release has no SHA256SUMS.txt
 * slow: like normal, with a bigger zip that is sent slowly, to see the progress bar
 * offline: every request answers 503
 * ratelimit: the release list answers 403 with GitHub's rate limit headers
 */
export const MODES = ['normal', 'up-to-date', 'bad-checksum', 'no-checksum', 'slow', 'offline', 'ratelimit'];

// Far above any real version, so the made-up releases are always "newer" than the app under test.
export const NEWEST = '99.1.0';
export const OLDER = '99.0.0';

// --- A small zip writer (stored, no compression) ----------------------------------------------------------------------

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return c >>> 0;
});

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** files: [name, Buffer|string][] → a zip Buffer. Names are written as given, so a test can make a bad one. */
export function makeZip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, content] of files) {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content);
    const nameBytes = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt32LE(0, 10); // time and date
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBytes, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(0, 12);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

/** A zip shaped like the Windows package, with made-up contents (no real jar). */
export function fakePackage(version, { padding = 0 } = {}) {
  return makeZip([
    ['DuskreaderPC/Duskreader-PC-Server.jar', Buffer.concat([Buffer.from('not a real jar, made up for a test\n'), Buffer.alloc(padding)])],
    ['DuskreaderPC/Start-DuskreaderPC.ps1', '# made-up start script\n'],
    ['DuskreaderPC/Start Duskreader PC.bat', 'rem made-up\r\n'],
    ['DuskreaderPC/Update-DuskreaderPC.ps1', '# made-up updater\n'],
    ['DuskreaderPC/version.txt', version],
    ['DuskreaderPC/webUI/index.html', '<!doctype html><title>made up</title>\n'],
    ['DuskreaderPC/licenses/NOTICE.md', 'made up\n'],
  ]);
}

export const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');

// --- The releases ---------------------------------------------------------------------------------------------------

const NOTES_NEWEST = `## What's new

- Made-up change: bookmarks can be sorted by the **date you added them**
- Made-up change: notes show on the Bookmarks page
  and wrap over two lines

## Fixes

- A made-up crash when opening an empty series
- See [the made-up guide](https://example.com/duskreader-guide) or https://example.com/changes.

Run \`Start Duskreader PC.bat\` as before.`;

const NOTES_OLDER = `## What's new

- Made-up change in ${OLDER}: a faster library

<!-- a comment that never shows -->`;

/**
 * [real] is an optional { version, zip } for trying the whole update on Windows with a real package (see README):
 * it is then the only newer release, and the made-up 99.x ones are left out.
 */
function buildState(mode, baseUrl, real) {
  const files = new Map();
  const newest = real?.version ?? NEWEST;
  const zipName = `DuskreaderPC-windows-${newest}.zip`;
  const zip = real?.zip ?? fakePackage(NEWEST, { padding: mode === 'slow' ? 3 * 1024 * 1024 : 0 });
  const assets = [];
  const tag = `v${newest}`;
  const addAsset = (name, body, contentType) => {
    files.set(`/download/${tag}/${name}`, { body, contentType });
    assets.push({
      name,
      size: body.length,
      content_type: contentType,
      browser_download_url: `${baseUrl}/download/${tag}/${encodeURIComponent(name)}`,
    });
  };
  addAsset(zipName, zip, 'application/zip');
  if (mode !== 'no-checksum') {
    const hash = mode === 'bad-checksum' ? '0'.repeat(64) : sha256(zip);
    addAsset('SHA256SUMS.txt', Buffer.from(`${hash}  ${zipName}\n`), 'text/plain');
  }
  const release = (version, body, extra = {}) => ({
    tag_name: `v${version}`,
    name: `Duskreader for PC ${version}`,
    body,
    draft: false,
    prerelease: false,
    html_url: `https://github.com/duskreader/duskreader-pc/releases/tag/v${version}`,
    published_at: extra.published_at ?? '2026-12-20T10:00:00Z',
    assets: [],
    ...extra,
  });
  const releases =
    mode === 'up-to-date'
      ? [release('0.0.2', '- Made-up old release'), release('0.0.1', '- Made-up first release')]
      : real
        ? [release(newest, NOTES_NEWEST, { assets, published_at: '2026-12-28T10:00:00Z' })]
        : [
          release('99.9.0', '- Made-up draft, never shown', { draft: true }),
          release('99.5.0-beta.1', '- Made-up pre-release, never shown', { prerelease: true }),
          release(NEWEST, NOTES_NEWEST, { assets, published_at: '2026-12-28T10:00:00Z' }),
          release(OLDER, NOTES_OLDER, { published_at: '2026-12-14T10:00:00Z' }),
          release('0.0.1', '- Made-up first release', { published_at: '2026-10-01T10:00:00Z' }),
        ];
  return { files, releases };
}

// --- The server -----------------------------------------------------------------------------------------------------

/**
 * Starts the fake release server. Returns { url, setMode, requests, clearRequests, close }. [real] ({ version, zip })
 * serves a real package instead of the made-up ones.
 */
export function startFakeReleaseServer({ port = 4602, host = '127.0.0.1', mode: initialMode = 'normal', real } = {}) {
  let mode = MODES.includes(initialMode) ? initialMode : 'normal';
  const baseUrl = `http://${host}:${port}`;
  let state = buildState(mode, baseUrl, real);
  const requests = [];

  const send = (response, status, body, headers = {}) => {
    const buffer = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    response.writeHead(status, { 'content-length': buffer.length, 'content-type': 'application/json', ...headers });
    response.end(buffer);
  };

  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url, baseUrl);
    if (pathname.startsWith('/__fake-release/')) {
      const [, , action, value] = pathname.split('/');
      if (action === 'mode' && MODES.includes(value)) {
        mode = value;
        state = buildState(mode, baseUrl, real);
        send(response, 200, { mode });
      } else if (action === 'requests') {
        send(response, 200, requests);
      } else if (action === 'clear') {
        requests.length = 0;
        send(response, 200, { cleared: true });
      } else {
        send(response, 404, { message: 'Unknown control' });
      }
      return;
    }
    requests.push(decodeURIComponent(pathname));
    if (mode === 'offline') {
      send(response, 503, { message: 'Made-up outage' });
      return;
    }
    if (pathname === RELEASES_PATH) {
      if (mode === 'ratelimit') {
        const reset = Math.floor(Date.now() / 1000) + 15 * 60;
        send(
          response,
          403,
          { message: 'API rate limit exceeded (made up)' },
          { 'x-ratelimit-limit': '60', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) },
        );
        return;
      }
      send(response, 200, state.releases);
      return;
    }
    const file = state.files.get(decodeURIComponent(pathname));
    if (!file) {
      send(response, 404, { message: 'Not Found' });
      return;
    }
    if (mode !== 'slow') {
      send(response, 200, file.body, { 'content-type': file.contentType });
      return;
    }
    // slow: 256 KB every 400 ms, so a progress bar can be seen
    response.writeHead(200, { 'content-length': file.body.length, 'content-type': file.contentType });
    let sent = 0;
    const step = () => {
      if (response.destroyed) {
        return;
      }
      const next = file.body.subarray(sent, sent + 256 * 1024);
      sent += next.length;
      if (sent >= file.body.length) {
        response.end(next);
      } else {
        response.write(next);
        setTimeout(step, 400);
      }
    };
    step();
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      resolve({
        url: baseUrl,
        setMode: (next) => {
          if (!MODES.includes(next)) {
            throw new Error(`Unknown mode ${next}`);
          }
          mode = next;
          state = buildState(mode, baseUrl, real);
        },
        requests: () => [...requests],
        clearRequests: () => {
          requests.length = 0;
        },
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

// node server.mjs
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const port = Number(process.env.PORT ?? 4602);
  const host = process.env.HOST ?? '127.0.0.1';
  // FAKE_RELEASE_ZIP and FAKE_RELEASE_VERSION: serve a real package built with Build-DuskreaderPC.ps1 -Zip
  const real = process.env.FAKE_RELEASE_ZIP
    ? { zip: readFileSync(process.env.FAKE_RELEASE_ZIP), version: String(process.env.FAKE_RELEASE_VERSION ?? '').trim() }
    : undefined;
  if (real && !/^\d+(\.\d+){0,3}$/.test(real.version)) {
    throw new Error('Set FAKE_RELEASE_VERSION to the version in the zip, for example 0.1.1');
  }
  const server = await startFakeReleaseServer({ port, host, mode: process.env.FAKE_RELEASE_MODE, real });
  console.log(`Fake Duskreader for PC releases on ${server.url}${RELEASES_PATH} (modes: ${MODES.join(', ')})`);
  console.log(`Start the server with -Dduskreader.update.baseUrl=${server.url} to use it.`);
}
