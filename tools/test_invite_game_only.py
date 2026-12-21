"""network.invite_game_only: Multiplayer is the game of the invite the game
was started with, and no other. The menus' functions (which screen
Multiplayer opens, what its empty list says) and internet play's (which
invites are taken) are taken from the sources and run with the build
machine's C compiler, on stand-ins for the rest of the game."""
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from harness import enum_with, function

ROOT = Path(__file__).resolve().parent.parent
MENUS = ROOT / "port/linux/game/menu_functions.c"
P2P = ROOT / "port/linux/src/p2p.c"


def run_c(tmp_path, code):
    """Builds a C program with the build machine's compiler and runs it; a failed assert fails the test."""
    compiler = shutil.which("clang") or shutil.which("cc") or shutil.which("gcc")
    if not compiler:
        pytest.skip("no C compiler")
    source = tmp_path / "test.c"
    binary = tmp_path / "test"
    source.write_text(code)
    build = subprocess.run([compiler, "-std=gnu89", "-O1", str(source), "-o", str(binary)],
                           capture_output=True, text=True)
    assert build.returncode == 0, build.stderr
    result = subprocess.run([str(binary)], capture_output=True, text=True, timeout=10)
    assert result.returncode == 0, result.stdout + result.stderr


def define(source, name):
    """A one-line #define, as the source has it."""
    return re.search(r"^#define " + name + r"\b.*$", source, re.M).group(0)


def test_multiplayer_opens_the_invites_game_and_says_what_its_server_does(tmp_path):
    source = MENUS.read_text()
    p2p_header = (ROOT / "port/linux/src/p2p.h").read_text()
    run_c(tmp_path, r"""
#include <assert.h>
#include <string.h>
#include <wchar.h>
#define TRUE 1
#define FALSE 0
#define NONE -1
typedef int boolean;
""" + enum_with(source, "_multiplayer_mode_server_browser") + enum_with(source, "_invite_join_main_menu")
          + enum_with(p2p_header, "P2P_JOIN_NONE") + "\n" + define(source, "MULTIPLAYER_TYPE_NAME") + "\n" + define(source, "JOIN_GAME_NAME") + "\n"
          + define(source, "INVITE_JOIN_PATIENCE") + r"""
enum { TYPE_SCREEN = 7, JOIN_SCREEN = 9, OTHER_SCREEN = 11 };
static int only, join_screen_loaded = 1, stage;
static unsigned long now = 1000;
static struct { short mode; } multiplayer;
static boolean lan_mode;
static struct { boolean checked, wanted; boolean pressed[NUMBER_OF_INVITE_JOIN_STEPS]; unsigned long waiting_time; }
	invite_join;
static int config_boolean(char const *name) { assert(!strcmp(name, "network.invite_game_only")); return only; }
static long tag_loaded(long group, char const *name)
{
	assert(group == 'DeLa');
	if (!strcmp(name, MULTIPLAYER_TYPE_NAME)) return TYPE_SCREEN;
	if (!strcmp(name, JOIN_GAME_NAME)) return join_screen_loaded ? JOIN_SCREEN : NONE;
	assert(0);
	return NONE;
}
static unsigned long system_milliseconds(void) { return now; }
static int p2p_join_progress(int *out, char *reason, int size) { *out = stage; return stage; }
""" + function(source, "invite_game_only") + function(source, "menu_functions_screen_opened")
          + function(source, "invite_join_waiting") + function(source, "invite_join_waiting_begin") + r"""
static int says(wchar_t const *text, wchar_t const *word) { return text && wcsstr(text, word) != NULL; }
int main(void)
{
	/* off: every screen is its own, and nothing of the menus' state moves */
	multiplayer.mode = _multiplayer_mode_server_browser;
	lan_mode = TRUE;
	assert(menu_functions_screen_opened(TYPE_SCREEN) == TYPE_SCREEN);
	assert(multiplayer.mode == _multiplayer_mode_server_browser && lan_mode);
	/* on: Multiplayer's screen is the invite's game's list, as Direct Link's item opens it */
	only = 1;
	assert(menu_functions_screen_opened(OTHER_SCREEN) == OTHER_SCREEN);
	assert(menu_functions_screen_opened(NONE) == NONE);
	assert(multiplayer.mode == _multiplayer_mode_server_browser && lan_mode);
	assert(menu_functions_screen_opened(TYPE_SCREEN) == JOIN_SCREEN);
	assert(multiplayer.mode == _multiplayer_mode_direct_link && !lan_mode);
	/* (menus without that list: Multiplayer's own screen, untouched) */
	join_screen_loaded = 0;
	multiplayer.mode = _multiplayer_mode_lan;
	assert(menu_functions_screen_opened(TYPE_SCREEN) == TYPE_SCREEN && multiplayer.mode == _multiplayer_mode_lan);
	join_screen_loaded = 1;

	/* the empty list, off: nothing for a player who came by themselves; for
	one the invite brought, until its game's row was pressed */
	only = 0;
	stage = P2P_JOIN_ASKING;
	assert(!invite_join_waiting());
	invite_join.wanted = TRUE;
	assert(says(invite_join_waiting(), L"Buscando"));
	invite_join.pressed[_invite_join_game] = TRUE;
	assert(!invite_join_waiting());
	/* on: always, whoever opened the list */
	only = 1;
	invite_join.wanted = FALSE;
	invite_join_waiting_begin();
	assert(says(invite_join_waiting(), L"Buscando"));
	now += INVITE_JOIN_PATIENCE - 1;
	assert(says(invite_join_waiting(), L"Buscando"));
	now += 1;
	assert(says(invite_join_waiting(), L"no responde"));
	/* (the list opened again, or its game listed: the wait starts again) */
	invite_join_waiting_begin();
	assert(says(invite_join_waiting(), L"Buscando"));
	stage = P2P_JOIN_FAILED;
	assert(says(invite_join_waiting(), L"no responde"));
	/* (started with no invite: there is no server) */
	stage = P2P_JOIN_NONE;
	assert(says(invite_join_waiting(), L"apagado"));
	only = 0;
	invite_join.wanted = TRUE;
	invite_join.pressed[_invite_join_game] = FALSE;
	assert(!says(invite_join_waiting(), L"apagado"));
	return 0;
}
""")


