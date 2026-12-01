"""Prints what Windows is playing as JSON lines on stdout, about 4 times a second.

Reads the Windows media session (the same thing the volume flyout shows), so it works for
Apple Music, YouTube Music in Chrome/Edge, Spotify and anything else that uses media controls.
Line shapes:  {"title", "artist", "album", "app", "duration", "pos", "playing", "vol"}  |  {"title": null}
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

sys.coinit_flags = 0  # COM in multithreaded mode, alongside the media-session (WinRT) calls; set before comtypes loads
from ctypes import POINTER, HRESULT, c_float, c_uint, c_void_p  # noqa: E402
from ctypes.wintypes import DWORD  # noqa: E402
import comtypes  # noqa: E402
from comtypes import COMMETHOD, GUID, IUnknown  # noqa: E402


# ---------- Volume: the speakers' level, the same one the Windows volume flyout sets ----------
class IAudioEndpointVolume(IUnknown):
    _iid_ = GUID("{5CDF2C82-841E-4546-9722-0CF74078229A}")
    _methods_ = [  # in vtable order, up to the last one used
        COMMETHOD([], HRESULT, "RegisterControlChangeNotify", (["in"], c_void_p)),
        COMMETHOD([], HRESULT, "UnregisterControlChangeNotify", (["in"], c_void_p)),
        COMMETHOD([], HRESULT, "GetChannelCount", (["out"], POINTER(c_uint))),
        COMMETHOD([], HRESULT, "SetMasterVolumeLevel", (["in"], c_float), (["in"], POINTER(GUID))),
        COMMETHOD([], HRESULT, "SetMasterVolumeLevelScalar", (["in"], c_float), (["in"], POINTER(GUID))),
        COMMETHOD([], HRESULT, "GetMasterVolumeLevel", (["out"], POINTER(c_float))),
        COMMETHOD([], HRESULT, "GetMasterVolumeLevelScalar", (["out"], POINTER(c_float))),
    ]


class IMMDevice(IUnknown):
    _iid_ = GUID("{D666063F-1587-4E43-81F1-B948E807363F}")
    _methods_ = [COMMETHOD([], HRESULT, "Activate", (["in"], POINTER(GUID)), (["in"], DWORD), (["in"], c_void_p),
                           (["out"], POINTER(POINTER(IUnknown))))]


class IMMDeviceEnumerator(IUnknown):
    _iid_ = GUID("{A95664D2-9614-4F35-A746-DE8DB63617E6}")
    _methods_ = [
        COMMETHOD([], HRESULT, "EnumAudioEndpoints", (["in"], DWORD), (["in"], DWORD), (["out"], POINTER(c_void_p))),
        COMMETHOD([], HRESULT, "GetDefaultAudioEndpoint", (["in"], DWORD), (["in"], DWORD), (["out"], POINTER(POINTER(IMMDevice)))),
    ]


def speakers():
    """The default output's volume control, looked up each time since the user can switch outputs."""
    enum = comtypes.CoCreateInstance(GUID("{BCDE0395-E52F-467C-8E3D-C4579291692E}"), IMMDeviceEnumerator, comtypes.CLSCTX_INPROC_SERVER)
    device = enum.GetDefaultAudioEndpoint(0, 1)  # render, multimedia
    return device.Activate(IAudioEndpointVolume._iid_, comtypes.CLSCTX_ALL, None).QueryInterface(IAudioEndpointVolume)


def get_volume():
    try:
        return round(speakers().GetMasterVolumeLevelScalar(), 2)
    except Exception:
        return None


def set_volume(text):
    try:
        speakers().SetMasterVolumeLevelScalar(min(1.0, max(0.0, float(text))), None)
    except Exception as e:
        print(f"volume change failed: {e}", file=sys.stderr, flush=True)


def emit(obj):
    try:
        sys.stdout.write(json.dumps(obj) + "\n")
        sys.stdout.flush()
    except OSError:  # the app reading us has gone; stop instead of looping on a dead pipe
        raise SystemExit(0)


