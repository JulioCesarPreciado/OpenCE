// The page's side of a site's hub (hub.js): where the hub is, what a
// username may be, a login's return in the page's address, and what the
// hub's answers mean for the page.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { hubAddress, usernameProblem, loginReturn, withoutLoginReturn, accountState, hubClient,
  MAXIMUM_NAME_LENGTH } = require('../site/hub.js');

// a hub whose answers the test gives, in order, and the requests it got
function hubWith(answers) {
  const requests = [];
  const client = hubClient('api', async (url, options) => {
    requests.push({ url, method: options.method, body: options.body ? JSON.parse(options.body) : undefined,
      credentials: options.credentials, cache: options.cache });
    const answer = answers.shift();
    if (!answer) throw new TypeError('no network');
    return { status: answer.status, json: async () => {
      if (answer.json === undefined) throw new SyntaxError('not JSON');
      return answer.json;
    } };
  });
  return { client, requests };
}

test('a hub is a folder beside the page, never another address', () => {
  assert.equal(hubAddress('api'), 'api');
  assert.equal(hubAddress('hub/api'), 'hub/api');
  for (const value of ['', undefined, null, 7, 'https://elsewhere.example/api', '//elsewhere.example', '/api',
    '../api', 'api/', 'api?x=1', 'a b']) {
    assert.equal(hubAddress(value), null, String(value));
  }
});

test('a username is 3 to 11 Latin letters, digits and _ - ., as the game keeps a name', () => {
  for (const name of ['Julio', 'abc', 'El_Jefe-117', 'Ñandú.99', 'abcdefghij' + 'é']) {
    assert.equal(usernameProblem(name), null, name);
  }
  assert.equal(usernameProblem('ab'), 'length');
  assert.equal(usernameProblem('a'.repeat(MAXIMUM_NAME_LENGTH + 1)), 'length');
  for (const name of ['con espacio', 'a|b|c', 'emoji😀', 'ж-кириллица', 'ab\u{1DF00}', undefined]) {
    assert.equal(usernameProblem(name), 'characters', String(name));
  }
});

test('a login\'s return is a code or an error with its state, and leaves the address', () => {
  assert.deepEqual(loginReturn('?code=abc&state=xyz'), { code: 'abc', state: 'xyz' });
  assert.deepEqual(loginReturn('?join=' + 'a'.repeat(64) + '&state=xyz&code=abc'), { code: 'abc', state: 'xyz' });
  assert.deepEqual(loginReturn('?error=access_denied&error_description=no&state=xyz'),
    { error: 'access_denied', state: 'xyz' });
  // (not a return: the page's own parameters)
  for (const search of ['', '?join=abc', '?code=abc', '?state=xyz', '?error=x']) {
    assert.equal(loginReturn(search), null, search);
  }
  assert.equal(withoutLoginReturn('?code=abc&state=xyz'), '');
  assert.equal(withoutLoginReturn('?join=abc&code=abc&state=xyz&play'), '?join=abc&play=');
  assert.equal(withoutLoginReturn('?error=access_denied&error_description=no&state=xyz&room=r'), '?room=r');
  assert.equal(withoutLoginReturn(''), '');
});

test('what the hub says about the account is one of the page\'s states', () => {
  const user = { discord_id: '1', discord_name: 'Julio P.' };
  assert.deepEqual(accountState({ status: 200, json: { user, profile: { username: 'Julio' } } }),
    { state: 'ready', username: 'Julio', discordName: 'Julio P.' });
  assert.deepEqual(accountState({ status: 201, json: { user, profile: { username: 'Julio' } } }).state, 'ready');
  assert.deepEqual(accountState({ status: 200, json: { user, profile: null } }),
    { state: 'profile', discordName: 'Julio P.' });
  // (a username the game would not take is no profile to play with)
  assert.equal(accountState({ status: 200, json: { user, profile: { username: 'x' } } }).state, 'profile');
  assert.deepEqual(accountState({ status: 401, json: { error: 'unauthorized' } }), { state: 'login' });
  assert.deepEqual(accountState({ status: 403, json: { error: 'not_member', discord_name: 'Ana' } }),
    { state: 'not-member', discordName: 'Ana' });
  for (const answer of [{ status: 0, json: null }, { status: 502, json: { error: 'discord_unavailable' } },
    { status: 200, json: null }, { status: 200, json: {} }, { status: 403, json: { error: 'bad_origin' } },
    { status: 404, json: null }]) {
    assert.deepEqual(accountState(answer), { state: 'unreachable' }, JSON.stringify(answer));
  }
});

test('the page asks its own hub, with the browser\'s session and no cache', async () => {
  const { client, requests } = hubWith([{ status: 401, json: { error: 'unauthorized' } }]);
  assert.deepEqual(await client.me(), { state: 'login' });
  assert.deepEqual(requests, [{ url: 'api/me', method: 'GET', body: undefined, credentials: 'same-origin',
    cache: 'no-store' }]);
  // (no network, or an answer that is not JSON)
  assert.deepEqual(await hubWith([]).client.me(), { state: 'unreachable' });
  assert.deepEqual(await hubWith([{ status: 200 }]).client.me(), { state: 'unreachable' });
});

