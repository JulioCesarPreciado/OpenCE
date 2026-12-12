// The game's masters.txt from the site's masters.json (masters-file.js):
// the masters master_list.c takes, a line each, and none when the site
// names none.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { mastersFileText, siteMasters, MAXIMUM_MASTERS } = require('../site/masters-file.js');

const KEY = 'ed25519:' + '7d'.repeat(32);
const OTHER = 'ed25519:' + 'a1'.repeat(32);

test('a site master becomes a line of masters.txt, its URL then its key', () => {
  const text = mastersFileText({ masters: [{ url: 'https://master.example.org/', key: KEY }] });
  const lines = text.split('\n').filter((line) => line && !line.startsWith('#'));
  assert.deepEqual(lines, [`https://master.example.org ${KEY}`]);
  assert.ok(text.startsWith('#'), 'a comment says where the file came from');
  assert.ok(text.endsWith('\n'));
});

test('no masters, or no masters.json, makes no file', () => {
  assert.equal(mastersFileText({ masters: [] }), '');
  assert.equal(mastersFileText(null), '');
  assert.equal(mastersFileText({}), '');
});

test('what master_list.c would refuse is left out', () => {
  const masters = siteMasters({
    masters: [
      { url: 'http://master.example.org', key: KEY },
      { url: 'https://master.example.org', key: 'ed25519:short' },
      { url: 'https://master.example.org', key: KEY.toUpperCase() },
      { url: 'https://master example.org', key: KEY },
      { url: 'https://master.example.org?x=1', key: KEY },
      null,
      { url: 'http://127.0.0.1:8090', key: OTHER },
      { url: 'https://good.example.org/path', key: KEY },
    ],
  });
  assert.deepEqual(masters, [
    { url: 'http://127.0.0.1:8090', key: OTHER },
    { url: 'https://good.example.org/path', key: KEY },
  ]);
});

test('at most four masters, as the game reads', () => {
  const many = Array.from({ length: 6 }, (_, index) => ({ url: `https://m${index}.example.org`, key: KEY }));
  assert.equal(siteMasters({ masters: many }).length, MAXIMUM_MASTERS);
  assert.equal(MAXIMUM_MASTERS, 4);
});
