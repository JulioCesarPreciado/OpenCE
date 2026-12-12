/*
The site's hub: a service beside the page (site-config.js's hub names its
folder, "api") that knows who the player is. With one, the page shows
nothing else until the player has logged in with Discord there and has a
profile: a username of their own, which is their name in the game too
(app.js: the hub's screen).

The page asks the hub by fetch alone, never by a link: the service worker
answers a link under the page's address with the page itself (sw.js). So a
login goes: the page asks for Discord's address (POST auth/start, which
gives the browser a cookie with the login's state), the browser goes there,
Discord sends it back to the page with ?code= and ?state=, and the page
hands both over (POST auth/finish), which starts the session: a cookie the
page's scripts cannot read.

What the hub answers (JSON):
  GET  me                        200 {"user":{"discord_name"},"profile":{"username"}|null}
                                 401 (log in), 403 {"error":"not_member","discord_name"}
  POST auth/start {"switch"}     200 {"url"}
  POST auth/finish {"code","state"}   as me; 400: not a login the hub takes
  POST auth/logout
  GET  profile/check?username=   200 {"available","reason"}
  POST profile {"username"}      201 as me; 409 {"error":"username_taken"|"profile_exists"},
                                 422 {"error":"username_invalid","reason"}
*/
(function (root) {
  'use strict';

  const MINIMUM_NAME_LENGTH = 3;
  // (a player's name in the game: MAXIMUM_PLAYER_PROFILE_NAME_LENGTH - 1)
  const MAXIMUM_NAME_LENGTH = 11;
  // what Discord adds to the page's address when it sends a login back
  const LOGIN_RETURN_PARAMETERS = ['code', 'state', 'error', 'error_description'];

  // site-config.js's hub as the folder the page asks: a path beside the
  // page, never another site's address; null when the site names none
  function hubAddress(value) {
    return typeof value === 'string' && /^[\w-]+(\/[\w-]+)*$/.test(value) ? value : null;
  }

  // why a name cannot be a username ('length' or 'characters'), as the hub
  // judges it; null when it can. Latin letters, digits and "_", "-", ".",
  // counted as the game keeps a name: composed, in 16-bit characters.
  function usernameProblem(name) {
    if (typeof name !== 'string') return 'characters';
    const text = name.normalize('NFC');
    if (text.length < MINIMUM_NAME_LENGTH || text.length > MAXIMUM_NAME_LENGTH) return 'length';
    if (text.length !== [...text].length) return 'characters';
    if (!/^[\p{Script=Latin}0-9_.-]+$/u.test(text)) return 'characters';
    return null;
  }

  // what Discord sent the browser back with, from the address's query:
  // {code, state}, or {error, state} when the player said no there; null
  // when the address is not a login's return
  function loginReturn(search) {
    const params = new URLSearchParams(search);
    const state = params.get('state');
    if (!state) return null;
    if (params.get('code')) return { code: params.get('code'), state };
    if (params.get('error')) return { error: params.get('error'), state };
    return null;
  }

  // the address's query without a login's return: what the page keeps
  function withoutLoginReturn(search) {
    const params = new URLSearchParams(search);
    for (const name of LOGIN_RETURN_PARAMETERS) params.delete(name);
    const text = params.toString();
    return text ? `?${text}` : '';
  }

  // What an answer about the account means for the page:
  //   {state: 'ready', username, discordName}   logged in, with a profile
  //   {state: 'profile', discordName}           logged in, no profile yet
  //   {state: 'login'}                          not logged in
  //   {state: 'not-member', discordName}        the account is not in the group's Discord server
  //   {state: 'unreachable'}                    the hub did not answer, or not as a hub
  function accountState(answer) {
    const json = answer.json;
    if ((answer.status === 200 || answer.status === 201) && json && json.user) {
      const discordName = typeof json.user.discord_name === 'string' ? json.user.discord_name : '';
      if (json.profile && typeof json.profile.username === 'string' && !usernameProblem(json.profile.username)) {
        return { state: 'ready', username: json.profile.username, discordName };
      }
      return { state: 'profile', discordName };
    }
    if (answer.status === 401) return { state: 'login' };
    if (answer.status === 403 && json && json.error === 'not_member') {
      return { state: 'not-member', discordName: typeof json.discord_name === 'string' ? json.discord_name : '' };
    }
    return { state: 'unreachable' };
  }

  // the hub at an address, asked with a fetch (the page's own)
  function hubClient(address, fetch) {
    // {status, json}: status 0 when there was no answer
    async function ask(method, path, body) {
      let response;
      try {
        response = await fetch(`${address}/${path}`, {
          method,
          cache: 'no-store',
          credentials: 'same-origin',
          headers: body ? { 'Content-Type': 'application/json' } : undefined,
          body: body ? JSON.stringify(body) : undefined,
        });
      } catch {
        return { status: 0, json: null };
      }
      let json = null;
      try {
        json = await response.json();
      } catch {
        // (not JSON: not a hub's answer)
      }
      return { status: response.status, json };
    }

    return {
      // who the browser is logged in as: an account's state
      async me() {
        return accountState(await ask('GET', 'me'));
      },

      // Discord's address for a login (switchAccount: its own screen, where
      // the player can change accounts); null when the hub gave none
      async loginAddress(switchAccount) {
        const answer = await ask('POST', 'auth/start', { switch: !!switchAccount });
        const url = answer.status === 200 && answer.json ? answer.json.url : null;
        return typeof url === 'string' && /^https:\/\/[^\s]+$/.test(url) ? url : null;
      },

      // a login's return handed over: the account's state ('login' with
      // failed when the hub did not take it: the login starts again)
      async finishLogin(code, state) {
        const answer = await ask('POST', 'auth/finish', { code, state });
        if (answer.status === 400) return { state: 'login', failed: true };
        return accountState(answer);
      },

      async logout() {
        await ask('POST', 'auth/logout', {});
      },

      // why a username cannot be had: 'length', 'characters', 'taken';
      // 'unknown' when the hub could not say; null when it is free
      async usernameProblem(name) {
        const problem = usernameProblem(name);
        if (problem) return problem;
        const answer = await ask('GET', 'profile/check?username=' + encodeURIComponent(name));
        if (answer.status !== 200 || !answer.json) return 'unknown';
        if (answer.json.available === true) return null;
        return ['length', 'characters', 'taken'].includes(answer.json.reason) ? answer.json.reason : 'unknown';
      },

      // the profile made: the account's state; or {problem} when the name
      // cannot be had ('length', 'characters', 'taken', 'unknown')
      async createProfile(name) {
        const answer = await ask('POST', 'profile', { username: name });
        const error = answer.json ? answer.json.error : null;
        if (answer.status === 409 && error === 'username_taken') return { problem: 'taken' };
        if (answer.status === 422) {
          return { problem: ['length', 'characters'].includes(answer.json && answer.json.reason) ?
            answer.json.reason : 'unknown' };
        }
        // (the account already has one: another tab's)
        if (answer.status === 409 && error === 'profile_exists') return accountState(await ask('GET', 'me'));
        if (answer.status === 201 || answer.status === 401 || answer.status === 403) return accountState(answer);
        return { problem: 'unknown' };
      },
    };
  }

  const api = { MINIMUM_NAME_LENGTH, MAXIMUM_NAME_LENGTH, LOGIN_RETURN_PARAMETERS, hubAddress, usernameProblem, loginReturn,
    withoutLoginReturn, accountState, hubClient };
  root.HaloHub = api;
  if (typeof module !== 'undefined') module.exports = api;
})(globalThis);
