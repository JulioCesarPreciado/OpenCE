/*
SITE-CONFIG.JS

What this copy of the site calls itself and the game its Play button joins
(app.js). The page works with every value left as it is.
*/

'use strict';

window.SiteConfig = {
  // the page's title and the line under it
  name: 'OpenCE Arena',
  // the picture shown as the title, in the site's folder (tools/site_logo.py
  // makes it); empty: the name in the title's font
  logo: 'logo.png',
  tagline: 'Partidas privadas entre amigos.',
  // the server Play joins: its invite, 64 hex digits or a whole link that
  // ends with them (the server's log and its web page show it). Empty: Play
  // opens the game's own menus. An address with ?join= or ?room= wins.
  server: '',
  // the server's name, as the page says it
  serverName: '',
  // a file beside the page with the server's invite as it is now, which
  // wins over server: {"invite": "...", "name": "..."}. A server makes a new
  // invite each time it starts, and its host writes the file then
  // (deploy/local/server.sh). No such file: as without a server.
  serverFile: 'server.json',
  // true: the server's game is the only one this site plays. The game's
  // Multiplayer opens the server's game at once (no server browser, system
  // link, pasted links or games of the player's own); the page takes no
  // ?join= or ?room=, has no rooms, and Play waits for the server while
  // there is none (no server and no serverFile's file).
  serverOnly: false,
  // this site's hub: the folder beside the page where its API answers
  // ("api"), which the site's web server passes to the hub. The page then
  // shows nothing else until the player has logged in with Discord there
  // and has a profile, and the game is given the profile's username
  // (hub.js). Empty: no login, and the page asks for the player's name.
  hub: 'api',
  // false: the disc image's campaign levels are not copied, only its
  // multiplayer maps and the menus' (about 300 MB instead of 1.9 GB). A
  // browser that already has them keeps them until its maps are deleted.
  campaign: false,
  // false: the disc's loading screen picture is not copied either; this
  // game draws its own (port/assets/logo/loading.tga)
  discLoadingPicture: false,
  // where the source of this copy is (the AGPL asks that players can get it)
  source: 'https://github.com/JulioCesarPreciado/OpenCE',
};
