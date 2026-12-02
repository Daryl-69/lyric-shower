// macOS: what's playing, in the same message shapes the Windows helper (now.py) prints.
// The installed app reads the Mac's own "Now Playing" (what Control Center shows), so it sees YouTube Music in any
// browser, Spotify, Apple Music and anything else with media controls, with no permission prompt. That goes through
// mediaremote-adapter (BSD-3, built in CI into Resources/mediaremote): since macOS 15.4 only Apple's own programs may
// read Now Playing, so it runs inside /usr/bin/perl, which may. Without it (running from source) the app falls back
// to asking Apple Music and Spotify through scripting (osascript), which asks the user to allow it once.
const { execFile, execFileSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// JavaScript for Automation: asking for apps by name at run time means a missing Spotify doesn't break the script.
const NOW = `
function info(name) {
  const app = Application(name);
  if (!app.running()) return null;
  const state = String(app.playerState());
  if (state === 'stopped') return null;
  const t = app.currentTrack;
  const r = { app: name, title: t.name(), artist: t.artist(), album: t.album(), duration: t.duration(), pos: app.playerPosition(), playing: state === 'playing' };
  if (name === 'Spotify') { r.duration = r.duration / 1000; r.artUrl = t.artworkUrl(); }
  return r;
}
const found = ['Music', 'Spotify'].map((n) => { try { return info(n); } catch (e) { return null; } }).filter(Boolean);
const now = found.find((x) => x.playing) || found[0] || null;
if (now) try { const sa = Application.currentApplication(); sa.includeStandardAdditions = true; now.vol = sa.getVolumeSettings().outputVolume / 100; } catch (e) {}
JSON.stringify(now);
`;

// Apple Music's cover is only reachable as raw data; this writes it to a file the app then reads.
const MUSIC_ART = (file) => `
tell application "Music" to set d to raw data of artwork 1 of current track
set f to open for access (POSIX file "${file}") with write permission
set eof f to 0
write d to f
close access f
`;

const osa = (args) => new Promise((ok, fail) => execFile('osascript', args, { timeout: 5000 }, (err, out) => (err ? fail(err) : ok(out.trim()))));

function startScriptHelper(emit, onError) {
  let key = null, current = null, busy = false, failures = 0;
  const artFile = path.join(os.tmpdir(), 'lyric-shower-cover');

  async function cover(np, k) {
    try {
      let data, type = 'image/jpeg';
      if (np.app === 'Spotify' && np.artUrl) {
        const res = await fetch(np.artUrl, { signal: AbortSignal.timeout(8000) });
        data = Buffer.from(await res.arrayBuffer());
        type = res.headers.get('content-type') || type;
      } else if (np.app === 'Music') {
        await osa(['-e', MUSIC_ART(artFile)]);
        data = fs.readFileSync(artFile);
        if (data[0] === 0x89) type = 'image/png';
      }
      if (data && k === key) emit(JSON.stringify({ art: `data:${type};base64,${data.toString('base64')}` }));
    } catch {} // no cover is fine: the looks fall back to the album colours
  }

  async function poll() {
    if (busy) return;
    busy = true;
    try {
      const np = JSON.parse((await osa(['-l', 'JavaScript', '-e', NOW])) || 'null');
      failures = 0;
      current = np;
      if (!np) emit(JSON.stringify({ title: null }));
      else {
        const k = `${np.title}\u0000${np.artist}`;
        if (k !== key) {
          key = k;
          emit(JSON.stringify({ art: null }));
          cover(np, k);
        }
        emit(JSON.stringify({ title: np.title, artist: np.artist, album: np.album, app: np.app, duration: np.duration, pos: np.pos, playing: np.playing, estimated: false, joinedMidway: false, vol: np.vol }));
      }
    } catch (e) {
      if (++failures === 6) onError(`can't ask Music or Spotify what's playing (${e.message.split('\n')[0]}). Allow Lyric Shower under System Settings > Privacy & Security > Automation`);
    }
    busy = false;
  }
  const timer = setInterval(poll, 400);
  poll();

  const VERBS = { toggle: 'playpause', next: 'nextTrack', prev: 'previousTrack' };
  return {
    command(cmd) {
      if (cmd.startsWith('vol ')) return osa(['-e', `set volume output volume ${Math.round(Math.min(1, Math.max(0, +cmd.slice(4))) * 100)}`]).catch(() => {});
      if (current && VERBS[cmd]) osa(['-l', 'JavaScript', '-e', `Application(${JSON.stringify(current.app)}).${VERBS[cmd]}()`]).catch(() => {});
    },
    stop() { clearInterval(timer); },
  };
}

// ---------- The Mac's Now Playing, through mediaremote-adapter ----------
const ADAPTER_DIRS = [path.join(process.resourcesPath || '', 'mediaremote'), path.join(__dirname, 'build', 'mediaremote')];
const COMMANDS = { toggle: 2, next: 4, prev: 5 }; // MediaRemote's command numbers

// One message from the adapter's stream: a full payload, or (diff) only what changed, with null for removed keys.
function merge(np, msg) {
  if (msg.type !== 'data') return np;
  const p = msg.diff ? { ...np, ...msg.payload } : { ...msg.payload };
  for (const k of Object.keys(p)) if (p[k] === null) delete p[k];
  return p.title ? p : null;
}

// Where playback is now: the adapter reports the position at a moment, and the speed it moves at.
function position(np, nowMs) {
  const at = np.elapsedTimeMicros / 1e6 || 0;
  if (!np.playing || !np.timestampEpochMicros) return at;
  const pos = at + ((nowMs * 1000 - np.timestampEpochMicros) / 1e6) * (np.playbackRate || 1);
  return np.durationMicros ? Math.min(pos, np.durationMicros / 1e6) : pos;
}

function startAdapter(dir, emit, fallback) {
  const run = (args) => spawn('/usr/bin/perl', [path.join(dir, 'mediaremote-adapter.pl'), path.join(dir, 'MediaRemoteAdapter.framework'), ...args]);
  let np = null, key = null, art = null, vol, seen = false, stopped = false, proc;

  function start() {
    proc = run(['stream', '--micros', '--debounce=50']);
    let buf = '';
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (d) => {
      buf += d;
      for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) {
        try { np = merge(np, JSON.parse(buf.slice(0, i))); } catch { continue; }
        seen = true;
        tick();
      }
    });
    proc.stderr.on('data', (d) => console.error(`now playing: ${String(d).trim()}`));
    proc.on('error', () => {}); // 'exit' follows
    proc.on('exit', (code) => {
      if (stopped) return;
      if (!seen) { stopped = true; clearInterval(timer); clearInterval(volTimer); console.error(`now playing reader exited (${code}); asking Music and Spotify instead`); fallback(); return; }
      setTimeout(start, 2000); // it stopped after working: start it again
    });
  }

  function tick() {
    if (!np) {
      if (key !== null) { key = null; art = null; emit(JSON.stringify({ art: null })); }
      emit(JSON.stringify({ title: null }));
      return;
    }
    const k = `${np.title}\u0000${np.artist || ''}`;
    if (k !== key) { key = k; art = null; emit(JSON.stringify({ art: null })); }
    // Browsers show their own placeholder first and the real cover a moment later: send each new one.
    if (np.artworkData && np.artworkData !== art) {
      art = np.artworkData;
      emit(JSON.stringify({ art: `data:${np.artworkMimeType || 'image/jpeg'};base64,${art}` }));
    }
    emit(JSON.stringify({
      title: np.title, artist: np.artist || '', album: np.album || '', app: np.parentApplicationBundleIdentifier || np.bundleIdentifier || '',
      duration: (np.durationMicros || 0) / 1e6, pos: position(np, Date.now()), playing: !!np.playing,
      estimated: false, joinedMidway: false, vol,
    }));
  }

  // The speaker volume isn't part of Now Playing; asking for it needs no permission.
  const readVol = () => osa(['-e', 'output volume of (get volume settings)']).then((v) => { if (v !== 'missing value') vol = +v / 100; }).catch(() => {});
  const timer = setInterval(tick, 400);
  const volTimer = setInterval(readVol, 2000);
  readVol();
  start();

  return {
    command(cmd) {
      if (cmd.startsWith('vol ')) {
        vol = Math.min(1, Math.max(0, +cmd.slice(4)));
        return osa(['-e', `set volume output volume ${Math.round(vol * 100)}`]).catch(() => {});
      }
      if (COMMANDS[cmd]) run(['send', String(COMMANDS[cmd])]).on('error', () => {});
    },
    stop() { stopped = true; clearInterval(timer); clearInterval(volTimer); proc?.kill(); },
  };
}

