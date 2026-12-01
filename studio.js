/* global cleanMeta, findLyrics, toLines, paletteOf, Reel, Director */
// The studio: pick a song, a style and a stretch of the song, preview it, and render an MP4.
import { Output, Mp4OutputFormat, BufferTarget, CanvasSource } from './node_modules/mediabunny/dist/bundles/mediabunny.min.mjs';

const FPS = 30;
const $ = (s) => document.querySelector(s);
const canvas = $('#reel'), ctx = canvas.getContext('2d');
const app = window.studio; // the Electron bridge; missing when the page is opened in a plain browser
const state = { song: null, scene: null, style: 'pop', len: 30, start: 0, v: 0, playing: true, busy: false };

async function getJSON(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`LRCLIB answered ${r.status}`);
  return r.json();
}
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const status = (text) => ($('#status').textContent = text);
const loadImage = (src) => new Promise((ok) => {
  if (!src) return ok(null);
  const img = new Image();
  img.onload = () => ok(img);
  img.onerror = () => ok(null);
  img.src = src;
});

// ---------- Choosing a song ----------
let loading = 0;
async function loadSong(meta, rec) {
  const ticket = ++loading;
  const { title, artist } = cleanMeta(meta);
  status('Finding the lyrics…');
  try {
    rec = rec || (await findLyrics(meta, getJSON));
  } catch {
    return ticket === loading && status("Can't reach the lyrics library. Check your connection and try again.");
  }
  if (ticket !== loading) return;
  const lines = toLines(rec);
  if (!lines.length) return status(rec && rec.instrumental ? 'That one is an instrumental.' : 'No synced lyrics for this song yet, so there is nothing to time the words to.');
  status('Getting the cover…');
  // A big cover from Apple's catalogue looks far better than the small one Windows shares; fall back to that.
  const big = app ? await app.artwork({ title, artist }).catch(() => null) : null;
  const art = (await loadImage(big)) || (await loadImage(meta.art));
  if (ticket !== loading) return;
  await Promise.all([document.fonts.load('900 100px "Inter Tight"'), document.fonts.load('100px "Instrument Serif"')]);
  const palette = art ? paletteOf(art) : { a: [268, 0.85], b: [320, 0.8] };
  state.song = { title, artist, lines, art };
  state.scene = Reel.prepare({ title, artist, lines, art, palette });
  document.documentElement.style.setProperty('--accent', `hsl(${palette.a[0]} 90% 82%)`);
  $('#songTitle').textContent = title;
  $('#songArtist').textContent = artist;
  if (art) $('#songArt').src = art.src; else $('#songArt').removeAttribute('src');
  $('#start').max = Math.max(0, state.scene.duration - 5).toFixed(1);
  jumpToChorus();
  $('#make').disabled = false;
  $('#result').hidden = true;
  status(rec.hasWordSync ? '' : 'This song only has line timings, so words are spread across each line.');
  // Claude's scene plan for the AI style, when an API key is set up; the quick local plan stands in until then.
  const scene = state.scene;
  app?.direct({ title, artist, lines: lines.map((l) => ({ text: l.text, start: l.start })) }).then((res) => {
    if (state.scene !== scene || !res || !res.scenes) return;
    Reel.setPlan(scene, Director.fromAI(res.scenes, scene.lines, { board: scene.board, main: scene.main }));
  });
}

async function useNowPlaying() {
  const now = app ? await app.nowPlaying() : null;
  if (!now) return status("Nothing is playing right now. Play a song, or search for one below.");
  loadSong(now);
}

$('#useNow').addEventListener('click', useNowPlaying);
$('#search').addEventListener('submit', async (e) => {
  e.preventDefault();
  const q = $('#q').value.trim();
  if (!q) return;
  status('Searching…');
  try {
    const list = (await getJSON(`https://lrclib.net/api/search?${new URLSearchParams({ q })}`)).filter((r) => r.syncedLyrics || r.hasWordSync).slice(0, 6);
    status(list.length ? '' : 'No songs with synced lyrics matched that.');
    $('#results').replaceChildren(...list.map((r) => {
      const li = document.createElement('li'), b = document.createElement('button'), meta = document.createElement('span');
      b.type = 'button';
      b.append(`${r.trackName} — ${r.artistName}`);
      meta.textContent = mmss(r.duration || 0);
      b.append(meta);
      b.addEventListener('click', () => {
        $('#results').replaceChildren();
        loadSong({ title: r.trackName, artist: r.artistName, album: r.albumName, duration: r.duration }, r);
      });
      li.append(b);
      return li;
    }));
  } catch {
    status("Can't reach the lyrics library. Check your connection and try again.");
  }
});

