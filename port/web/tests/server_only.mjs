// A site whose server's game is the only one it plays (site-config.js's
// serverOnly, port/web/site/app.js) in a headless Chromium:
//
//     node port/web/tests/server_only.mjs dist/halo-web-release
//
// (with Playwright where Node finds it). The site is served as it is; the
// test answers for its site-config.js and its server's file itself, so that
// one copy of the site is tried with the setting on and off, with the server
// there and gone. No game data is needed: the game is not started, and what
// it would be started with is read from the page (gameArguments).

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const site = path.resolve(process.argv[2] || 'build/web/site');
const here = path.dirname(new URL(import.meta.url).pathname);
const sitePort = 8000 + Math.floor(Math.random() * 1000);
const server = spawn('python3', [path.join(here, '../../../tools/web_serve.py'), site, '--port', String(sitePort)],
  { stdio: 'ignore', env: { ...process.env, WEB_SERVE_QUIET: '1' } });
const SITE_INVITE = 'a1'.repeat(32);
const OTHER_INVITE = 'b2'.repeat(32);
const ROOM = 'c3'.repeat(16);

let failures = 0;
function check(what, passed, seen) {
  console.log(`${passed ? 'ok  ' : 'FAIL'} ${what}${passed ? '' : ': ' + JSON.stringify(seen)}`);
  if (!passed) failures++;
}

// a page of the site with the test's own site-config.js, and its server's
// file as serverFile() gives it then (null: no such file)
async function open(browser, serverOnly, serverFile, query) {
  const page = await browser.newPage();
  // Local browser checks must not wait for the public analytics service.
  await page.route('https://nexus.mrbruh.com/**', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: '', headers: { 'Access-Control-Allow-Origin': '*' } }));
  await page.route('**/site-config.js', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: `window.SiteConfig = { name: 'Prueba', serverFile: 'server.json', serverOnly: ${serverOnly}, hub: '' };`,
  }));
  await page.route('**/server.json', (route) => {
    const file = serverFile();
    return file ? route.fulfill({ contentType: 'application/json', body: JSON.stringify(file) }) :
      route.fulfill({ status: 404, body: 'none' });
  });
  page.on('pageerror', (error) => console.log(`page error: ${error}`));
  // (a name the player typed on an earlier visit, which the page puts back
  // as the last step of its start: the page is ready once it shows)
  await page.addInitScript(() => localStorage.setItem('arena-player-name', 'Prueba'));
  await page.goto(`http://localhost:${sitePort}/${query ? '?' + query : ''}`);
  await page.waitForFunction(() => document.querySelector('#player-name').value === 'Prueba', null, { timeout: 60000 });
  return page;
}

const state = (page) => page.evaluate(() => ({
  off: serverOff(),
  canPlay: canPlay(),
  playDisabled: document.querySelector('#play').disabled,
  note: document.querySelector('#play-note').textContent,
  server: document.querySelector('#summary-server').hidden ? null :
    document.querySelector('#summary-server-value').textContent,
  serverBad: document.querySelector('#summary-server').classList.contains('bad'),
  rooms: !document.querySelector('#room-screen').hidden,
  menusAlone: !document.querySelector('#play-menus').hidden,
  room: window.HaloNet.status(),
  args: gameArguments(),
}));

let browser;
try {
  await sleep(1500);
  browser = await chromium.launch();

  console.log('a server-only site, its server off, then on');
  let file = null;
  let page = await open(browser, true, () => file, '');
  // (as a browser that has the maps: only the server is missing)
  await page.evaluate(() => {
    dataReady = true;
    updatePlay();
  });
  let seen = await state(page);
  check('the server is said to be off', seen.off && seen.server === 'Apagado' && seen.serverBad, seen);
  check('Play does not start the game, and says why', !seen.canPlay && seen.playDisabled && /apagado/.test(seen.note),
    seen);
  check('the game would be given no invite', !seen.args.some((arg) => arg.startsWith('halo://')), seen.args);
  file = { invite: `halo://join/${SITE_INVITE}`, name: 'El servidor' };
  const woke = await page.waitForFunction(() => !serverOff(), null, { timeout: 40000 }).then(() => true, () => false);
  seen = await state(page);
  check('the page finds the server once it is on, by itself', woke && seen.server === 'El servidor' && !seen.serverBad,
    seen);
  check('Play then starts the game', seen.canPlay && !seen.playDisabled && seen.note === '', seen);
  check('the game is started with the server\'s invite', seen.args.includes(`halo://join/${SITE_INVITE}`), seen.args);
  await page.close();

  console.log('a server-only site, the address naming another game, a room and the setting');
  page = await open(browser, true, () => ({ invite: SITE_INVITE, name: 'El servidor' }),
    `join=${OTHER_INVITE}&room=${ROOM}&set=HALO_NET_INVITE_GAME_ONLY=0&set=HALO_FOV=90`);
  seen = await state(page);
  check('the server\'s invite, not the address\'s', seen.args.includes(`halo://join/${SITE_INVITE}`) &&
    !seen.args.some((arg) => arg.includes(OTHER_INVITE)), seen.args);
  check('the game is told to play that game alone, whatever the address says',
    seen.args.includes('--HALO_NET_INVITE_GAME_ONLY=1') && !seen.args.includes('--HALO_NET_INVITE_GAME_ONLY=0'),
    seen.args);
  check('the address\'s other settings are still passed', seen.args.includes('--HALO_FOV=90'), seen.args);
  check('and to go through its menus to it', seen.args.includes('--HALO_NET_JOIN_INVITE_AT_START=1'), seen.args);
  check('no room is joined', seen.room === null, seen.room);
  check('the page offers no rooms and no game without the server', !seen.rooms && !seen.menusAlone, seen);
  check('the server is named', seen.server === 'El servidor' && !seen.off, seen);
  await page.close();

  console.log('the same site without the setting');
  page = await open(browser, false, () => ({ invite: SITE_INVITE, name: 'El servidor' }), `join=${OTHER_INVITE}`);
  seen = await state(page);
  check('the address\'s invite wins', seen.args.includes(`halo://join/${OTHER_INVITE}`) &&
    !seen.args.some((arg) => arg.includes(SITE_INVITE)), seen.args);
  check('the game is not told to play one game alone',
    !seen.args.some((arg) => arg.startsWith('--HALO_NET_INVITE_GAME_ONLY')), seen.args);
  check('the page offers rooms', seen.rooms, seen);
  await page.close();
  page = await open(browser, false, () => null, '');
  seen = await state(page);
  check('with no server, nothing says it is off and no row names one', !seen.off && seen.server === null, seen);
  check('and no invite is given: the game\'s own menus', !seen.args.some((arg) => arg.startsWith('halo://')), seen.args);
  await page.close();
} catch (error) {
  console.error(error);
  failures++;
} finally {
  if (browser) await browser.close();
  server.kill('SIGTERM');
}
console.log(failures ? `${failures} failed` : 'server_only: all passed');
process.exitCode = failures ? 1 : 0;
