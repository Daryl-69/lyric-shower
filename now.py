"""Prints what Windows is playing as JSON lines on stdout, about 4 times a second.

Reads the Windows media session (the same thing the volume flyout shows), so it works for
Apple Music, YouTube Music in Chrome/Edge, Spotify and anything else that uses media controls.
Line shapes:  {"title", "artist", "album", "app", "duration", "pos", "playing"}  |  {"title": null}
              {"art": "data:image/...;base64,..." | null}   (only when the cover changes)

Players often show a placeholder cover first (Chrome its own icon, Apple Music a black square) and the
real one a moment later, so the cover is read again every couple of seconds and sent when it changes.
"""
import asyncio
import base64
import json
import sys
import threading
import time
from datetime import datetime, timezone

from winrt.windows.media.control import (
    GlobalSystemMediaTransportControlsSessionManager as Manager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
)
from winrt.windows.storage.streams import DataReader


def emit(obj):
    try:
        sys.stdout.write(json.dumps(obj) + "\n")
        sys.stdout.flush()
    except OSError:  # the app reading us has gone; stop instead of looping on a dead pipe
        raise SystemExit(0)


async def read_art(ref):
    stream = await ref.open_read_async()
    reader = DataReader(stream)
    await reader.load_async(stream.size)
    buf = bytearray(stream.size)
    reader.read_bytes(buf)
    return f"data:{stream.content_type or 'image/jpeg'};base64,{base64.b64encode(buf).decode()}"


def is_playing(s):
    return s.get_playback_info().playback_status == Status.PLAYING


def pick(mgr):
    # Windows' "current" session (the most recent one) wins if it is playing; it can also be a paused tab.
    cur = mgr.get_current_session()
    if cur and is_playing(cur):
        return cur
    return next((s for s in mgr.get_sessions() if is_playing(s)), cur)


class Stopwatch:
    """Times a song ourselves for players that report no position (Apple Music for Windows)."""

    def __init__(self, running):
        self.total, self.since = 0.0, time.monotonic() if running else None

    def run(self, running):
        now = time.monotonic()
        if running and self.since is None:
            self.since = now
        elif not running and self.since is not None:
            self.total, self.since = self.total + now - self.since, None

    def read(self):
        return self.total + (time.monotonic() - self.since if self.since is not None else 0)


def read_commands(loop, queue):
    """The app writes play/pause/skip commands to our stdin, one per line."""
    for line in sys.stdin:
        loop.call_soon_threadsafe(queue.put_nowait, line.strip())


COMMANDS = {
    "toggle": lambda s: s.try_toggle_play_pause_async(),
    "next": lambda s: s.try_skip_next_async(),
    "prev": lambda s: s.try_skip_previous_async(),
}


async def main():
    sys.stdout.reconfigure(encoding="utf-8")
    mgr = await Manager.request_async()
    commands = asyncio.Queue()
    threading.Thread(target=read_commands, args=(asyncio.get_running_loop(), commands), daemon=True).start()
    key, art_seen, watch, first_poll, polls = None, None, None, True, 0
    while True:
        try:
            while not commands.empty():
                cmd, target = commands.get_nowait(), pick(mgr)
                if cmd in COMMANDS and target:
                    await COMMANDS[cmd](target)
            s = pick(mgr)
            if s is None:
                emit({"title": None})
            else:
                p = await s.try_get_media_properties_async()
                t = s.get_timeline_properties()
                playing = is_playing(s)
                duration = t.end_time.total_seconds()
                pos = t.position.total_seconds()
                # Apps only report position on play/seek, so add the time since that report.
                since = (datetime.now(timezone.utc) - t.last_updated_time).total_seconds()
                if playing and 0 <= since < max(duration, 1):
                    pos += since
                if duration:
                    pos = min(pos, duration)

                if (p.title, p.artist) != key:
                    # A song already playing when we start was joined midway: our own timing can't know where.
                    joined_midway = first_poll and playing
                    key, art_seen, watch = (p.title, p.artist), None, Stopwatch(playing)
                    emit({"art": None})
                watch.run(playing)
                estimated = not duration and not t.position
                if estimated:
                    pos = watch.read()
                if p.thumbnail and (art_seen is None or polls % 8 == 0):  # every 2 s, and as soon as one exists
                    try:
                        art = await read_art(p.thumbnail)
                        if art != art_seen:
                            art_seen = art
                            emit({"art": art})
                    except Exception as e:
                        print(f"cover read failed: {e}", file=sys.stderr, flush=True)

                emit({
                    "title": p.title, "artist": p.artist, "album": p.album_title,
                    "app": s.source_app_user_model_id,
                    "duration": duration, "pos": pos, "playing": playing,
                    "estimated": estimated, "joinedMidway": estimated and joined_midway,
                })
        except Exception as e:  # a session can vanish mid-read when an app closes
            print(f"media session read failed: {e}", file=sys.stderr, flush=True)
        first_poll = False
        polls += 1
        await asyncio.sleep(0.25)


if __name__ == "__main__":
    asyncio.run(main())