// ---------- Style and stretch ----------
function clipLen() {
  return state.len ? Math.min(state.len, state.scene.duration - state.start) : state.scene.duration - state.start;
}
function setStart(s) {
  state.start = Math.max(0, Math.min(s, +$('#start').max));
  state.v = 0;
  $('#start').value = state.start;
  $('#startLabel').textContent = mmss(state.start);
}
function jumpToChorus() {
  if (state.scene) setStart(state.len ? Reel.chorusStart(state.scene.lines, state.len) : 0);
}
function pick(key, val) {
  state[key] = key === 'len' ? +val : val;
  document.querySelectorAll(`.chips[data-key="${key}"] button`).forEach((b) => b.setAttribute('aria-pressed', b.dataset.val === String(val)));
  if (key === 'len') jumpToChorus();
}
document.querySelectorAll('.chips').forEach((g) => g.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) pick(g.dataset.key, b.dataset.val);
}));
pick('style', 'ai');
pick('len', 30);
$('#start').addEventListener('input', (e) => setStart(+e.target.value));
$('#chorus').addEventListener('click', jumpToChorus);

// ---------- Preview ----------
$('#play').addEventListener('click', () => {
  state.playing = !state.playing;
  document.body.classList.toggle('paused', !state.playing);
  $('#play').setAttribute('aria-label', state.playing ? 'Pause preview' : 'Play preview');
});
$('#scrub').addEventListener('input', (e) => state.scene && (state.v = (e.target.value / 1000) * clipLen()));

let last = 0;
function tick(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (state.scene && !state.busy) {
    const len = clipLen();
    if (state.playing) state.v = (state.v + dt) % len;
    Reel.draw(ctx, state.style, state.scene, state.start + state.v, { start: state.start, len });
    $('#scrub').value = Math.round((state.v / len) * 1000);
    $('#time').textContent = `${mmss(state.v)} / ${mmss(len)}`;
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

// ---------- Export ----------
// The graphics card's encoder measured ~25% faster here; PCs without one fall back to the browser's choice.
async function render() {
  try {
    return await renderWith('prefer-hardware');
  } catch (e) {
    console.warn('hardware encoding failed, trying again without it:', e.message);
    return renderWith('no-preference');
  }
}

async function renderWith(hardwareAcceleration) {
  // Frames get their own off-screen canvas, so the preview can show progress without touching them.
  const off = new OffscreenCanvas(Reel.W, Reel.H), octx = off.getContext('2d');
  const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
  const source = new CanvasSource(off, { codec: 'avc', bitrate: 8e6, hardwareAcceleration });
  output.addVideoTrack(source, { frameRate: FPS });
  await output.start();
  const len = clipLen(), frames = Math.round(len * FPS), clip = { start: state.start, len };
  for (let f = 0; f < frames; f++) {
    Reel.draw(octx, state.style, state.scene, state.start + f / FPS, clip);
    await source.add(f / FPS, 1 / FPS); // waits whenever the encoder is busy
    if (f % 10 === 0) { // show progress, and the frame being made
      $('#bar').style.transform = `scaleX(${f / frames})`;
      ctx.drawImage(off, 0, 0);
    }
  }
  await output.finalize();
  return output.target.buffer;
}

$('#make').addEventListener('click', async () => {
  if (state.busy || !state.scene) return;
  state.busy = true;
  document.body.classList.add('busy');
  $('#make').disabled = true;
  $('#make').textContent = 'Making your video…';
  $('#result').hidden = true;
  const began = performance.now();
  try {
    const buffer = await render();
    const name = `${state.song.artist} - ${state.song.title} (lyric video)`;
    const secs = ((performance.now() - began) / 1000).toFixed(0);
    const where = app ? await app.save(name, new Uint8Array(buffer)) : download(name, buffer);
    $('#resultText').textContent = `Done in ${secs} s. Saved “${where}”. The video has no sound: in Instagram or TikTok, add “${state.song.title}” from their music library and start it at ${mmss(state.start)} so the words line up.`;
    $('#reveal').hidden = !app;
    $('#result').hidden = false;
  } catch (e) {
    console.error(e);
    status(`The video couldn't be made: ${e.message}`);
  }
  $('#bar').style.transform = 'scaleX(0)';
  document.body.classList.remove('busy');
  $('#make').disabled = false;
  $('#make').textContent = 'Make video';
  state.busy = false;
});
$('#reveal').addEventListener('click', () => app && app.reveal());

function download(name, buffer) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([buffer], { type: 'video/mp4' })), download: `${name}.mp4` });
  a.click();
  return `${name}.mp4`;
}

// ---------- Start ----------
if (app) {
  app.onNow((now) => { // keep the "playing" button honest about what it will load
    $('#useNow').textContent = now ? `Use the song that's playing: ${cleanMeta(now).title}` : "Use the song that's playing";
  });
  useNowPlaying();
} else {
  // Plain browser preview: load a known song (studio.html?q=artist+title).
  const q = new URLSearchParams(location.search).get('q') || 'The Weeknd Blinding Lights';
  getJSON(`https://lrclib.net/api/search?${new URLSearchParams({ q })}`).then((list) => {
    const r = list.find((x) => x.hasWordSync) || list.find((x) => x.syncedLyrics);
    if (r) loadSong({ title: r.trackName, artist: r.artistName, duration: r.duration, art: new URLSearchParams(location.search).get('art') }, r);
  });
}
