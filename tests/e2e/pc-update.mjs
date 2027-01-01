// Browser checks for feature 14, "Update from inside the app": Settings → About → Updates and the notice elsewhere,
// against tools/fake-release (made-up releases, tiny fake packages). Screenshots 115 to 127. It never contacts GitHub and
// never installs: the test server isn't a Windows package, so "Install and restart" stays disabled and is never
// clicked. Meant to run last, from runPcFeatureChecks in pc-features.mjs.
//
// Copyright (C) Contributors to the Duskreader project
//
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { graphql, serverUrl } from './environment.mjs';
import { SMALL } from './pc-features.mjs';
import { NEWEST, OLDER, RELEASES_PATH, startFakeReleaseServer } from '../../tools/fake-release/server.mjs';


/** The same port environment.mjs gives the server in -Dduskreader.update.baseUrl. */
export const RELEASE_PORT = Number(process.env.DR_E2E_RELEASE_PORT ?? 4602);

const STATUS_QUERY = `{ duskreaderUpdate { state problem autoCheck skippedVersion downloadVersion installBlockedBy
  release { version } } }`;

async function updateStatus() {
  return (await graphql(STATUS_QUERY)).duskreaderUpdate;
}

/** Hashes of every file under a folder, to show an update left it alone. */
function fingerprint(folder) {
  const result = {};
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        walk(path);
      } else {
        result[path.slice(folder.length)] = createHash('sha256').update(readFileSync(path)).digest('hex');
      }
    }
  };
  if (existsSync(folder)) {
    walk(folder);
  }
  return result;
}

