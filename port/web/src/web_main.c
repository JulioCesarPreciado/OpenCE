/*
WEB_MAIN.C

The web build's entry point, and the WebAssembly memory's layout.

main runs on a thread of its own (Emscripten's PROXY_TO_PTHREAD), where it
may block as the game does. It mounts the site's Origin Private File System,
where the page put the game's maps folder (port/web/site/xiso-worker.js) and
where the saved games and config.toml are kept, at /data; then it starts the
game (shell_xbox.c's main, renamed halo_game_main by tools/web_build.py).
*/

#include <emscripten.h>
#include <emscripten/wasmfs.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>

#include "web_shared.h"
#include "web_memory.h"

int halo_game_main(void);
/* web_net.c: the arguments, for posix_command_line_argument */
void web_net_arguments(int count, char **values);
/* web_library.js: a line for the page (kind 0 a status, 2 an invite link, 3 a
fatal error); and whether the game's WebGL context is lost */
void web_js_post(int kind, const char *text);
int web_js_context_lost(void);

/* ---------- what the page reads and writes (web_shared.h) */

volatile int32_t web_shared[WEB_SHARED_WORDS];

EMSCRIPTEN_KEEPALIVE volatile int32_t *web_state(void)
{
	return web_shared;
}

/* (how many frames apart the context is asked about: about a second) */
#define CONTEXT_LOST_CHECK_FRAMES 60

void web_frame_shown(void)
{
	static int context_lost;
	int32_t shown = __atomic_add_fetch(&web_shared[_web_frames_shown], 1, __ATOMIC_RELAXED);

	/* a context the browser took back draws nothing, and says nothing of it:
	the game goes on, its picture frozen, so the log says so */
	if (shown % CONTEXT_LOST_CHECK_FRAMES == 0 && web_js_context_lost() != context_lost)
	{
		context_lost = !context_lost;
		fprintf(stderr, context_lost ?
			"web: the browser lost the game's WebGL context (frame %d): nothing is drawn until it is restored\n" :
			"web: the game's WebGL context was restored (frame %d)\n", (int)shown);
	}
}

/* ---------- where the game's thread is (web_shared.h), for the page's log
when the frames stop (port/web/site/app.js) */

/* the game's thread (main's), the only one whose steps are kept */
static pthread_t web_game_thread;

static int web_on_game_thread(void)
{
	return pthread_equal(pthread_self(), web_game_thread);
}

void web_frame_begin(void)
{
	if (!web_on_game_thread())
		return;
	__atomic_store_n(&web_shared[_web_section_depth], 0, __ATOMIC_RELAXED);
	__atomic_store_n(&web_shared[_web_frame_running], 1, __ATOMIC_RELAXED);
}

void web_frame_end(void)
{
	if (!web_on_game_thread())
		return;
	__atomic_store_n(&web_shared[_web_frame_running], 0, __ATOMIC_RELAXED);
}

void web_section_enter(char const *name)
{
	int32_t depth;

	if (!web_on_game_thread())
		return;
	depth = web_shared[_web_section_depth];
	if (depth >= 0 && depth < WEB_SECTION_DEPTH)
		__atomic_store_n(&web_shared[_web_sections + depth], (int32_t)(intptr_t)name, __ATOMIC_RELAXED);
	__atomic_store_n(&web_shared[_web_section_depth], depth + 1, __ATOMIC_RELAXED);
}

void web_section_exit(char const *name)
{
	int32_t depth;

	(void)name;
	if (!web_on_game_thread())
		return;
	depth = web_shared[_web_section_depth];
	if (depth > 0)
		__atomic_store_n(&web_shared[_web_section_depth], depth - 1, __ATOMIC_RELAXED);
}

/* ---------- start */

/* a setting from the browser, unless the page's arguments gave it */
static void set_default(const char *name, const char *value)
{
	setenv(name, value, 0);
}

int main(int argc, char **argv)
{
	backend_t opfs;
	int index;

	web_game_thread = pthread_self();
	/* --NAME=value arguments from the page (port/web/site/app.js) become
	environment variables, which come before config.toml
	(port/linux/src/port_config.c); the others are the command line's */
	for (index = 1; index < argc; index++)
	{
		const char *equals = strchr(argv[index], '=');

		if (!strncmp(argv[index], "--", 2) && equals && equals - argv[index] - 2 < 128)
		{
			char name[128];
			size_t length = (size_t)(equals - argv[index] - 2);

			memcpy(name, argv[index] + 2, length);
			name[length] = '\0';
			setenv(name, equals + 1, 1);
		}
	}

	opfs = wasmfs_create_opfs_backend();
	if (!opfs || wasmfs_create_directory("/data", 0777, opfs) != 0)
	{
		web_js_post(3, "The browser's private storage (OPFS) cannot be opened.");
		return EXIT_FAILURE;
	}
	mkdir("/data/save", 0777);

	set_default("HALO_DATA_ROOT", "/data");
	set_default("HALO_SAVE_ROOT", "/data/save");
	/* the canvas fills the page, which the page's own button takes
	fullscreen (a page may only do so from a click) */
	set_default("HALO_DISPLAY_MODE", "windowed");
	web_memory_initialize();
	/* (an invite link among them is joined: port/linux/src/p2p.c) */
	web_net_arguments(argc, argv);
	web_js_post(0, "starting");
	return halo_game_main();
}
