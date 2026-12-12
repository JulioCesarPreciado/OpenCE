/*
The game's masters.txt from this copy of the site's masters.json. The game
in the browser reads masters.txt beside its config.toml, as the native
builds do (port/linux/src/master_list.c): the master servers its server
browser asks, and the ones it links a Discord account with and shows a pass
of. The browser's storage has no such file unless the page writes it, so
app.js writes one from masters.json before the game starts, and takes it
away again when masters.json names none (the game then asks the official
masters, built in).

masters.json: {"masters":[{"url":"https://…","key":"ed25519:<64 hex>"}]},
as servers.js reads it: a URL as master_list.c takes one (https, or plain
http to this machine alone), 4 masters at most.
*/
(function (root) {
  'use strict';

  const MAXIMUM_MASTERS = 4;
  const HEADER = '# The master servers this site names (masters.json), written by the page.\n';

  // masters.json's masters that master_list.c would take, in its order
  function siteMasters(json) {
    const masters = json && Array.isArray(json.masters) ? json.masters : [];
    return masters.filter((master) => master && typeof master.url === 'string' && typeof master.key === 'string' &&
      master.url.length < 256 &&
      /^(https:\/\/[^\s/?#]+|http:\/\/(127\.0\.0\.1|localhost)(:\d+)?)(\/[^\s?#]*)?$/.test(master.url) &&
      /^ed25519:[0-9a-f]{64}$/.test(master.key))
      .slice(0, MAXIMUM_MASTERS)
      .map((master) => ({ url: master.url.replace(/\/+$/, ''), key: master.key }));
  }

  // masters.txt's text: a master a line, its URL and key; '' when the site
  // names none
  function mastersFileText(json) {
    const masters = siteMasters(json);
    if (!masters.length) return '';
    return HEADER + masters.map((master) => `${master.url} ${master.key}\n`).join('');
  }

  const api = { MAXIMUM_MASTERS, siteMasters, mastersFileText };
  root.HaloMastersFile = api;
  if (typeof module !== 'undefined') module.exports = api;
})(globalThis);