async function waitUntil(check, what, timeoutMs = 15_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await check()) {
      return;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for ${what}`);
}

const updatesSection = (page) => page.locator('[aria-labelledby="about-duskreader-updates"]');

/**
 * Suwayomi's own About page and web interface notice ask the server to check Suwayomi's releases on GitHub. On the
 * pages of this group those two queries are answered here, so the group never makes the server ask GitHub.
 */
const SUWAYOMI_CHECKS = {
  CHECK_FOR_SERVER_UPDATES: { checkForServerUpdates: [] },
  CHECK_FOR_WEBUI_UPDATE: {
    checkForWebUIUpdate: { __typename: 'WebUIUpdateCheck', channel: 'STABLE', tag: 'r0', updateAvailable: false },
  },
};

async function openPage(t, options) {
  const page = await t.openPage(options);
  await page.route('**/api/graphql', async (route) => {
    let body;
    try {
      body = route.request().postDataJSON();
    } catch {
      body = undefined;
    }
    const answer = body && !Array.isArray(body) ? SUWAYOMI_CHECKS[body.operationName] : undefined;
    if (answer) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: answer }) });
    } else {
      await route.continue();
    }
  });
  return page;
}

async function openAbout(t, options) {
  const page = await openPage(t, options);
  await page.goto(`${serverUrl()}/about`);
  await updatesSection(page).getByText(/Duskreader for PC \d/).first().waitFor();
  return page;
}

/**
 * @param t the test helpers of run.mjs (check, expect, expectEqual, openPage, closePage, shot, scrollToTop…)
 * @param ctx the test library and page helpers (env with dataDir…)
 */
export async function updateChecks(t, ctx) {
  const { check, expect, expectEqual, closePage, shot, scrollToTop, assertNoHorizontalOverflow } = t;
  console.log('Update from inside the app');
  const dataDir = ctx.env.dataDir;
  const stagingDir = join(dataDir, 'duskreader', 'update');
  const releases = await startFakeReleaseServer({ port: RELEASE_PORT, mode: 'offline' });
  const downloads = () => releases.requests().filter((path) => path.startsWith('/download/'));
  let availableAt = 0;

  try {
    await check('offline: the check says GitHub could not be reached (light, desktop)', async () => {
      const page = await openAbout(t);
      const section = updatesSection(page);
      await section.getByRole('button', { name: 'Check now' }).click();
      // the server's own check 30 s after start found no release server either, so the message may already show:
      // wait for this click's request and the check to finish
      await waitUntil(() => releases.requests().length > 0, 'the request to the release server');
      await waitUntil(async () => (await updateStatus()).state !== 'CHECKING', 'the check to finish');
      await section.getByText(/GitHub could not be reached/).waitFor();
      expectEqual(releases.requests(), [RELEASES_PATH], 'requests to the release server');
      await scrollToTop(page, section);
      await shot(page, '115-updates-offline-light-desktop');
      await closePage(page);
    });

    releases.setMode('normal');
    releases.clearRequests();

    await check("a newer version shows with what's new since this one, and nothing is downloaded (light, desktop)", async () => {
      const page = await openAbout(t);
      const section = updatesSection(page);
      await section.getByRole('button', { name: 'Check now' }).click();
      await section.getByText(`Version ${NEWEST} is available.`).waitFor();
      availableAt = Date.now();
      // both newer releases' notes, newest first; the draft and the pre-release are left out
      const whatsNew = section.getByRole('region', { name: "What's new" });
      await whatsNew.getByText(new RegExp(`^Version ${NEWEST.replace(/\./g, '\\.')}`)).waitFor();
      await whatsNew.getByText(new RegExp(`^Version ${OLDER.replace(/\./g, '\\.')}`)).waitFor();
      const text = await whatsNew.innerText();
      expect(text.indexOf(NEWEST) < text.indexOf(OLDER), 'the newest release is not first');
      expect(!text.includes('99.9.0') && !text.includes('99.5.0'), 'a draft or pre-release is shown');
      expect(!text.includes('never shows'), 'an HTML comment from the notes is shown');
      // notes are plain blocks: a list, and only https links
      await whatsNew.getByRole('listitem').filter({ hasText: 'date you added them' }).waitFor();
      const guide = whatsNew.getByRole('link', { name: 'the made-up guide' });
      expectEqual(await guide.getAttribute('href'), 'https://example.com/duskreader-guide', 'the link in the notes');
      expectEqual(await whatsNew.locator('script, iframe, img').count(), 0, 'elements from the notes');
      await section.getByRole('button', { name: /^Download/ }).waitFor();
      expectEqual(downloads(), [], 'downloads before the click');
      await scrollToTop(page, section);
      await shot(page, '116-updates-available-light-desktop');
      await closePage(page);
    });

    await check("what's new fits a small window in dark mode", async () => {
      const page = await openAbout(t, { viewport: SMALL, colorScheme: 'dark' });
      const section = updatesSection(page);
      await section.getByText(`Version ${NEWEST} is available.`).waitFor();
      await assertNoHorizontalOverflow(page, 'the About page with release notes');
      await scrollToTop(page, section);
      await shot(page, '117-updates-available-dark-small');
      await closePage(page);
    });

    await check('keyboard: Tab reaches Check now and the Download button', async () => {
      const page = await openAbout(t, { colorScheme: 'dark' });
      const reached = new Set();
      for (let i = 0; i < 80 && reached.size < 2; i += 1) {
        await page.keyboard.press('Tab');
        const label = await page.evaluate(() => document.activeElement?.textContent ?? '');
        if (label === 'Check now' || label.startsWith('Download')) {
          reached.add(label.startsWith('Download') ? 'Download' : label);
        }
      }
      expectEqual([...reached].sort(), ['Check now', 'Download'], 'buttons reached with Tab');
      await shot(page, '118-updates-keyboard-dark-desktop');
      await closePage(page);
    });

    releases.setMode('bad-checksum');

    await check('a download that fails its SHA-256 check is deleted and nothing is installed', async () => {
      const page = await openAbout(t);
      const section = updatesSection(page);
      await section.getByRole('button', { name: /^Download/ }).click();
      await section.getByText(/didn't match the release's SHA-256 checksum/).waitFor();
      expect(!existsSync(join(stagingDir, 'download')), 'the refused download is still in the update folder');
      expectEqual((await updateStatus()).state, 'FAILED', 'state');
      await scrollToTop(page, section);
      await shot(page, '119-updates-checksum-mismatch-light-desktop');
      await closePage(page);
    });

    releases.setMode('slow');
    const userData = { local: fingerprint(join(dataDir, 'local')), webUI: fingerprint(join(dataDir, 'webUI')) };

    await check('download on a click: progress, then checked and ready, with install left to a second click', async () => {
      const page = await openAbout(t);
      const section = updatesSection(page);
      await section.getByRole('button', { name: 'Try again' }).click();
      await section.getByRole('progressbar').waitFor();
      await section.getByText(/Downloading…/).waitFor();
      await scrollToTop(page, section);
      await shot(page, '120-updates-downloading-light-desktop');
      await section.getByText(/is downloaded and its SHA-256 checksum matches/).waitFor({ timeout: 30_000 });
      const status = await updateStatus();
      expectEqual([status.state, status.downloadVersion], ['READY', NEWEST], 'state after the download');
      expect(existsSync(join(stagingDir, 'download', `DuskreaderPC-windows-${NEWEST}.zip`)), 'the zip is not in the update folder');
      expect(existsSync(join(stagingDir, 'download', NEWEST, 'DuskreaderPC', 'version.txt')), 'the package was not unpacked');
      // the test server is no Windows package, so it can't replace itself: the button is there but disabled
      const install = section.getByRole('button', { name: 'Install and restart' });
      expect(await install.isDisabled(), 'Install and restart is enabled on a server that is not a Windows package');
      expect(['NOT_WINDOWS', 'NOT_PACKAGED'].includes(status.installBlockedBy), `installBlockedBy ${status.installBlockedBy}`);
      await section.getByText(/works on Windows only|wasn't started from a Duskreader for PC folder/).waitFor();
      await shot(page, '121-updates-ready-light-desktop');
      await closePage(page);
    });

    await check('the data folder is untouched by the download', async () => {
      expectEqual(fingerprint(join(dataDir, 'local')), userData.local, 'the local source folder');
      expectEqual(fingerprint(join(dataDir, 'webUI')), userData.webUI, 'the served web interface');
    });

    await check('ready to install, in a small window in dark mode', async () => {
      const page = await openAbout(t, { viewport: SMALL, colorScheme: 'dark' });
      const section = updatesSection(page);
      await section.getByText(/is downloaded and its SHA-256 checksum matches/).waitFor();
      await assertNoHorizontalOverflow(page, 'the About page with a download ready');
      await scrollToTop(page, section.getByText(/is downloaded and its SHA-256 checksum matches/));
      await shot(page, '122-updates-ready-dark-small');
      await closePage(page);
    });

    await check('other pages tell the admin about the new version; What\'s new opens About', async () => {
      const page = await openPage(t);
      await page.goto(`${serverUrl()}/library`);
      const notice = page.getByText(`Duskreader for PC ${NEWEST} is downloaded and ready to install.`);
      await notice.waitFor();
      await shot(page, '123-update-notice-light-desktop');
      await page.getByRole('link', { name: "What's new" }).click();
      await page.waitForURL(/\/about$/);
      await updatesSection(page).getByText(/is downloaded and its SHA-256 checksum matches/).waitFor();
      // the notice slides away on About
      await notice.waitFor({ state: 'hidden', timeout: 5_000 }).catch(() => {});
      expect(!(await notice.isVisible()), 'the notice still shows on About');
      await closePage(page);
    });

    await check('Later hides the notice for a day (dark, small)', async () => {
      const page = await openPage(t, { viewport: SMALL, colorScheme: 'dark' });
      await page.goto(`${serverUrl()}/library`);
      const notice = page.getByText(`Duskreader for PC ${NEWEST} is downloaded and ready to install.`);
      await notice.waitFor();
      await assertNoHorizontalOverflow(page, 'the library with the update notice');
      await shot(page, '124-update-notice-dark-small');
      await page.getByRole('button', { name: 'Later' }).click();
      await notice.waitFor({ state: 'hidden' });
      await page.reload();
      await page.waitForTimeout(1500);
      expect(!(await notice.isVisible()), 'the notice came back after Later');
      await closePage(page);
    });

    await check('delete the download, skip the version, and undo', async () => {
      const page = await openAbout(t);
      const section = updatesSection(page);
      await section.getByRole('button', { name: 'Delete download' }).click();
      await section.getByRole('button', { name: /^Download/ }).waitFor();
      expect(!existsSync(join(stagingDir, 'download')), 'the deleted download is still in the update folder');
      await section.getByRole('button', { name: 'Skip this version' }).click();
      await section.getByText(`You skipped version ${NEWEST}`, { exact: false }).waitFor();
      expectEqual((await updateStatus()).skippedVersion, NEWEST, 'skipped version');
      await scrollToTop(page, section);
      await shot(page, '125-updates-skipped-light-desktop');
      await section.getByRole('button', { name: 'Undo' }).click();
      await section.getByRole('button', { name: 'Skip this version' }).waitFor();
      expectEqual((await updateStatus()).skippedVersion, null, 'skipped version after Undo');
      await closePage(page);
    });

    await check('keyboard: the automatic check can be turned off and on (dark, desktop)', async () => {
      const page = await openAbout(t, { colorScheme: 'dark' });
      const toggle = updatesSection(page).getByRole('switch', { name: 'Check for updates automatically' });
      expect(await toggle.isChecked(), 'the automatic check is not on by default');
      await toggle.focus();
      await page.keyboard.press('Space');
      await waitUntil(async () => (await updateStatus()).autoCheck === false, 'the setting to be off');
      await scrollToTop(page, updatesSection(page)); // the switch, not under the sticky heading
      await shot(page, '126-updates-auto-check-off-dark-desktop');
      await page.keyboard.press('Space');
      await waitUntil(async () => (await updateStatus()).autoCheck === true, 'the setting to be on again');
      await closePage(page);
    });

    // a manual check within a minute of the last one answers from that one, so wait for the minute to pass
    const wait = availableAt + 62_000 - Date.now();
    if (wait > 0) {
      console.log(`  (waiting ${Math.ceil(wait / 1000)} s so the next check asks the release server again)`);
      await new Promise((r) => setTimeout(r, wait));
    }
    releases.setMode('ratelimit');

    await check('rate limited: says when to try again and disables Check now (light, small)', async () => {
      const page = await openAbout(t, { viewport: SMALL });
      const section = updatesSection(page);
      await section.getByRole('button', { name: 'Check now' }).click();
      await section.getByText(/GitHub is limiting requests from this network/).waitFor();
      expect(await section.getByRole('button', { name: 'Check now' }).isDisabled(), 'Check now is enabled while limited');
      // what was found before stays
      await section.getByText(`Version ${NEWEST} is available.`).waitFor();
      await assertNoHorizontalOverflow(page, 'the About page while rate limited');
      await scrollToTop(page, section);
      await shot(page, '127-updates-rate-limited-light-small');
      await closePage(page);
    });

    await check('nothing was installed and the server kept running', async () => {
      const status = await updateStatus();
      expect(status.state !== 'INSTALLING', 'the server says it is installing');
      expect(!existsSync(join(stagingDir, 'Update-DuskreaderPC.ps1')), 'the updater script was handed over');
      expect(!existsSync(join(stagingDir, 'result.json')), 'an updater result exists');
    });
  } finally {
    // later runs and screenshots shouldn't show the notice
    await graphql(`mutation { setDuskreaderUpdateSettings(input: { skippedVersion: "${NEWEST}" }) { update { state } } }`).catch(
      () => {},
    );
    await releases.close();
  }
}
