// macOS: what Apple Music or Spotify is playing, read through Apple's automation scripting (osascript),
// in the same message shapes the Windows helper (now.py) prints. The first run asks the user to allow
// Lyric Shower to control Music / Spotify (System Settings > Privacy & Security > Automation).
// shortcut: only Apple Music and Spotify; YouTube Music in a browser isn't visible to scripting without extra browser settings.
const { execFile } = require('child_process');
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

function startMacHelper(emit, onError) {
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

module.exports = { startMacHelper };
