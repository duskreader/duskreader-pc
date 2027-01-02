// Browser checks of feature 15, phone sync (docs/SYNC.md section 6): Settings → Phone sync is used with the keyboard
// only, in dark mode and a 390 px window, to turn sync on and make a pairing code; a made-up phone in Node (the JSON
// sync API over HTTPS, pinning the certificate fingerprint read from the page) pairs with the code and syncs a bookmark,
// a note and a small generated PNG, which then show on the series page; after Unpair the phone is refused. Run last
// from runPcFeatureChecks in pc-features.mjs; it turns sync off again at the end. Screenshots 128 to 136.
//
// Copyright (C) Contributors to the Duskreader project
//
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { createHash, randomUUID } from 'node:crypto';
import { request } from 'node:https';
import { createServer } from 'node:net';

import { graphql, serverUrl } from './environment.mjs';
import { DESKTOP, makePng, SMALL } from './pc-features.mjs';

/** A free port for the sync listener; 4591, the default, may be taken on the test machine. */
const SYNC_PORT = Number(process.env.DR_E2E_SYNC_PORT ?? 4603);
const PHONE_NAME = 'Made-up phone';
const NEW_PHONE_NAME = 'Made-up tablet';
const NOTE_TEXT = 'Synced from a made-up phone: the garden gate.';
/** A chapter of Quiet Garden without a bookmark or note from the earlier groups (chapter 1 has images of theirs). */
const CHAPTER = 2;

const STATUS_QUERY = `{ duskreaderSyncStatus { enabled listening httpsPort allowUnencrypted certificateFingerprint
  pairRefusal events { type device text } } }`;

const syncStatus = async () => (await graphql(STATUS_QUERY)).duskreaderSyncStatus;

const SAVED_QUERY = `query ($id: Int!) {
  duskreaderSaved(mangaId: $id) {
    bookmarks { chapterNumber sceneId typeIds }
    notes { chapterNumber text }
    images { chapterNumber url page }
  }
}`;

const savedOf = async (mangaId) => (await graphql(SAVED_QUERY, { id: mangaId })).duskreaderSaved;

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

/**
 * A made-up phone: calls the sync API on the HTTPS listener and trusts an answer only when the certificate's SHA-256
 * is the fingerprint the page showed, as a real phone pins it.
 */
function makePhone(pinnedFingerprint) {
  let token = null;

  const call = (method, path, { json, body, contentType } = {}) =>
    new Promise((resolve, reject) => {
      const data = json !== undefined ? Buffer.from(JSON.stringify(json)) : body;
      const headers = {};
      if (data) {
        headers['Content-Type'] = contentType ?? 'application/json';
        headers['Content-Length'] = data.length;
      }
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      const req = request(
        {
          host: '127.0.0.1',
          port: SYNC_PORT,
          path: `/api/v1/duskreader/sync${path}`,
          method,
          headers,
          agent: false,
          // the PC's certificate is its own, for an IP address: pinned below instead
          rejectUnauthorized: false,
          checkServerIdentity: () => undefined,
        },
        (res) => {
          const fingerprint = res.socket.getPeerCertificate().fingerprint256;
          const chunks = [];
          res.on('data', (chunk) => chunks.push(chunk));
          res.on('end', () => {
            if (fingerprint !== pinnedFingerprint) {
              reject(new Error(`the certificate ${fingerprint} isn't the pinned ${pinnedFingerprint}`));
              return;
            }
            const text = Buffer.concat(chunks).toString('utf8');
            let parsed = null;
            try {
              parsed = text ? JSON.parse(text) : null;
            } catch {
              parsed = text;
            }
            resolve({ status: res.statusCode, body: parsed });
          });
        },
      );
      req.on('error', reject);
      if (data) {
        req.write(data);
      }
      req.end();
    });

  return {
    call,
    async pair(code) {
      const answer = await call('POST', '/pair', { json: { code, name: PHONE_NAME, allowUnencrypted: false } });
      if (answer.status === 200) {
        token = answer.body.token;
      }
      return answer;
    },
    pull: (cursor) => call('POST', '/pull', { json: { cursor, clientTime: Date.now(), limit: 500 } }),
    push: (cursor, changes) => call('POST', '/push', { json: { cursor, clientTime: Date.now(), changes } }),
    putImage: (sha256, bytes) => call('PUT', `/images/${sha256}`, { body: bytes, contentType: 'image/png' }),
  };
}

const syncPage = (t, options) => t.openPage(options);

