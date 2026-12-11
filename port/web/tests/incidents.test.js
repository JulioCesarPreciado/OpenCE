// The page's incidents (incidents.js): what they record, that they outlive a
// reload, and how the storage is kept within bounds.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { browser, create, MAXIMUM_INCIDENTS, LOG_LINES, STORAGE_KEY } = require('../site/incidents.js');

const SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) ' +
  'Version/18.2 Safari/605.1.15';
const CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) ' +
  'Chrome/131.0.0.0 Safari/537.36';
const EDGE = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) ' +
  'Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.86';
const FIREFOX = 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) ' +
  'Chrome/131.0.6778.135 Mobile Safari/537.36';

// localStorage's calls, over a Map; limit: the most characters it holds
function storage(limit = Infinity) {
  const items = new Map();
  return {
    items,
    getItem: (key) => (items.has(key) ? items.get(key) : null),
    setItem: (key, value) => {
      if (String(value).length > limit) throw new Error('QuotaExceededError');
      items.set(key, String(value));
    },
    removeItem: (key) => items.delete(key),
  };
}

function recorder(store = storage(), userAgent = SAFARI) {
  let clock = Date.UTC(2026, 11, 11, 23, 0, 0);
  return create(store, { userAgent, build: () => ({ version: '1.2.3', commit: 'abc1234' }), now: () => clock++ });
}

test('the browser and the system come from the user agent', () => {
  assert.deepEqual(browser(SAFARI), { name: 'Safari', version: '18.2', os: 'macOS' });
  assert.deepEqual(browser(CHROME), { name: 'Chrome', version: '131.0.0.0', os: 'macOS' });
  assert.deepEqual(browser(EDGE), { name: 'Edge', version: '131.0.2903.86', os: 'Windows' });
  assert.deepEqual(browser(FIREFOX), { name: 'Firefox', version: '133.0', os: 'Linux' });
  assert.deepEqual(browser(ANDROID), { name: 'Chrome', version: '131.0.6778.135', os: 'Android 14' });
  assert.deepEqual(browser(''), { name: 'other', version: '', os: 'other' });
});

test('an incident keeps the browser, the build, the map and the log\'s last lines', () => {
  const incidents = recorder();
  const log = Array.from({ length: LOG_LINES + 50 }, (_, index) => `line ${index}`);
  incidents.record('stall', 'no frames: the game is in game_frame > game_tick.objects',
    { log, map: 'custom_maps\\rock_bottom', frame: 41230 });
  const [incident] = incidents.list();
  assert.equal(incident.kind, 'stall');
  assert.equal(incident.time, '2026-12-11T23:00:00.000Z');
  assert.deepEqual(incident.browser, { name: 'Safari', version: '18.2', os: 'macOS' });
  assert.deepEqual(incident.build, { version: '1.2.3', commit: 'abc1234' });
  assert.equal(incident.map, 'custom_maps\\rock_bottom');
  assert.equal(incident.frame, 41230);
  assert.equal(incident.log.length, LOG_LINES);
  assert.equal(incident.log.at(-1), `line ${LOG_LINES + 49}`);
});

test('incidents outlive a reload', () => {
  const store = storage();
  recorder(store).record('fatal', 'the game stopped');
  // (the page loaded again: a new recorder over the same storage)
  const again = recorder(store);
  assert.equal(again.list().length, 1);
  assert.equal(again.list()[0].summary, 'the game stopped');
});

test('the same incident twice in a visit is counted, not stored again', () => {
  const incidents = recorder();
  const first = incidents.record('page-error', 'page error: x is undefined');
  const second = incidents.record('page-error', 'page error: x is undefined');
  incidents.record('page-error', 'page error: y is undefined');
  assert.equal(first, second);
  assert.equal(incidents.list().length, 2);
  assert.equal(incidents.list()[0].count, 2);
});

test('a stall is updated when its frames come back, or withdrawn', () => {
  const incidents = recorder();
  const frozen = incidents.record('stall', 'no frames: the game is in render');
  const loading = incidents.record('stall', 'no frames: the game is in network_start_frame > game_load');
  incidents.update(frozen, { recoveredAfterSeconds: 12.5 });
  incidents.withdraw(loading);
  assert.deepEqual(incidents.list().map((each) => [each.summary, each.recoveredAfterSeconds]),
    [['no frames: the game is in render', 12.5]]);
  // (withdrawn, the same stall again is a new incident)
  assert.notEqual(incidents.record('stall', 'no frames: the game is in network_start_frame > game_load'), loading);
});

test('the oldest go first past the limit and when the storage is short', () => {
  const incidents = recorder();
  for (let index = 0; index < MAXIMUM_INCIDENTS + 5; index++) incidents.record('fatal', `error ${index}`);
  assert.equal(incidents.list().length, MAXIMUM_INCIDENTS);
  assert.equal(incidents.list()[0].summary, 'error 5');

  const store = storage(6000);
  const short = recorder(store);
  const log = Array.from({ length: 20 }, (_, index) => `a long line of the log, number ${index}`);
  for (let index = 0; index < 10; index++) short.record('fatal', `error ${index}`, { log });
  const kept = short.list();
  assert.ok(kept.length >= 1 && kept.length < 10);
  assert.equal(kept.at(-1).summary, 'error 9');
  assert.ok(store.items.get(STORAGE_KEY).length <= 6000);
});

test('the download is the incidents, newest first; clear removes them', () => {
  const incidents = recorder();
  incidents.record('fatal', 'first');
  incidents.record('context-lost', 'second');
  assert.deepEqual(JSON.parse(incidents.exported()).incidents.map((each) => each.summary), ['second', 'first']);
  incidents.clear();
  assert.equal(incidents.list().length, 0);
});

test('storage that cannot be read is no incidents', () => {
  const store = storage();
  store.items.set(STORAGE_KEY, '{not json');
  assert.deepEqual(recorder(store).list(), []);
});