// A browser-downloaded app carries the "downloaded from the internet" mark on every file inside it. perl loading a
// marked reader can make macOS show a "can't be verified" warning for that file too, so the reader runs from a
// copy without the mark (ditto --noqtn), refreshed at each start, in the app's own folder.
function unmarked(dir, cacheDir) {
  if (!cacheDir) return dir;
  const copy = path.join(cacheDir, 'mediaremote');
  try {
    execFileSync('/usr/bin/ditto', ['--noqtn', dir, copy], { timeout: 10000 });
    return copy;
  } catch (e) {
    console.error(`now playing reader: couldn't copy it (${e.message.split('\n')[0]}); running it from the app`);
    return dir;
  }
}

function startMacHelper(emit, onError, cacheDir) {
  const found = ADAPTER_DIRS.find((d) => fs.existsSync(path.join(d, 'mediaremote-adapter.pl')));
  if (!found) return startScriptHelper(emit, onError);
  const dir = unmarked(found, cacheDir);
  let helper = null;
  const adapter = startAdapter(dir, emit, () => (helper = startScriptHelper(emit, onError)));
  return { command: (cmd) => (helper || adapter).command(cmd), stop: () => { adapter.stop(); helper?.stop(); } };
}

module.exports = { startMacHelper, merge, position };