async function openPhoneSync(t, options) {
  const page = await syncPage(t, options);
  await page.goto(`${serverUrl()}/settings/phone-sync`);
  await page.getByRole('heading', { name: 'Pair a phone', exact: true }).waitFor();
  return page;
}

const syncSwitch = (page) => page.getByRole('switch', { name: 'Phone sync', exact: true });
const pairButton = (page) => page.getByRole('button', { name: /^(Pair a phone|Make a new code)$/ });
const QR_NAME = 'QR code to scan with the phone';
const pairedPhones = (page) => page.getByRole('region', { name: 'Paired phones', exact: true });

/**
 * @param t the test helpers of run.mjs (check, expect, expectEqual, openPage, closePage, shot…)
 * @param ctx the test library and page helpers (ids, openSeries…)
 */
export async function syncChecks(t, ctx) {
  const { check, expect, expectEqual, closePage, shot, scrollToTop, assertNoHorizontalOverflow } = t;
  const { ids, openSeries } = ctx;
  console.log('Phone sync');

  const garden = ids['Quiet Garden'];
  const { manga } = await graphql(`query ($id: Int!) { manga(id: $id) { url sourceId title } }`, { id: garden });
  const entry = { source: manga.sourceId, url: manga.url, title: manga.title };
  const png = makePng(200, 280, [70, 130, 90]);
  const sha256 = createHash('sha256').update(png).digest('hex');
  let code = null;
  let fingerprint = null;
  let phone = null;
  let cursor = 0;
  const before = await savedOf(garden);
  const imagesOf = (saved) => saved.images.filter((i) => i.chapterNumber === CHAPTER);

  try {
    await check('Settings lists "Phone sync"; it is off by default and says the data stays on your own devices', async () => {
      const page = await syncPage(t, { viewport: DESKTOP });
      await page.goto(`${serverUrl()}/settings/duskreader-import`);
      await page.getByRole('link', { name: 'Phone sync', exact: true }).click();
      await page.waitForURL(/\/settings\/phone-sync$/);
      await page.getByRole('heading', { name: 'Pair a phone', exact: true }).waitFor();
      expect(!(await syncSwitch(page).isChecked()), 'sync is on by default');
      await page.getByText('Phone sync is off. No phone can sync with this PC.', { exact: true }).waitFor();
      await page.getByText('No other server is involved.', { exact: false }).waitFor();
      // the test server has no login and listens on 127.0.0.1 only
      await page.getByText('No login is set up for this server, so anyone on the same network', { exact: false }).waitFor();
      await page.getByText('The server listens only on this computer (127.0.0.1)', { exact: false }).waitFor();
      await page.getByText('Turn on phone sync first.', { exact: true }).waitFor();
      expect(await pairButton(page).isDisabled(), 'a code can be made while sync is off');
      await pairedPhones(page).getByText('No phone is paired yet.', { exact: true }).waitFor();
      await shot(page, '128-phone-sync-off-light-desktop');
      await closePage(page);
    });

    await check('keyboard only (dark, small window): set the port, turn sync on and make a pairing code', async () => {
      const page = await openPhoneSync(t, { viewport: SMALL, colorScheme: 'dark' });
      const portField = page.getByRole('textbox', { name: 'HTTPS port', exact: true });
      await portField.focus();
      await page.keyboard.press('ControlOrMeta+A');
      await page.keyboard.type(String(SYNC_PORT));
      await page.keyboard.press('Enter');
      await waitUntil(async () => (await syncStatus()).httpsPort === SYNC_PORT, 'the new port');

      await syncSwitch(page).focus();
      await page.keyboard.press('Space');
      await page
        .getByText(`On. Phones can sync with this PC over HTTPS, on port ${SYNC_PORT}.`, { exact: true })
        .waitFor({ timeout: 20_000 });
      const status = await syncStatus();
      expectEqual([status.enabled, status.listening], [true, true], 'sync on and listening');
      expect(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(status.certificateFingerprint ?? ''), 'no fingerprint');

      await pairButton(page).focus();
      await page.keyboard.press('Enter');
      const output = page.getByRole('status', { name: 'Pairing code', exact: true });
      await output.waitFor();
      code = (await output.innerText()).trim();
      expect(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(code), `the code reads ${code}`);
      expect(
        await page.evaluate(() => document.activeElement?.textContent?.includes('Pairing code') ?? false),
        'the focus did not move to the code',
      );
      const timer = await page.getByRole('timer').innerText();
      expect(/^Time left: (10:00|9:[0-5]\d)$/.test(timer), `the countdown reads ${timer}`);
      // the fingerprint for the phone, as a person would compare it, in lines of 8 pairs
      const shown = await page.getByLabel('Certificate fingerprint for the phone', { exact: true }).innerText();
      fingerprint = shown.split(/\s+/).filter(Boolean).join(':');
      expectEqual(fingerprint, status.certificateFingerprint, 'the fingerprint on the page');
      expectEqual(shown.trim().split('\n').length, 4, 'lines of the fingerprint');
      await page.getByText('None a phone could use: the server listens only on this computer.', { exact: true }).waitFor();
      expectEqual(await page.getByRole('img', { name: QR_NAME, exact: true }).count(), 0, 'QR codes without an address');
      await page.getByRole('button', { name: 'Make a new code', exact: true }).waitFor();
      await assertNoHorizontalOverflow(page, 'the phone sync page');
      await scrollToTop(page, page.getByRole('heading', { name: 'Pair a phone', exact: true }));
      await shot(page, '129-phone-sync-code-dark-small');

      // the made-up phone pairs while the page is open; the page notices by itself
      phone = makePhone(fingerprint);
      const wrong = await phone.call('POST', '/pair', { json: { code: 'AAAA-AAAA', name: PHONE_NAME } });
      expectEqual([wrong.status, wrong.body?.error], [401, 'wrong-code'], 'a wrong code');
      const paired = await phone.pair(code.toLowerCase().replace('-', ' '));
      expectEqual(paired.status, 200, `pairing (${JSON.stringify(paired.body)})`);
      expect(typeof paired.body.token === 'string' && paired.body.token.length >= 40, 'no token');
      await page
        .getByRole('status')
        .filter({ hasText: `"${PHONE_NAME}" is paired. It syncs on its own from now on.` })
        .waitFor({ timeout: 15_000 });
      await pairedPhones(page).getByRole('listitem', { name: PHONE_NAME, exact: true }).waitFor();
      await assertNoHorizontalOverflow(page, 'the phone sync page with a paired phone');
      await shot(page, '130-phone-sync-paired-dark-small');
      await closePage(page);
    });

    await check('the code works once', async () => {
      expect(code && phone, 'no code or phone from the check before');
      const again = await makePhone(fingerprint).pair(code);
      expectEqual([again.status, again.body?.error], [401, 'used-code'], 'the code used again');
    });

    await check('after 10 minutes the code is shown as expired, and a new one can be made', async () => {
      const page = await syncPage(t, { viewport: SMALL, colorScheme: 'dark' });
      await page.clock.install();
      await page.goto(`${serverUrl()}/settings/phone-sync`);
      await pairButton(page).click();
      const output = page.getByRole('status', { name: 'Pairing code', exact: true });
      await output.waitFor();
      await page.clock.fastForward('10:01');
      await page.getByRole('status').filter({ hasText: 'This code has expired. Make a new code.' }).waitFor();
      expectEqual(await page.getByRole('timer').count(), 0, 'countdowns after the time is up');
      expect(!(await pairButton(page).isDisabled()), 'no new code can be made');
      await closePage(page);
    });

    await check('with an address for the phone, a QR code is shown on white (dark, small window)', async () => {
      const page = await syncPage(t, { viewport: SMALL, colorScheme: 'dark' });
      // the test server listens on 127.0.0.1 only, so the addresses are put in here
      await page.route('**/api/graphql', async (route) => {
        let body;
        try {
          body = route.request().postDataJSON();
        } catch {
          body = undefined;
        }
        if (body?.operationName !== 'CREATE_DUSKREADER_PAIRING_CODE') {
          await route.continue();
          return;
        }
        const response = await route.fetch();
        const json = await response.json();
        const made = json.data.createDuskreaderPairingCode.pairingCode;
        made.addresses = ['https://192.168.1.20:4591', 'https://100.64.0.7:4591'];
        made.qrText = JSON.stringify({ ...JSON.parse(made.qrText), addresses: made.addresses });
        await route.fulfill({ response, json });
      });
      await page.goto(`${serverUrl()}/settings/phone-sync`);
      await pairButton(page).click();
      const qr = page.getByRole('img', { name: QR_NAME, exact: true });
      await qr.waitFor();
      const box = await qr.boundingBox();
      expect(box.width >= 200 && Math.abs(box.width - box.height) < 1, `the QR code is ${box.width} x ${box.height}`);
      const around = await qr.evaluate((svg) => getComputedStyle(svg.parentElement).backgroundColor);
      expectEqual(around, 'rgb(255, 255, 255)', 'the colour around the QR code');
      await assertNoHorizontalOverflow(page, 'the phone sync page with a QR code');
      await qr.scrollIntoViewIfNeeded();
      await shot(page, '137-phone-sync-qr-dark-small');
      await closePage(page);
    });

    await check('the made-up phone syncs a bookmark, a note and a PNG over HTTPS', async () => {
      expect(phone, 'no paired phone');
      const pulled = await phone.pull(0);
      expectEqual(pulled.status, 200, `the first pull (${JSON.stringify(pulled.body)})`);
      cursor = pulled.body.cursor;
      const syncId = randomUUID();
      const pushed = await phone.push(cursor, [
        { kind: 'bookmark', entry, id: { chapterNumber: CHAPTER, sceneId: 0, type: '' }, value: {}, deleted: false, updatedAt: Date.now() },
        { kind: 'note', entry, id: { chapterNumber: CHAPTER }, value: { text: NOTE_TEXT }, deleted: false, updatedAt: Date.now() },
        {
          kind: 'image',
          entry,
          id: { syncId },
          value: {
            sha256,
            fileType: 'png',
            chapterNumber: CHAPTER,
            page: 1,
            pageOffset: 0,
            crop: { left: 0, top: 0, right: 1, bottom: 1 },
            flipped: false,
            createdAt: Date.now(),
          },
          deleted: false,
          updatedAt: Date.now(),
        },
      ]);
      expectEqual(pushed.status, 200, `the push (${JSON.stringify(pushed.body)})`);
      expectEqual(pushed.body.refused, [], 'refused records');
      expectEqual(pushed.body.needFiles, [sha256], 'files the PC asks for');
      cursor = pushed.body.cursor;
      const missing = await phone.call('POST', '/images/missing', { json: { hashes: [sha256] } });
      expectEqual(missing.body?.missing, [sha256], 'missing images');
      const put = await phone.putImage(sha256, png);
      expectEqual(put.status, 204, `the image upload (${JSON.stringify(put.body)})`);
      const saved = await savedOf(garden);
      expectEqual(
        saved.bookmarks.filter((b) => b.chapterNumber === CHAPTER).map((b) => [b.chapterNumber, b.sceneId, b.typeIds.length]),
        [[CHAPTER, '0', 1]],
        'the synced bookmark',
      );
      expectEqual(
        saved.notes.filter((n) => n.chapterNumber === CHAPTER),
        [{ chapterNumber: CHAPTER, text: NOTE_TEXT }],
        'the synced note',
      );
      const known = new Set(imagesOf(before).map((i) => i.url));
      const added = imagesOf(saved).filter((i) => !known.has(i.url));
      expectEqual(added.length, 1, 'synced images');
      const file = await fetch(`${serverUrl()}${added[0].url}`);
      const bytes = Buffer.from(await file.arrayBuffer());
      expectEqual(createHash('sha256').update(bytes).digest('hex'), sha256, 'the stored image file');
      const pulledBack = await phone.pull(cursor);
      expectEqual(pulledBack.status, 200, 'the pull after the push');
      expect(
        !pulledBack.body.records.some((r) => r.kind === 'note' && r.entry?.url === entry.url),
        'the phone got its own note back',
      );
    });

    await check('the synced bookmark, note and image show on the series page', async () => {
      const page = await t.openPage({ viewport: { width: 1440, height: 1200 }, colorScheme: 'dark' });
      await openSeries(page, garden);
      await page.getByRole('button', { name: `Remove "Favorite" from chapter ${CHAPTER}`, exact: true }).waitFor();
      const count = imagesOf(before).length + 1;
      await page.getByRole('button', { name: `Images of chapter ${CHAPTER} (${count})`, exact: true }).click();
      const dialog = page.getByRole('dialog', { name: `Chapter ${CHAPTER}`, exact: true });
      const note = dialog.getByRole('textbox', { name: `Note for chapter ${CHAPTER}`, exact: true });
      await note.waitFor();
      expectEqual(await note.inputValue(), NOTE_TEXT, 'the note in the dialog');
      await page.waitForFunction(
        () => [...document.querySelectorAll('[role="dialog"] li img')].some((img) => img.complete && img.naturalWidth > 0),
      );
      await shot(page, '131-synced-bookmark-note-image-dark-desktop');
      await closePage(page);
    });

    await check('the page lists the phone with its last sync, and the events (light, small window)', async () => {
      const page = await openPhoneSync(t, { viewport: SMALL });
      const item = pairedPhones(page).getByRole('listitem', { name: PHONE_NAME, exact: true });
      await item.getByText(/^Last sync: /).waitFor();
      await item.getByText(/^Last seen at .*127\.0\.0\.1/).waitFor();
      const events = page.getByRole('list', { name: 'Recent sync events', exact: true });
      await events.getByText(/^Received \d+ changes?/).first().waitFor();
      await events.getByText(PHONE_NAME, { exact: false }).first().waitFor();
      const { events: serverEvents } = await syncStatus();
      expect(serverEvents.some((e) => e.type === 'paired' && e.device === PHONE_NAME), 'no "paired" event');
      expect(serverEvents.some((e) => e.type === 'synced'), 'no "synced" event');
      await assertNoHorizontalOverflow(page, 'the phone sync page');
      await scrollToTop(page, page.getByRole('heading', { name: 'Recent sync events', exact: true }));
      await shot(page, '132-phone-sync-events-light-small');

      // renamed with the keyboard
      await item.getByRole('button', { name: `Rename ${PHONE_NAME}`, exact: true }).focus();
      await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog', { name: 'Rename phone', exact: true });
      await dialog.getByRole('textbox', { name: 'Phone name', exact: true }).waitFor();
      await page.keyboard.press('ControlOrMeta+A');
      await page.keyboard.press('Backspace');
      await dialog.getByText('Enter a name.', { exact: true }).waitFor();
      await page.keyboard.type(NEW_PHONE_NAME);
      await page.keyboard.press('Enter');
      await dialog.waitFor({ state: 'hidden' });
      await pairedPhones(page).getByRole('listitem', { name: NEW_PHONE_NAME, exact: true }).waitFor();
      await closePage(page);
    });

    await check('Unpair asks first; afterwards the phone is refused and nothing it synced is gone', async () => {
      const page = await openPhoneSync(t, { viewport: SMALL, colorScheme: 'dark' });
      const item = pairedPhones(page).getByRole('listitem', { name: NEW_PHONE_NAME, exact: true });
      await item.getByRole('button', { name: `Unpair ${NEW_PHONE_NAME}`, exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Unpair phone', exact: true });
      await dialog.getByText(`Unpair "${NEW_PHONE_NAME}"? It can't sync until it is paired again.`, { exact: false }).waitFor();
      // Cancel has the focus, so Enter by mistake keeps the phone
      await page.keyboard.press('Enter');
      await dialog.waitFor({ state: 'hidden' });
      await item.waitFor();
      expectEqual((await phone.pull(cursor)).status, 200, 'a pull after Cancel');

      await item.getByRole('button', { name: `Unpair ${NEW_PHONE_NAME}`, exact: true }).click();
      await dialog.waitFor();
      await shot(page, '133-phone-sync-unpair-dark-small');
      await dialog.getByRole('button', { name: 'Unpair', exact: true }).click();
      await pairedPhones(page).getByText('No phone is paired yet.', { exact: true }).waitFor();
      const refused = await phone.pull(cursor);
      expectEqual([refused.status, refused.body?.error], [401, 'unknown-token'], 'a pull after Unpair');
      const saved = await savedOf(garden);
      expectEqual(
        saved.notes.filter((n) => n.chapterNumber === CHAPTER),
        [{ chapterNumber: CHAPTER, text: NOTE_TEXT }],
        'the note after Unpair',
      );
      expectEqual(imagesOf(saved).length, imagesOf(before).length + 1, 'images after Unpair');
      await page
        .getByRole('list', { name: 'Recent sync events', exact: true })
        .getByText('Unpaired on the PC', { exact: true })
        .first()
        .waitFor();
      await closePage(page);
    });

    await check('"Allow unencrypted sync" warns and asks first; Cancel keeps it off', async () => {
      const page = await openPhoneSync(t, { viewport: DESKTOP });
      const option = page.getByRole('switch', { name: 'Allow unencrypted sync', exact: true });
      await page.getByText('Without encryption, anyone on the same Wi-Fi could read the synced data', { exact: false }).waitFor();
      await option.focus();
      await page.keyboard.press('Space');
      const dialog = page.getByRole('dialog', { name: 'Allow unencrypted sync?', exact: true });
      await dialog.waitFor();
      await shot(page, '134-phone-sync-unencrypted-warning-light-desktop');
      await page.keyboard.press('Enter'); // Cancel has the focus
      await dialog.waitFor({ state: 'hidden' });
      expect(!(await option.isChecked()), 'Cancel allowed unencrypted sync');
      expectEqual((await syncStatus()).allowUnencrypted, false, 'unencrypted sync after Cancel');

      await option.click();
      await dialog.getByRole('button', { name: 'Allow unencrypted sync', exact: true }).click();
      await waitUntil(async () => (await syncStatus()).allowUnencrypted, 'unencrypted sync allowed');
      await waitUntil(() => option.isChecked(), 'the switch to show it');
      await option.click();
      await waitUntil(async () => !(await syncStatus()).allowUnencrypted, 'unencrypted sync off again');
      await closePage(page);
    });

    await check('without a login, pairing from another computer is refused with an explanation (small window)', async () => {
      const page = await syncPage(t, { viewport: SMALL });
      // the test browser runs on the PC itself, so the server's answer for another computer is put in here
      await page.route('**/api/graphql', async (route) => {
        let body;
        try {
          body = route.request().postDataJSON();
        } catch {
          body = undefined;
        }
        if (body?.operationName !== 'GET_DUSKREADER_SYNC_STATUS') {
          await route.continue();
          return;
        }
        const response = await route.fetch();
        const json = await response.json();
        json.data.duskreaderSyncStatus.pairRefusal = 'NOT_FROM_THIS_PC';
        await route.fulfill({ response, json });
      });
      await page.goto(`${serverUrl()}/settings/phone-sync`);
      await page
        .getByText('so a phone can only be paired from a browser on this PC itself', { exact: false })
        .waitFor();
      expect(await pairButton(page).isDisabled(), 'a code can be made from another computer');
      await assertNoHorizontalOverflow(page, 'the phone sync page');
      await scrollToTop(page, page.getByRole('heading', { name: 'Pair a phone', exact: true }));
      await shot(page, '135-phone-sync-not-from-this-pc-light-small');
      await closePage(page);
    });

    await check("a port that is in use shows why phones can't reach the PC, and another port works again", async () => {
      const busyPort = SYNC_PORT + 1;
      const busy = createServer();
      await new Promise((resolve, reject) => {
        busy.once('error', reject);
        busy.listen(busyPort, '127.0.0.1', resolve);
      });
      try {
        const page = await openPhoneSync(t, { viewport: SMALL });
        const portField = page.getByRole('textbox', { name: 'HTTPS port', exact: true });
        await portField.fill(String(busyPort));
        await page.getByRole('button', { name: 'Save port', exact: true }).click();
        const problem = page.getByRole('status').filter({ hasText: "Phone sync is on, but phones can't reach it:" });
        await problem.waitFor({ timeout: 20_000 });
        expect((await problem.innerText()).includes(String(busyPort)), `the message doesn't name the port: ${await problem.innerText()}`);
        expectEqual((await syncStatus()).listening, false, 'listening on a port in use');
        await problem.scrollIntoViewIfNeeded();
        await shot(page, '136-phone-sync-port-in-use-light-small');
        await portField.fill(String(SYNC_PORT));
        await page.getByRole('button', { name: 'Save port', exact: true }).click();
        await page
          .getByText(`On. Phones can sync with this PC over HTTPS, on port ${SYNC_PORT}.`, { exact: true })
          .waitFor({ timeout: 20_000 });
        await closePage(page);
      } finally {
        await new Promise((resolve) => busy.close(resolve));
      }
    });

    await check('turning sync off stops the listener', async () => {
      const page = await openPhoneSync(t, { viewport: DESKTOP });
      await syncSwitch(page).focus();
      await page.keyboard.press('Space');
      await page.getByText('Phone sync is off. No phone can sync with this PC.', { exact: true }).waitFor();
      expectEqual((await syncStatus()).listening, false, 'listening after sync was turned off');
      const stopped = await makePhone(fingerprint)
        .pull(0)
        .then(
          () => 'answered',
          (e) => e.code ?? e.message,
        );
      expect(stopped !== 'answered', 'the HTTPS listener still answers');
      await closePage(page);
    });
  } finally {
    // later runs and groups see the defaults again
    await graphql(
      'mutation { setDuskreaderSyncSettings(input: { enabled: false, allowUnencrypted: false, httpsPort: 4591 }) { result } }',
    );
  }
}