def image_type(buf, reported):
    """Apple Music reports "image/jpeg,image/jpe,image/jpg"; a comma ends the type in a data: URL and the cover
    never loads. So the bytes decide, and the reported type is only a last resort."""
    if buf[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if buf[:4] == b"\x89PNG":
        return "image/png"
    if buf[:4] == b"GIF8":
        return "image/gif"
    if buf[:4] == b"RIFF" and buf[8:12] == b"WEBP":
        return "image/webp"
    first = (reported or "").split(",")[0].strip()
    return first if first.startswith("image/") else "image/jpeg"


async def read_art(ref):
    stream = await ref.open_read_async()
    reader = DataReader(stream)
    await reader.load_async(stream.size)
    buf = bytearray(stream.size)
    reader.read_bytes(buf)
    return f"data:{image_type(buf, stream.content_type)};base64,{base64.b64encode(buf).decode()}"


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


class WholeSecondClock:
    """Apple Music publishes the position in whole seconds, every 1.02-1.05 s, at moments unrelated to the song's
    own seconds: "46" can mean 46.0 to 46.99, so taking it as exact ran lyrics up to a second late. A report of
    `raw` published at `at` means the song started in (at - raw - 1, at - raw]; each report narrows that window,
    and since the reports drift across the second it closes to a few hundredths within half a minute."""

    def __init__(self, start=None):
        # A known start (after a pause) gets a narrow window; otherwise the first report sets it.
        self.lo, self.hi = (start - 0.1, start + 0.1) if start is not None else (None, None)

    def report(self, raw, at):
        lo, hi = at - raw - 1, at - raw
        if self.lo is None or lo > self.hi + 0.05 or hi < self.lo - 0.05:
            self.lo, self.hi = lo, hi  # the first report, or one that doesn't fit: a seek, or the song only now started
        else:
            self.lo, self.hi = max(self.lo, lo), min(self.hi, hi)
            if self.lo > self.hi:  # timestamps a few ms apart
                self.lo = self.hi = (self.lo + self.hi) / 2

    def position(self, now):
        return now - (self.lo + self.hi) / 2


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
    key, art_seen, watch, first_poll, song_polls, volume = None, None, None, True, 0, get_volume()
    whole, secs, was_playing, held = True, WholeSecondClock(), False, 0.0  # see WholeSecondClock
    while True:
        try:
            while not commands.empty():
                cmd, target = commands.get_nowait(), pick(mgr)
                if cmd.startswith("vol "):
                    set_volume(cmd[4:])
                    volume = get_volume()
                elif cmd in COMMANDS and target:
                    await COMMANDS[cmd](target)
            if song_polls % 4 == 0:  # once a second is plenty; someone may change it elsewhere
                volume = get_volume()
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
                    key, art_seen, watch, song_polls = (p.title, p.artist), None, Stopwatch(playing), 0
                    whole, secs, held = True, WholeSecondClock(), 0.0
                    emit({"art": None})
                watch.run(playing)
                # Whole-second players (Apple Music): place each report within its second, and hold a pause exactly.
                raw, at = t.position.total_seconds(), t.last_updated_time.timestamp()
                whole = whole and raw.is_integer()
                if whole and duration:
                    if playing and not was_playing and held:
                        secs = WholeSecondClock(at - held)  # resumed from where it paused
                    if playing:
                        secs.report(raw, at)
                        pos = min(secs.position(time.time()), duration)
                    elif was_playing and secs.lo is not None:
                        held = secs.position(at)  # the moment it paused
                    if not playing and held:
                        pos = held
                was_playing = playing
                estimated = not duration and not t.position
                if estimated:
                    pos = watch.read()
                # As soon as one exists, every 2 s for a song's first 10 s (when placeholders get replaced), then every 10 s.
                if p.thumbnail and (art_seen is None or song_polls % (8 if song_polls < 40 else 40) == 0):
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
                    "estimated": estimated, "joinedMidway": estimated and joined_midway, "vol": volume,
                })
        except Exception as e:  # a session can vanish mid-read when an app closes
            print(f"media session read failed: {e}", file=sys.stderr, flush=True)
        first_poll = False
        song_polls += 1
        await asyncio.sleep(0.25)


if __name__ == "__main__":
    asyncio.run(main())