test('a login starts at the address the hub gives, an https one', async () => {
  const { client, requests } = hubWith([
    { status: 200, json: { url: 'https://discord.com/oauth2/authorize?state=s' } },
    { status: 200, json: { url: 'https://discord.com/oauth2/authorize?state=s&prompt=consent' } },
  ]);
  assert.equal(await client.loginAddress(false), 'https://discord.com/oauth2/authorize?state=s');
  assert.deepEqual(requests[0].body, { switch: false });
  assert.match(await client.loginAddress(true), /prompt=consent$/);
  assert.deepEqual(requests[1].body, { switch: true });
  for (const json of [{ url: 'javascript:alert(1)' }, { url: 'http://discord.com/x' }, { url: 7 }, {}, undefined]) {
    assert.equal(await hubWith([{ status: 200, json }]).client.loginAddress(false), null);
  }
  assert.equal(await hubWith([{ status: 502, json: {} }]).client.loginAddress(false), null);
});

test('a login\'s return is handed over once; one the hub does not take starts again', async () => {
  const user = { discord_name: 'Julio P.' };
  const { client, requests } = hubWith([{ status: 200, json: { user, profile: null } }]);
  assert.deepEqual(await client.finishLogin('the-code', 'the-state'), { state: 'profile', discordName: 'Julio P.' });
  assert.deepEqual(requests, [{ url: 'api/auth/finish', method: 'POST', body: { code: 'the-code', state: 'the-state' },
    credentials: 'same-origin', cache: 'no-store' }]);
  assert.deepEqual(await hubWith([{ status: 400, json: { error: 'bad_login' } }]).client.finishLogin('c', 's'),
    { state: 'login', failed: true });
  assert.deepEqual(await hubWith([{ status: 403, json: { error: 'not_member', discord_name: 'Ana' } }])
    .client.finishLogin('c', 's'), { state: 'not-member', discordName: 'Ana' });
  assert.deepEqual(await hubWith([{ status: 502, json: { error: 'discord_unavailable' } }]).client.finishLogin('c', 's'),
    { state: 'unreachable' });
});

test('a username is judged by the page first, then by the hub', async () => {
  // (a name the page itself refuses is not asked about)
  const refused = hubWith([]);
  assert.equal(await refused.client.usernameProblem('ab'), 'length');
  assert.equal(refused.requests.length, 0);

  const { client, requests } = hubWith([
    { status: 200, json: { available: true, reason: null } },
    { status: 200, json: { available: false, reason: 'taken' } },
    { status: 200, json: { available: false, reason: 'something new' } },
    { status: 401, json: { error: 'unauthorized' } },
  ]);
  assert.equal(await client.usernameProblem('Ñandú.99'), null);
  assert.equal(requests[0].url, 'api/profile/check?username=%C3%91and%C3%BA.99');
  assert.equal(await client.usernameProblem('Julio'), 'taken');
  assert.equal(await client.usernameProblem('Julio'), 'unknown');
  assert.equal(await client.usernameProblem('Julio'), 'unknown');
  assert.equal(await client.usernameProblem('Julio'), 'unknown');
});

test('a profile is made with the username, or the page is told why not', async () => {
  const user = { discord_name: 'Julio P.' };
  const made = hubWith([{ status: 201, json: { user, profile: { username: 'Julio' } } }]);
  assert.deepEqual(await made.client.createProfile('Julio'),
    { state: 'ready', username: 'Julio', discordName: 'Julio P.' });
  assert.deepEqual(made.requests[0], { url: 'api/profile', method: 'POST', body: { username: 'Julio' },
    credentials: 'same-origin', cache: 'no-store' });

  assert.deepEqual(await hubWith([{ status: 409, json: { error: 'username_taken' } }]).client.createProfile('Julio'),
    { problem: 'taken' });
  assert.deepEqual(await hubWith([{ status: 422, json: { error: 'username_invalid', reason: 'characters' } }])
    .client.createProfile('Julio'), { problem: 'characters' });
  // the account has a profile already (another tab made it): that one is the player's
  assert.deepEqual(await hubWith([{ status: 409, json: { error: 'profile_exists' } },
    { status: 200, json: { user, profile: { username: 'Jefe' } } }]).client.createProfile('Julio'),
  { state: 'ready', username: 'Jefe', discordName: 'Julio P.' });
  // the session ended meanwhile
  assert.deepEqual(await hubWith([{ status: 401, json: { error: 'unauthorized' } }]).client.createProfile('Julio'),
    { state: 'login' });
  assert.deepEqual(await hubWith([]).client.createProfile('Julio'), { problem: 'unknown' });
  assert.deepEqual(await hubWith([{ status: 500, json: { error: 'internal' } }]).client.createProfile('Julio'),
    { problem: 'unknown' });
});