def test_only_the_invite_the_game_was_started_with_is_taken(tmp_path):
    source = P2P.read_text()
    run_c(tmp_path, r"""
#include <assert.h>
#include <string.h>
static int only, joins, logged;
static struct { int running; } p2p = { 1 };
static int p2p_lock;
#define pthread_mutex_lock(lock) (void)(lock)
#define pthread_mutex_unlock(lock) (void)(lock)
static int config_boolean(char const *name) { assert(!strcmp(name, "network.invite_game_only")); return only; }
static void platform_log(char const *format, ...) { logged++; }
static void p2p_identifier(void) {}
static int join_invite(const char *text) { joins++; return 1; }
""" + function(source, "later_invite_refused") + function(source, "join_invite_text")
          + function(source, "p2p_join_invite") + function(source, "p2p_invite_received") + r"""
int main(void)
{
	/* off: an invite from anywhere is joined */
	assert(p2p_join_invite("later") && joins == 1);
	p2p_invite_received("handed over");
	assert(joins == 2 && !logged);
	/* on: the one the game was started with, and no other; the log says why */
	only = 1;
	assert(join_invite_text("the start's") && joins == 3);
	assert(!p2p_join_invite("later") && joins == 3 && logged == 1);
	p2p_invite_received("handed over");
	assert(joins == 3 && logged == 2);
	return 0;
}
""")
    # the invite the game is started with is taken past the refusal, and is the only one that is
    assert re.search(r"if \(command_line_invite\(invite, sizeof\(invite\)\)\)\n\t\tjoin_invite_text\(invite\);", source)
    assert len(re.findall(r"\bjoin_invite_text\(", source)) == 3


def test_the_setting_is_off_unless_asked_for():
    config = (ROOT / "port/linux/src/port_config.c").read_text()
    assert re.search(r'\{ "network\.invite_game_only", _config_boolean, "false", "HALO_NET_INVITE_GAME_ONLY"', config)
    # the site's own setting follows it: off as the site ships, and the page passes the game's
    assert re.search(r"^\s*serverOnly: (false|true),$", (ROOT / "port/web/site/site-config.js").read_text(), re.M)
    page = (ROOT / "port/web/site/app.js").read_text()
    assert "const siteServerOnly = site.serverOnly === true;" in page
    assert "if (siteServerOnly) args.push('--HALO_NET_INVITE_GAME_ONLY=1');" in page
