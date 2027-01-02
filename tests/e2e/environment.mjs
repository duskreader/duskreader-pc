// Starts a throwaway Duskreader server (with the built web interface) and the PornhwaDB stand-in for the browser
// test, and fills the local source with plain generated test pages. Everything is configured with environment
// variables, see README.md.
//
// Copyright (C) Contributors to the Duskreader project
//
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { spawn } from 'node:child_process';
import { cpSync, createWriteStream, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeLabelledPng } from './png.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const repoRoot = resolve(here, '..', '..');

const required = (name) => {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Set the environment variable ${name} (see tests/e2e/README.md)`);
  }
  return value;
};

export const config = {
  chromePath: process.env.DR_E2E_CHROME,
  serverJar: process.env.DR_E2E_SERVER_JAR,
  webUiBuild: process.env.DR_E2E_WEBUI_BUILD ?? join(repoRoot, 'suwayomi-webui', 'build'),
  serverPort: Number(process.env.DR_E2E_SERVER_PORT ?? 4600),
  standinPort: Number(process.env.DR_E2E_STANDIN_PORT ?? 4601),
  // outside the repository by default, so screenshots aren't committed by accident
  screenshotDir: process.env.DR_E2E_SCREENSHOTS ?? join(tmpdir(), 'duskreader-e2e-screenshots'),
  dataDir: process.env.DR_E2E_DATA_DIR,
  webViewDir: process.env.DR_E2E_WEBVIEW,
  java: process.env.DR_E2E_JAVA ?? 'java',
  keepData: process.env.DR_E2E_KEEP_DATA === '1',
};

export const STANDIN_KEY = 'standin-test-key';

/** The library used by the test: title → chapter folder names. */
export const LOCAL_MANGA = {
  'Moonlit Workshop': [...Array.from({ length: 20 }, (_, i) => `Chapter ${i + 1}`), 'Chapter 7.5'],
  'Harbor Lights (Uncensored)': ['Chapter 1', 'Chapter 2', 'Chapter 3'],
  'Quiet Garden': ['Chapter 1', 'Chapter 2'],
  'Paper Cranes': ['Chapter 1', 'Chapter 2', 'Chapter 3'],
  'Twin Rivers': ['Chapter 1', 'Chapter 2'],
  'Lantern Street': ['Chapter 1', 'Chapter 2'],
  'Unknown Title': ['Chapter 1', 'Chapter 2', 'Chapter 3'],
};

const COLOURS = [
  [92, 107, 192],
  [38, 166, 154],
  [239, 108, 0],
  [141, 110, 99],
  [126, 87, 194],
  [66, 165, 245],
  [102, 187, 106],
];

function writeLocalManga(localRoot) {
  Object.entries(LOCAL_MANGA).forEach(([title, chapters], titleIndex) => {
    chapters.forEach((chapter) => {
      const folder = join(localRoot, title, chapter);
      mkdirSync(folder, { recursive: true });
      [1, 2].forEach((page) => {
        writeFileSync(
          join(folder, `${String(page).padStart(3, '0')}.png`),
          makeLabelledPng({
            width: 480,
            height: 720,
            background: COLOURS[titleIndex % COLOURS.length],
            label: `PAGE ${page}`,
          }),
        );
      });
    });
  });
}

const processes = [];

function startProcess(name, command, args, options, logFile) {
  const child = spawn(command, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
  const log = createWriteStream(logFile);
  child.stdout.pipe(log);
  child.stderr.pipe(log);
  child.on('exit', (code) => {
    if (code !== null && code !== 0 && !child.stoppedOnPurpose) {
      console.error(`${name} stopped with code ${code}, see ${logFile}`);
    }
  });
  processes.push(child);
  return child;
}

async function waitFor(url, timeoutMs, options = {}, isReady = (response) => response.status < 500) {
  const start = Date.now();
  let lastError;
  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(url, options);
      if (isReady(response)) {
        return response;
      }
      lastError = new Error(`HTTP ${response.status}`);
    } catch (e) {
      lastError = e;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${url} did not answer within ${timeoutMs} ms: ${lastError?.message}`);
}

export const serverUrl = () => `http://127.0.0.1:${config.serverPort}`;
export const standinUrl = () => `http://127.0.0.1:${config.standinPort}`;

export async function setStandinMode(mode) {
  const response = await fetch(`${standinUrl()}/__standin/mode/${mode}`);
  if (!response.ok) {
    throw new Error(`Could not switch the stand-in to ${mode}: HTTP ${response.status}`);
  }
}

