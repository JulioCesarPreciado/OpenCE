/*
The page's incidents: what went wrong in a game (its frames stopped, the
WebGL context was lost, the page or the game stopped with an error), kept in
the browser's localStorage so that they outlive the reload that follows,
each with the browser, the system, the build, the map and the log's last
lines: to tell what happens in which browser. app.js records them; the
"Datos guardados" screen counts them, downloads them as JSON and deletes
them. Nothing leaves the browser.

Each incident is recorded as it happens (a frozen game is reloaded, not
waited for), and app.js updates it (frames came back after a while) or
withdraws it (they stopped for a map loading). The same incident twice in
one visit is counted, not stored again. The oldest go first past
MAXIMUM_INCIDENTS, or when the storage is short.
*/
(function (root) {
  'use strict';

  const STORAGE_KEY = 'opence-incidents';
  const MAXIMUM_INCIDENTS = 30;
  const LOG_LINES = 200;
  const MAXIMUM_LINE_LENGTH = 500;
  // (localStorage holds about 5 MB of UTF-16 in every browser: a third of it)
  const MAXIMUM_CHARACTERS = 1500000;

  // the browser and the system a user agent names: { name, version, os }
  function browser(userAgent) {
    const agent = String(userAgent || '');
    const match = (pattern) => {
      const found = agent.match(pattern);
      return found ? found[1] : '';
    };
    let name = 'other';
    let version = '';
    // (the order matters: Edge and Opera say Chrome too, Chrome says Safari)
    if (/Edg(e|A|iOS)?\//.test(agent)) {
      name = 'Edge';
      version = match(/Edg(?:e|A|iOS)?\/([\d.]+)/);
    } else if (/OPR\//.test(agent)) {
      name = 'Opera';
      version = match(/OPR\/([\d.]+)/);
    } else if (/(Firefox|FxiOS)\//.test(agent)) {
      name = 'Firefox';
      version = match(/(?:Firefox|FxiOS)\/([\d.]+)/);
    } else if (/(Chrome|CriOS|Chromium)\//.test(agent)) {
      name = 'Chrome';
      version = match(/(?:Chrome|CriOS|Chromium)\/([\d.]+)/);
    } else if (/Safari\//.test(agent) && /Version\//.test(agent)) {
      name = 'Safari';
      version = match(/Version\/([\d.]+)/);
    }
    let os = 'other';
    if (/iPhone|iPad|iPod/.test(agent)) os = 'iOS';
    else if (/Android/.test(agent)) os = 'Android ' + match(/Android ([\d.]+)/);
    // (macOS's version is frozen at 10.15.7 in every browser's user agent)
    else if (/Mac OS X|Macintosh/.test(agent)) os = 'macOS';
    else if (/Windows/.test(agent)) os = 'Windows';
    else if (/CrOS/.test(agent)) os = 'ChromeOS';
    else if (/Linux/.test(agent)) os = 'Linux';
    return { name, version, os: os.trim() };
  }

  // storage: localStorage, or anything with getItem and setItem (the tests');
  // environment: { userAgent, build() (the build's version.json), now() }
  function create(storage, environment) {
    const now = environment.now || (() => Date.now());
    // (this visit's incidents by kind and summary: counted, not stored again)
    const seen = new Map();

    function read() {
      try {
        const list = JSON.parse(storage.getItem(STORAGE_KEY) || '[]');
        return Array.isArray(list) ? list : [];
      } catch {
        return [];
      }
    }

    function write(list) {
      while (list.length > MAXIMUM_INCIDENTS) list.shift();
      for (;;) {
        const text = JSON.stringify(list);
        if (text.length <= MAXIMUM_CHARACTERS || list.length <= 1) {
          try {
            storage.setItem(STORAGE_KEY, text);
            return true;
          } catch {
            // (the storage is short: the oldest go first)
            if (list.length <= 1) return false;
          }
        }
        list.shift();
      }
    }

    function change(id, apply) {
      const list = read();
      const incident = list.find((each) => each.id === id);
      if (!incident) return false;
      apply(incident, list);
      return write(list);
    }

    // kind: 'stall', 'context-lost', 'page-error', 'fatal'; summary: a line
    // saying what; details: { log (lines), map, frame }. Returns its id.
    function record(kind, summary, details = {}) {
      const key = kind + '\n' + summary;
      const time = new Date(now()).toISOString();
      if (seen.has(key)) {
        const id = seen.get(key);
        if (change(id, (incident) => {
          incident.count = (incident.count || 1) + 1;
          incident.lastTime = time;
        })) {
          return id;
        }
      }
      const id = `${now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      const build = environment.build ? environment.build() : null;
      const incident = {
        id,
        time,
        kind,
        summary: String(summary).slice(0, MAXIMUM_LINE_LENGTH),
        browser: browser(environment.userAgent),
        userAgent: String(environment.userAgent || ''),
        build: build ? { version: build.version || null, commit: build.commit || null } : null,
        map: details.map || null,
        frame: Number.isFinite(details.frame) ? details.frame : null,
        count: 1,
        log: (details.log || []).slice(-LOG_LINES).map((line) => String(line).slice(0, MAXIMUM_LINE_LENGTH)),
      };
      const list = read();
      list.push(incident);
      write(list);
      seen.set(key, id);
      return id;
    }

    function update(id, fields) {
      return change(id, (incident) => Object.assign(incident, fields));
    }

    function withdraw(id) {
      for (const [key, value] of seen) {
        if (value === id) seen.delete(key);
      }
      return change(id, (incident, list) => list.splice(list.indexOf(incident), 1));
    }

    function clear() {
      seen.clear();
      try {
        storage.removeItem(STORAGE_KEY);
      } catch {
        // (nothing to remove)
      }
    }

    // what the download is: the incidents, newest first
    function exported() {
      return JSON.stringify({ incidents: read().reverse() }, null, 2) + '\n';
    }

    return { record, update, withdraw, clear, list: read, exported };
  }

  const api = { STORAGE_KEY, MAXIMUM_INCIDENTS, LOG_LINES, browser, create };
  root.HaloIncidents = api;
  if (typeof module !== 'undefined') module.exports = api;
})(globalThis);