export async function graphql(query, variables = {}) {
  const response = await fetch(`${serverUrl()}/api/graphql`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  const body = await response.json();
  if (body.errors?.length) {
    throw new Error(body.errors.map((e) => e.message).join('; '));
  }
  return body.data;
}

/** Starts the stand-in and the server with a new data folder. Returns the paths of the log files. */
export async function startEnvironment() {
  required('DR_E2E_SERVER_JAR');
  if (!existsSync(join(config.webUiBuild, 'index.html'))) {
    throw new Error(`No built web interface in ${config.webUiBuild}; run "pnpm build" in suwayomi-webui first`);
  }

  const dataDir = config.dataDir ?? mkdtempSync(join(tmpdir(), 'duskreader-e2e-'));
  if (config.dataDir) {
    rmSync(dataDir, { recursive: true, force: true });
  }
  mkdirSync(dataDir, { recursive: true });
  config.dataDir = dataDir;
  if (config.webViewDir) {
    cpSync(config.webViewDir, join(dataDir, 'bin', 'kcef'), { recursive: true });
  }

  // the custom flavour serves whatever is in <data>/webUI, so this is the web interface built from this repository
  cpSync(config.webUiBuild, join(dataDir, 'webUI'), { recursive: true });
  // the server reads the web interface's version from this file (Suwayomi's release zips have it) and fails the
  // "about" query without it
  if (!existsSync(join(dataDir, 'webUI', 'revision'))) {
    writeFileSync(join(dataDir, 'webUI', 'revision'), 'r0\n');
  }
  writeLocalManga(join(dataDir, 'local'));

  const standinLog = join(dataDir, 'standin.log');
  const serverLog = join(dataDir, 'server-stdout.log');

  startProcess(
    'stand-in',
    process.execPath,
    [join(repoRoot, 'tools', 'pornhwadb-standin', 'server.mjs')],
    { env: { ...process.env, PORT: String(config.standinPort), HOST: '127.0.0.1', STANDIN_RETRY_AFTER: '1' } },
    standinLog,
  );

  const property = (name, value) => `-Dsuwayomi.tachidesk.config.server.${name}=${value}`;
  startProcess(
    'server',
    config.java,
    [
      property('rootDir', dataDir),
      property('ip', '127.0.0.1'),
      property('port', config.serverPort),
      property('webUIFlavor', 'CUSTOM'),
      property('webUIChannel', 'STABLE'),
      property('systemTrayEnabled', 'false'),
      property('initialOpenInBrowserEnabled', 'false'),
      property('debugLogsEnabled', 'true'),
      `-Dduskreader.pornhwadb.baseUrl=${standinUrl()}`,
      `-Dduskreader.update.baseUrl=http://127.0.0.1:${Number(process.env.DR_E2E_RELEASE_PORT ?? 4602)}`, // Duskreader feature 14: the fake release server, never GitHub
      `-Dduskreader.adHosts.listUrl=${standinUrl()}/easylist.txt`,
      '-jar',
      config.serverJar,
    ],
    { cwd: dataDir, env: { ...process.env } },
    serverLog,
  );

  await waitFor(`${standinUrl()}/api/v1/pornhwa`, 20_000);
  await waitFor(`${serverUrl()}/api/graphql`, 180_000, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: '{ aboutServer { version } }' }),
  });

  // the server answers API requests before it serves the web interface, and until then its pages are "not found"
  await waitFor(`${serverUrl()}/settings`, 600_000, {}, (response) => response.ok);

  return { dataDir, standinLog, serverLog };
}

/** Adds every local manga to the library and reads its chapters. Returns title → manga id. */
export async function addLocalMangaToLibrary() {
  const data = await graphql(
    `mutation ($input: FetchSourceMangaInput!) { fetchSourceManga(input: $input) { mangas { id title } } }`,
    { input: { source: '0', type: 'POPULAR', page: 1 } },
  );
  const ids = {};
  for (const manga of data.fetchSourceManga.mangas) {
    ids[manga.title] = manga.id;
    await graphql(`mutation ($id: Int!) { updateManga(input: { id: $id, patch: { inLibrary: true } }) { manga { id } } }`, {
      id: manga.id,
    });
    await graphql(`mutation ($id: Int!) { fetchChapters(input: { mangaId: $id }) { chapters { id } } }`, {
      id: manga.id,
    });
  }
  return ids;
}

export async function stopEnvironment() {
  for (const child of processes.reverse()) {
    if (child.exitCode === null) {
      child.stoppedOnPurpose = true;
      child.kill('SIGTERM');
      await new Promise((r) => {
        const timer = setTimeout(() => {
          child.kill('SIGKILL');
          r();
        }, 10_000);
        child.on('exit', () => {
          clearTimeout(timer);
          r();
        });
      });
    }
  }
  if (!config.keepData && config.dataDir && !process.env.DR_E2E_DATA_DIR) {
    rmSync(config.dataDir, { recursive: true, force: true });
  }
}
