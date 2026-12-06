/* global cleanMeta, findLyrics, toLines, Stars, Reel, isKeyword, keywordHues, pickHue, lineSeed, paletteOf */
const $ = (s) => document.querySelector(s);
const root = document.documentElement;
const body = document.body;
const el = {
  view: $('.lyrics-view'), lyrics: $('.lyrics'), dots: $('.dots'), note: $('.note'),
  title: $('.player .title'), artist: $('.player .artist'), bar: $('.bar i'), cur: $('.cur'), dur: $('.dur'),
  chip: $('.chip'), chipTitle: $('.chip b'), chipArtist: $('.chip span'), toast: $('.toast'),
  ctlBar: $('.ctl-bar i'), vol: $('.ctl-bar'), ctlArt: $('.ctl-art'), date: $('.clock .date'), time: $('.clock .time'), dot: $('.dot'),
};

let settings = { style: 'aura', glow: true, bg: 'art', colorWords: true, chrome: true, offset: 0, clock: 'bold', clockColor: 'auto', fullscreen: false };
let kwPulse = 0, kwHues = keywordHues(null); // keyword colours: the cover's, or every colour
let track = null; // { key, lines, status }
const clock = { base: 0, at: 0, playing: false, lastPos: null, duration: 0 };
let hostOffset = 0; // another device: the computer's lyric timing, which that device's own nudges add to
let layoutKey = '', lastNow = -1, pulse = 0, lastFrame = 0, chipTimer, toastTimer;
let asleep = false; // the website's preview can be held still (see the demo below)
let lastProg = '';
// The beat values change every frame, so they go on the few parts that read them: the backdrops, the cover,
// the edge glow, the clock, the controls and the word being sung. On the page root they made the browser
// restyle every word on the lyric sheet, every frame (and re-resolve each letter's glow animation).
const beatScopes = ['.backdrop', '.aura-bg', '.cover-wrap', '.glow-layer', '.ctl-art', '.dot', '.clock'].map($);
const beatSet = new WeakMap(); // weak: the words of songs gone by are let go with their elements
let beatWord = null;
function setBeat(els, vals) {
  for (const e of els) {
    let had = beatSet.get(e);
    if (!had) beatSet.set(e, (had = {}));
    for (const k in vals) if (had[k] !== vals[k]) e.style.setProperty(k, (had[k] = vals[k]));
  }
}
// How fast letters type in, as a multiple of the word's sung length (higher finishes sooner).
const TYPE_SPEED = { aura: 1.4, lens: 1.6, kinetic: 3, captions: 3, typewriter: 1.15 };
const SCROLLS = { aura: 0.42, karaoke: 0.5 }; // looks that scroll the whole lyric sheet, and where the current line sits
Stars.init($('.sky'));

const position = () => clock.base + (clock.playing ? (performance.now() - clock.at) / 1000 : 0);
// The interface language: the app's choice, or (on another device) that browser's own.
const lang = () => settings.ui || I18N.resolve('auto', navigator.language);
const say = (key, vars) => I18N.t(lang(), key, vars);
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

async function getJSON(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`LRCLIB answered ${r.status}`);
  return r.json();
}

function applySettings(s) {
  const recolour = 'colorWords' in s && s.colorWords !== settings.colorWords;
  // A new look, however it was picked (keys, tray, Settings): say its name for a moment.
  if (s.style && body.dataset.style && s.style !== body.dataset.style) toast(lookName(s.style), 1600);
  settings = { ...settings, ...s };
  body.dataset.style = settings.style;
  body.dataset.bg = settings.bg;
  body.dataset.clock = settings.clock;
  body.dataset.clockColor = settings.clockColor;
  body.classList.toggle('fullscreen', settings.fullscreen);
  if (!settings.fullscreen) body.classList.remove('moving');
  tick();
  body.classList.toggle('glow', settings.glow);
  body.classList.toggle('chrome', settings.chrome);
  body.classList.toggle('windowed', !!settings.windowed); // the Mac's window (see style.css)
  if (settings.style !== 'constellation') Stars.clear();
  track?.lines.forEach((l) => (l.chunk = -1)); // Captions re-picks its word group
  if (recolour) render();
  layoutKey = ''; // styles lay lines out differently, so re-place them
  // Reflect the settings in the panel.
  document.querySelectorAll('.seg[data-key] button').forEach((b) => {
    b.setAttribute('aria-pressed', settings[b.parentElement.dataset.key] === b.dataset.val);
  });
  document.querySelectorAll('[data-toggle]').forEach((b) => b.setAttribute('aria-pressed', !!settings[b.dataset.toggle]));
  $('.offset-val').textContent = `${settings.offset > 0 ? '+' : ''}${settings.offset.toFixed(2)} s`;
  if (document.documentElement.lang !== lang()) {
    I18N.apply(document, lang());
    if (track) noteFor(track);
  }
}

// Settings changes go through the app (which saves them and updates the tray); in a plain browser, apply directly.
// On another device (shared link, see main.js) the look is that device's own, kept in its browser.
const shareKey = !window.bridge && new URLSearchParams(location.search).get('k');
function change(patch) {
  if (window.bridge) return window.bridge.send('set', patch);
  if (shareKey && 'fullscreen' in patch) { // the browser's own full screen (iPad Safari, Android, desktop)
    if (patch.fullscreen) document.documentElement.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) document.exitFullscreen();
  }
  applySettings(patch);
  if (shareKey) try { localStorage.setItem('lyric-shower-look', JSON.stringify(settings)); } catch {}
}

function onNow(m) {
  if ('offset' in m) { hostOffset = Number(m.offset) || 0; return; } // the timing set on the computer suits every screen showing its song
  if ('art' in m) return gotArt(m.art);
  if (m.error) return toast(m.error);
  if (!m.title) {
    clock.playing = false; // nothing to follow: the frame loop rests (see the end of frame())
    return body.classList.add('idle');
  }
  body.classList.remove('idle');

  const key = `${m.title}\u0000${m.artist}`;
  if (!track || track.key !== key) {
    newTrack(key, m);
    if (m.joinedMidway) toast(say('n_midway'));
  }
  // Follow the player: jump on a seek or play/pause, and otherwise close small differences a little at a time,
  // so lyrics never sit a fixed fraction of a second off (ignoring anything under 0.35 s used to allow that).
  const drift = m.pos - position();
  if (m.playing !== clock.playing || Math.abs(drift) > 0.8) {
    clock.base = m.pos;
    clock.at = performance.now();
  } else if (m.pos !== clock.lastPos) clock.base += drift * 0.3;
  clock.playing = m.playing;
  clock.lastPos = m.pos;
  clock.duration = m.duration || track.duration || 0; // Apple Music reports no length; LRCLIB's stands in
  if (typeof m.vol === 'number' && performance.now() - volTouched > 1500) showVolume(m.vol); // not while being dragged
  body.classList.toggle('paused', !m.playing);
}

function newTrack(key, m) {
  const meta = cleanMeta(m);
  track = { key, lines: [], status: 'loading' };
  clock.lastPos = null;
  el.title.textContent = el.chipTitle.textContent = meta.title;
  el.artist.textContent = el.chipArtist.textContent = meta.artist;
  Object.assign(cover, { key, app: m.app || '', online: null, asked: null });
  pickArt();
  render();
  setNote('');
  el.chip.classList.add('show');
  clearTimeout(chipTimer);
  chipTimer = setTimeout(() => el.chip.classList.remove('show'), 5000);
  loadLyrics(track, { ...m });
}

async function loadLyrics(t, m) {
  try {
    const rec = m.title === SAMPLE.title && m.artist === SAMPLE.artist ? SAMPLE.rec : await findLyrics(m, getJSON);
    if (track !== t) return;
    t.lines = toLines(rec);
    t.duration = rec && rec.duration;
    t.status = t.lines.length ? 'ready' : rec && rec.instrumental ? 'instrumental' : 'none';
  } catch (e) {
    if (track !== t) return;
    console.error(e);
    t.status = 'error';
    setTimeout(() => track === t && loadLyrics(t, m), 20000);
  }
  render();
  noteFor(t);
}

function noteFor(t) {
  setNote({ ready: '', loading: '', instrumental: say('n_instrumental'), none: say('n_none'), error: say('n_error') }[t.status]);
}

const PIN = '<svg viewBox="0 0 24 24"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.3"/></svg>';

function render() {
  motion.scene = null; // Pop and Cover are rebuilt for the new lyrics
  const lines = track ? track.lines : [];
  let lastMap = -9;
  const lineEls = lines.map((l, i) => {
    const div = document.createElement('div');
    div.className = 'line';
    const seed = lineSeed(l.text, i);
    if (seed % 10 < 3) div.classList.add('me'); // Messages: about a third of lines come from "you", in blue
    // Messages: now and then a longer line arrives as a shared Maps location, like in the reel it copies.
    else if (seed % 4 === 1 && l.words.length >= 5 && i - lastMap >= 6) {
      lastMap = i;
      div.classList.add('map');
      div.insertAdjacentHTML('afterbegin', '<div class="map-head" aria-hidden="true"><small>Maps</small><i class="pin"></i></div>');
    }
    let chunk = 0, chunkLen = 0;
    for (const [j, w] of l.words.entries()) {
      // Captions: words go in groups of up to three (or fewer if they're long), shown one group at a time.
      if (chunkLen >= 3 || (chunkLen && w.text.length > 9)) { chunk++; chunkLen = 0; }
      w.chunk = chunk;
      chunkLen++;
      w.el = document.createElement('span');
      w.el.className = w.end - w.start > 1.2 ? 'w long' : 'w';
      w.kh = settings.colorWords && isKeyword(w) ? pickHue(kwHues, seed, j) : null;
      if (w.kh != null) {
        w.el.classList.add('kw');
        w.el.style.setProperty('--kh', w.kh);
      }
      w.el.dataset.t = w.text; // Kinetic's streak copies the word
      w.chars = graphemes(w.text).map((ch) => {
        const c = document.createElement('span');
        c.className = 'c';
        c.textContent = ch;
        w.el.append(c);
        return c;
      });
      w.state = '';
      w.lit = 0;
      div.append(w.el);
      if (w.space) div.append(' ');
    }
    if (div.classList.contains('map')) {
      const loc = document.createElement('span');
      loc.className = 'loc';
      loc.innerHTML = PIN;
      loc.append(el.artist.textContent || 'Now playing');
      div.append(loc);
    }
    l.chunk = -1;
    l.el = div;
    return div;
  });
  // Messages opens the conversation with a shared-location style card for the song.
  const card = document.createElement('div');
  card.className = 'msg-card';
  card.innerHTML = `<div class="msg-card-art"><img data-art alt=""></div><b></b><span>${PIN}<em></em></span>`;
  card.querySelector('b').textContent = el.title.textContent;
  card.querySelector('em').textContent = el.artist.textContent;
  const art = document.querySelector('.cover').getAttribute('src');
  if (art) card.querySelector('img').src = art;
  el.lyrics.replaceChildren(card, ...lineEls);
  layoutKey = '';
  lastNow = -1;
}

function setNote(text) {
  el.note.textContent = text;
  el.note.style.animation = 'none';
  void el.note.offsetWidth; // restart the fade in Lens/Kinetic
  el.note.style.animation = '';
}

function toast(text, ms = 12000) {
  el.toast.textContent = text;
  el.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove('show'), ms);
}

// Place lines: which is active, how far each is from it, and (Aura) scroll it to 42% height.
function layout(lines, active, anchor, gap) {
  // Messages: remember where each bubble was, so the stack can glide up instead of jumping (FLIP).
  const flip = settings.style === 'messages' ? [...el.lyrics.children].map((n) => [n, n.getBoundingClientRect().top]) : [];
  lines.forEach((l, j) => {
    l.el.classList.toggle('active', j === active);
    l.el.classList.toggle('past', j < anchor && j !== active);
    l.el.classList.toggle('near', j <= anchor && anchor - j <= 3 && (j < anchor || j === active)); // the last few bubbles
    l.el.classList.toggle('out', j < anchor && anchor - j === 4); // the oldest one blurs away
    l.el.style.setProperty('--d', Math.min(Math.abs(j - anchor), 6));
  });
  el.lyrics.firstElementChild?.classList.toggle('out', anchor >= 3); // the song card leaves once the chat gets going
  for (const [n, before] of flip) {
    const after = n.getBoundingClientRect().top;
    if (before && after && before !== after) {
      n.animate([{ transform: `translateY(${before - after}px)` }, { transform: 'none' }], { duration: 480, easing: 'cubic-bezier(.22,1,.36,1)' });
    }
  }
  if (!(settings.style in SCROLLS) || !lines[anchor]) return;
  const a = lines[anchor].el;
  const em = parseFloat(getComputedStyle(el.lyrics).fontSize);
  const y = el.view.clientHeight * SCROLLS[settings.style] - (a.offsetTop + a.offsetHeight / 2) + (gap ? em * 1.3 : 0);
  el.lyrics.style.transform = `translateY(${y}px)`;
}

function frame(ts) {
  // 60 updates a second is plenty: a 120 Hz screen (MacBook Pro, many laptops) would otherwise double the work.
  if (ts - lastFrame < 12) { requestAnimationFrame(frame); return; }
  const dt = Math.min(0.1, (ts - lastFrame) / 1000);
  lastFrame = ts;
  const t = position() + settings.offset + hostOffset;
  const lines = track ? track.lines : [];

  if (lines.length) {
    let i = -1;
    while (i + 1 < lines.length && lines[i + 1].start <= t) i++;
    const cur = lines[i], next = lines[i + 1];
    const active = cur && (t < cur.end + 1.5 || !next) ? i : -1;
    const gapFrom = cur ? cur.end : 0;
    const gap = active < 0 && next && next.start - gapFrom > 3 && next.start - t > 0.5;
    const anchor = active >= 0 ? active : Math.min(i + 1, lines.length - 1);

    const key = `${active}|${anchor}|${gap}|${settings.style}`;
    if (key !== layoutKey) {
      layoutKey = key;
      layout(lines, active, anchor, gap);
    }

    el.dots.classList.toggle('show', !!gap);
    if (gap) {
      const g = clamp01((t - gapFrom) / (next.start - gapFrom));
      el.dots.querySelectorAll('i').forEach((d, k) => d.classList.toggle('on', g > (k + 1) / 4));
    }

    let nowIdx = -1, lastSung = 0;
    if (active >= 0) {
      const speed = TYPE_SPEED[settings.style] || 1.5;
      lines[active].words.forEach((w, k) => {
        const p = clamp01((t - w.start) / Math.max(0.05, w.end - w.start));
        const state = p >= 1 ? 'sung' : p > 0 ? 'now' : '';
        if (state !== w.state) {
          w.el.classList.toggle('sung', state === 'sung');
          w.el.classList.toggle('now', state === 'now');
          if (state === 'sung') w.el.style.setProperty('--p', 1); // Karaoke: fully filled
          w.state = state;
        }
        if (state === 'sung') lastSung = k;
        if (state === 'now') {
          w.el.style.setProperty('--p', p.toFixed(3));
          nowIdx = k;
        }
        // Typing: letters light one at a time; each newly lit letter blooms (see .c.on in style.css).
        const n = w.chars.length;
        const lit = state === 'sung' ? n : state === 'now' ? Math.ceil(clamp01(p * speed) * n) : 0;
        if (lit !== w.lit) {
          w.chars.forEach((c, j) => c.classList.toggle('on', j < lit));
          w.lit = lit;
        }
      });
    }
    beatWord = nowIdx >= 0 ? lines[active].words[nowIdx].el : null;
    // Captions: show the group of words being sung (or just sung), and pop it in when the group changes.
    if (active >= 0 && settings.style === 'captions') {
      const l = lines[active], chunk = l.words[nowIdx >= 0 ? nowIdx : lastSung].chunk;
      if (chunk !== l.chunk) {
        l.chunk = chunk;
        l.words.forEach((w) => w.el.classList.toggle('in', w.chunk === chunk));
      }
    }
    if (nowIdx !== lastNow) {
      if (nowIdx >= 0 && clock.playing) {
        pulse = 1;
        const w = lines[active].words[nowIdx];
        if (w.kh != null) { // a keyword: the edge flashes its colour
          beatScopes[3].style.setProperty('--kwc', `hsl(${w.kh} 95% 62%)`);
          kwPulse = 1;
        }
      }
      lastNow = nowIdx;
    }
    body.classList.toggle('gap', !!gap);
    if (settings.style === 'constellation') Stars.frame(t, lines, active, audio, ts);
  } else {
    beatWord = null;
    el.dots.classList.remove('show');
    body.classList.remove('gap');
    if (settings.style === 'constellation') Stars.frame(t, [], -1, audio, ts);
  }
  if (MOTION[settings.style]) motionFrame(t);

  pulse = Math.max(0, pulse - dt * 2.4);
  kwPulse = Math.max(0, kwPulse - dt * 1.6);
  hear(dt, ts);
  // One "energy" drives every reactive effect: the beat when we can hear it, sung words always.
  const energy = Math.max(pulse * 0.8, audio.kick, audio.level * 0.6);
  const beat = { '--kick': audio.kick.toFixed(3), '--level': audio.level.toFixed(3), '--energy': energy.toFixed(3), '--kwpulse': kwPulse.toFixed(3) };
  setBeat(beatScopes, beat);
  if (beatWord) setBeat([beatWord], beat);
  if (clock.duration) {
    const s = Math.min(position(), clock.duration);
    el.bar.style.transform = `scaleX(${s / clock.duration})`;
    const prog = (s / clock.duration).toFixed(3); // the ring round the cover in the controls
    if (prog !== lastProg) el.ctlArt.style.setProperty('--prog', (lastProg = prog));
    const cur = mmss(s), dur = mmss(clock.duration);
    if (el.cur.textContent !== cur) el.cur.textContent = cur; // rewriting the same text still costs a layout
    if (el.dur.textContent !== dur) el.dur.textContent = dur;
  }
  if (root.classList.contains('held')) asleep = true;
  // Paused or nothing playing, and every pulse has faded: nothing here moves, so look a few times a second instead
  // of every frame (the stars keep drifting, so that look keeps its frames).
  else if (!clock.playing && settings.style !== 'constellation' && !pulse && !kwPulse && !audio.kick) setTimeout(() => requestAnimationFrame(frame), 250);
  else requestAnimationFrame(frame);
}

// ---------- Hearing the music ----------
// The app asks Windows for the sound the PC is playing (loopback) and reads loudness and bass hits from it.
const audio = { level: 0, kick: 0, fired: false, bins: null, an: null, bassAvg: 0, peak: 0.05, lastKick: 0, demoBpm: 0 };

window.listen = async function listen() {
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    stream.getVideoTracks().forEach((tr) => tr.stop()); // only the sound is wanted
    if (!stream.getAudioTracks().length) throw new Error('no audio track');
    const ctx = new AudioContext();
    await ctx.resume();
    audio.an = ctx.createAnalyser();
    audio.an.fftSize = 1024;
    audio.an.smoothingTimeConstant = 0.55;
    ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks())).connect(audio.an);
    audio.bins = new Uint8Array(audio.an.frequencyBinCount);
    console.log('listening to system audio');
    setTimeout(() => console.log(`audio check: loudest so far ${audio.peak.toFixed(3)} (0.050 means silence)`), 6000);
  } catch (e) {
    console.log(`system audio unavailable, effects follow the lyrics only: ${e.message}`);
  }
};

function hear(dt, now) {
  audio.fired = false;
  audio.kick = Math.max(0, audio.kick - dt * 3.4);
  if (audio.demoBpm) { // browser preview: a steady beat stands in for real audio
    const beat = 60000 / audio.demoBpm;
    if (now - audio.lastKick > beat) { audio.lastKick = now; audio.kick = 1; audio.fired = true; }
    audio.level = 0.45 + 0.25 * Math.sin(now / 900);
    return;
  }
  if (!audio.an) return;
  audio.an.getByteFrequencyData(audio.bins);
  let bass = 0, all = 0;
  for (let i = 1; i < 7; i++) bass += audio.bins[i]; // ~40–300 Hz: kick drum and bass
  for (let i = 1; i < 180; i++) all += audio.bins[i];
  bass /= 6 * 255;
  all /= 179 * 255;
  audio.peak = Math.max(audio.peak * 0.9995, all); // slow auto-gain so quiet and loud songs both move
  const level = clamp01(all / audio.peak);
  audio.level += (level - audio.level) * (level > audio.level ? 0.5 : 0.08);
  if (bass > audio.bassAvg * 1.3 && bass > 0.35 && now - audio.lastKick > 180) {
    audio.kick = 1;
    audio.fired = true;
    audio.lastKick = now;
  }
  audio.bassAvg += (bass - audio.bassAvg) * 0.06;
}

// ---------- Which cover to show ----------
// Players hand over whatever image they have: a browser may share its own icon or a tiny video frame, and
// Apple Music a black square. Those are swapped for the album's real cover from Apple's catalogue.
const cover = { thumb: null, verdict: null, online: null, asked: null, key: null, app: '', shown: undefined };
// The app finds them; another device asks the computer for the one it found, so both show the same cover.
const lookUpCover = window.bridge?.artwork || (shareKey && ((meta) => fetch(`/artwork?k=${encodeURIComponent(shareKey)}&${new URLSearchParams(meta)}`)
  .then((r) => (r.ok ? r.text() : '')).then((url) => url || null, () => null)));
const BROWSER = /chrome|msedge|edge|firefox|308046B0AF4A39CB|brave|opera|vivaldi|arc|zen|safari|thebrowser/i;

function gotArt(url) {
  cover.thumb = url;
  cover.verdict = null;
  if (!url) { cover.online = null; return showArt(null); } // a song change: the new song's lookup starts with its title
  judgeArt(url).then((v) => {
    if (cover.thumb !== url) return;
    cover.verdict = v;
    pickArt();
  });
}

function pickArt() {
  if (cover.online) return showArt(cover.online);
  const v = cover.thumb ? cover.verdict : 'bad';
  if (!v) return; // still looking at it
  if (v === 'good' && !BROWSER.test(cover.app)) return showArt(cover.thumb);
  showArt(v === 'bad' ? null : cover.thumb); // a weak one stands in while a real cover is found
  if (!track || cover.asked === cover.key || !lookUpCover) return;
  const key = (cover.asked = cover.key);
  lookUpCover({ title: el.title.textContent, artist: el.artist.textContent }).then((url) => {
    if (!url || cover.key !== key) return;
    cover.online = url;
    showArt(url);
  });
}

function showArt(url) {
  if (url === cover.shown) return;
  cover.shown = url;
  setArt(url);
}

// 'good' (a real cover), 'weak' (tiny, or a wide video frame) or 'bad' (a black square, or an icon with see-through corners).
function judgeArt(url) {
  return new Promise((done) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = c.height = 24;
      const x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(img, 0, 0, 24, 24);
      const d = x.getImageData(0, 0, 24, 24).data;
      let bright = 0, clear = 0;
      for (let i = 0; i < d.length; i += 4) {
        bright = Math.max(bright, d[i] + d[i + 1] + d[i + 2]);
        if (d[i + 3] < 250) clear++;
      }
      const w = img.naturalWidth, h = img.naturalHeight;
      done(bright < 90 || clear > 20 ? 'bad' : Math.min(w, h) < 250 || Math.abs(w / h - 1) > 0.15 ? 'weak' : 'good');
    };
    img.onerror = () => done('bad');
    img.src = url;
  });
}

// ---------- Album colours ----------
const DEFAULT = { a: [268, 0.85], b: [320, 0.8] }; // paletteOf is in shared.js

function setArt(url) {
  body.classList.toggle('no-art', !url);
  document.querySelectorAll('img[data-art]').forEach((img) => (url ? (img.src = url) : img.removeAttribute('src')));
  motion.art = null;
  motion.scene = null;
  if (!url) return setPalette(DEFAULT);
  const img = new Image();
  img.onload = () => {
    setPalette(paletteOf(img));
    motion.art = img;
    motion.scene = null;
  };
  img.src = url;
}

function setPalette(p) {
  const { a, b } = p, cover = p !== DEFAULT;
  const sat = (s) => Math.round(Math.min(0.95, Math.max(0.5, s)) * 100);
  root.style.setProperty('--a', `hsl(${a[0]} ${sat(a[1])}% 60%)`);
  root.style.setProperty('--b', `hsl(${b[0]} ${sat(b[1])}% 60%)`);
  root.style.setProperty('--soft', `hsl(${a[0]} ${sat(a[1])}% 84%)`);
  root.style.setProperty('--soft-b', `hsl(${b[0]} ${sat(b[1])}% 82%)`);
  root.style.setProperty('--deep', `hsl(${a[0]} ${Math.round(a[1] * 45)}% 7%)`);
  // Keywords take the cover's corner of the colour wheel, muted for a black-and-white cover; every colour without one.
  root.style.setProperty('--ks', cover && a[1] < 0.3 ? '40%' : '95%');
  Stars.setColor(a[0], sat(a[1]));
  kwHues = keywordHues(cover ? p : null);
  recolourKeywords();
  motion.palette = { a, b };
}

// A new cover recolours the keywords already on screen, without laying the lyrics out again.
function recolourKeywords() {
  track?.lines.forEach((l, i) => {
    const seed = lineSeed(l.text, i);
    l.words.forEach((w, j) => {
      if (w.kh == null) return;
      w.kh = pickHue(kwHues, seed, j);
      w.el?.style.setProperty('--kh', w.kh);
    });
  });
}

// ---------- Pop and Cover: motion-graphics looks drawn full screen at the screen's own size (reel.js) ----------
// The song is prepared once (Reel.prepare) the moment its lyrics arrive; each frame is then drawn from song time.
const MOTION = { pop: true, cover: true };
const motion = { canvas: $('.motion'), scene: null, art: null, big: null, bigFor: '', palette: DEFAULT };
motion.ctx = motion.canvas.getContext('2d');
// Canvas text doesn't wait for web fonts; lay nothing out until both faces are in, or line breaks use the wrong widths.
Promise.all([document.fonts.load('900 100px "Inter Tight"'), document.fonts.load('100px "Instrument Serif"')]).then(() => (motion.fonts = true));

function motionFrame(t) {
  const c = motion.canvas, dpr = devicePixelRatio, w = c.clientWidth, h = c.clientHeight;
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  motion.ctx.setTransform(1, 0, 0, 1, 0, 0);
  motion.ctx.clearRect(0, 0, c.width, c.height);
  if (!track || track.status !== 'ready' || !motion.fonts) return;
  if (!motion.scene) {
    if (motion.bigFor !== track.key) fetchBigCover();
    motion.scene = Reel.prepare({ title: el.title.textContent, artist: el.artist.textContent, lines: track.lines, art: motion.big || motion.art, palette: motion.palette });
  }
  if (clock.duration) motion.scene.duration = clock.duration;
  motion.ctx.setTransform(dpr, 0, 0, dpr, 0, 0); // draw in CSS pixels, sharp on high-DPI screens
  Reel.drawLook(motion.ctx, settings.style, motion.scene, t, w, h);
}

// The cover Windows shares is ~300 px; ask the app for a large one for the Cover look.
function fetchBigCover() {
  const key = (motion.bigFor = track.key);
  motion.big = null;
  window.bridge?.artwork?.({ title: el.title.textContent, artist: el.artist.textContent }).then((url) => {
    if (!url || key !== track?.key) return;
    const img = new Image();
    img.onload = () => key === track?.key && ((motion.big = img), (motion.scene = null));
    img.src = url;
  });
}

// ---------- Clock ----------
// Each digit is its own element so Flip can flip just the digit that changed and Blood can hang drips off each one.
const dial = $('.dial');
dial.querySelector('.ticks').innerHTML = Array.from({ length: 12 }, (_, i) =>
  `<line x1="50" y1="${i % 3 ? 7 : 5}" x2="50" y2="${i % 3 ? 10 : 12}" transform="rotate(${i * 30} 50 50)"/>`).join('');
const hands = { h: dial.querySelector('.h'), m: dial.querySelector('.m'), s: dial.querySelector('.s') };

function setDigits(box, text) {
  while (box.children.length < text.length) box.append(document.createElement('b'));
  while (box.children.length > text.length) box.lastChild.remove();
  [...text].forEach((ch, i) => {
    const b = box.children[i];
    if (b.dataset.d === ch) return;
    b.dataset.d = ch;
    b.textContent = ch;
    b.classList.remove('turn');
    void b.offsetWidth; // restart the flip
    b.classList.add('turn');
    if (settings.clock === 'blood') addDrips(b);
  });
}

// Two or three drips per digit, at random spots and speeds, re-grown whenever the digit changes.
function addDrips(b) {
  for (let k = 0; k < 2 + (Math.random() < 0.5); k++) {
    const i = document.createElement('i');
    i.className = 'drip';
    i.style.left = `${18 + Math.random() * 60}%`;
    i.style.setProperty('--len', `${0.3 + Math.random() * 0.7}em`);
    i.style.setProperty('--dur', `${3 + Math.random() * 5}s`);
    i.style.animationDelay = `${-Math.random() * 4}s`;
    b.append(i);
  }
}

function tick() {
  const d = new Date();
  // The date in the interface language; the computer's own regional format when it's the same language.
  const loc = settings.locale || navigator.language, l = lang();
  el.date.textContent = d.toLocaleDateString(loc.toLowerCase().startsWith(l.slice(0, 2)) ? loc : l, { weekday: 'short', month: 'short', day: 'numeric' });
  const h = String(d.getHours() % 12 || 12), m = String(d.getMinutes()).padStart(2, '0');
  setDigits(el.time.querySelector('.hh'), settings.clock === 'stacked' || settings.clock === 'flip' ? h.padStart(2, '0') : h);
  setDigits(el.time.querySelector('.mm'), m);
  if (settings.clock === 'blood') el.time.querySelectorAll('b').forEach((b) => b.querySelector('.drip') || addDrips(b));
  const sec = d.getSeconds(), min = d.getMinutes() + sec / 60;
  hands.h.setAttribute('transform', `rotate(${(d.getHours() % 12 + min / 60) * 30} 50 50)`);
  hands.m.setAttribute('transform', `rotate(${min * 6} 50 50)`);
  hands.s.setAttribute('transform', `rotate(${sec * 6} 50 50)`);
}
setInterval(tick, 1000);

// ---------- Controls, settings dot and panel ----------
// The overlay lets clicks through everywhere except these; tell the app while the pointer is over one.
// The app reports the cursor about 20 times a second (clicks pass through us, so we can't rely on our own mouse events).
let overHit = false, panelTimer, moveTimer;
function pointerOver(target) {
  const on = volDrag || !!target?.closest?.('[data-hit]'); // a volume drag keeps the mouse even off the controls
  if (on === overHit) return;
  overHit = on;
  window.bridge?.send('interactive', on);
  // The panel closes a moment after the pointer leaves it.
  clearTimeout(panelTimer);
  if (!on && body.classList.contains('panel-open')) panelTimer = setTimeout(() => setPanel(false), 1200);
}
window.bridge?.on('pointer', ({ x, y }) => pointerOver(document.elementFromPoint(x, y)));
document.addEventListener('mousemove', (e) => {
  pointerOver(e.target);
  // Full screen hides the cursor until the mouse moves.
  body.classList.add('moving');
  clearTimeout(moveTimer);
  moveTimer = setTimeout(() => body.classList.remove('moving'), 2200);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && settings.fullscreen) change({ fullscreen: false });
  if (e.key === 'F11') { e.preventDefault(); change({ fullscreen: !settings.fullscreen }); }
  // ← / → step through the looks, whenever this page has the keyboard (full screen, or another device).
  // The volume bar keeps its own arrows while it has focus (it marks them handled).
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.defaultPrevented && !e.ctrlKey && !e.altKey && !e.metaKey) {
    e.preventDefault();
    stepLook(e.key === 'ArrowRight' ? 1 : -1);
  }
});
// The looks, in the panel's order (the one place they're listed on this page).
const lookButtons = () => [...document.querySelectorAll('.seg[data-key="style"] button')];
const lookName = (id) => lookButtons().find((b) => b.dataset.val === id)?.textContent || id;
function stepLook(d) {
  const looks = lookButtons().map((b) => b.dataset.val);
  change({ style: looks[(looks.indexOf(settings.style) + d + looks.length) % looks.length] });
}
function setPanel(open) {
  body.classList.toggle('panel-open', open);
  el.dot.setAttribute('aria-expanded', open);
}
// In the app the dot opens the Settings window; on another device (no app) it opens the small panel.
el.dot.addEventListener('click', () => (window.bridge ? window.bridge.send('open-settings') : setPanel(!body.classList.contains('panel-open'))));
// One handler for every button in the controls and the panel.
document.addEventListener('click', (e) => {
  const b = e.target.closest('.controls button, .panel button');
  if (!b) return;
  const seg = b.parentElement.dataset.key;
  if (b.dataset.cmd) control(b.dataset.cmd);
  else if (seg) change({ [seg]: b.dataset.val });
  else if (b.dataset.toggle) change({ [b.dataset.toggle]: !settings[b.dataset.toggle] });
  else if (b.dataset.nudge) change({ offset: +b.dataset.nudge ? settings.offset + +b.dataset.nudge : 0 });
});

// Commands for the player: through the app, or from another device through the computer's sharing link.
function control(cmd) {
  if (window.bridge) window.bridge.send('control', cmd);
  else if (shareKey) fetch(`/control?k=${encodeURIComponent(shareKey)}&cmd=${encodeURIComponent(cmd)}`, { method: 'POST' }).catch(() => {});
}

// ---------- Volume: the computer's speakers ----------
// Drag or click the bar, scroll over it, or use the arrow keys when it has focus.
let volume = 0, volTouched = 0, volDrag = false, volSent = 0, volTimer;
function showVolume(v) {
  volume = v;
  body.classList.add('has-vol');
  el.ctlBar.style.transform = `scaleY(${v})`;
  el.vol.setAttribute('aria-valuenow', Math.round(v * 100));
}
function setVolume(v) {
  showVolume(Math.round(clamp01(v) * 100) / 100);
  volTouched = performance.now();
  clearTimeout(volTimer);
  const send = () => { volSent = performance.now(); control(`vol ${volume.toFixed(2)}`); };
  if (performance.now() - volSent > 80) send(); // at most ~12 changes a second while dragging, and always the last one
  else volTimer = setTimeout(send, 80);
}
const volAt = (e) => { const r = el.vol.getBoundingClientRect(); return 1 - (e.clientY - r.top) / r.height; };
el.vol.addEventListener('pointerdown', (e) => {
  volDrag = true;
  el.vol.classList.add('dragging');
  el.vol.setPointerCapture(e.pointerId);
  setVolume(volAt(e));
});
el.vol.addEventListener('pointermove', (e) => volDrag && setVolume(volAt(e)));
const endDrag = () => { volDrag = false; el.vol.classList.remove('dragging'); };
el.vol.addEventListener('pointerup', endDrag);
el.vol.addEventListener('pointercancel', endDrag);
el.vol.addEventListener('wheel', (e) => { e.preventDefault(); setVolume(volume - Math.sign(e.deltaY) * 0.05); }, { passive: false });
el.vol.addEventListener('keydown', (e) => {
  const d = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05 }[e.key];
  if (d) { e.preventDefault(); setVolume(volume + d); }
});

// An original song for demos and the website, so they never show anyone else's lyrics.
const SAMPLE = {
  title: 'Afterglow', artist: 'Lyric Shower',
  rec: { duration: 60, syncedLyrics: [
    '[00:01.00]Turn the lights down, let the city hum',
    '[00:05.00]Every word I never said is starting to come',
    '[00:09.20]Out of the speakers, glowing on the glass',
    '[00:13.20]Little silver letters as the seconds pass',
    '[00:17.40]Oh, the night is singing back to me',
    '[00:21.40]Every line in colour, every beat',
    '[00:25.60]Hold on to the afterglow',
    '[00:29.60]Words like fireflies, lighting up slow',
    '[00:33.80]Hold on to the afterglow',
    '[00:37.80]Every song is shining, word by word',
    '[00:42.00]Windows open, starlight on the floor',
    '[00:46.00]Someone singing softly through the door',
    '[00:50.20]Hold on to the afterglow',
    '[00:54.20]Words like fireflies, lighting up slow',
  ].join('\n') },
};

// ---------- Wiring ----------
if (window.bridge) {
  window.bridge.on('now', (line) => { try { onNow(JSON.parse(line)); } catch (e) { console.error(e); } });
  window.bridge.on('settings', applySettings);
} else if (shareKey) {
  // Another device: follow the computer's song live over the local network.
  root.classList.add('remote');
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('lyric-shower-look')) || {}; } catch {}
  // The edge glow redraws the whole screen every frame: off unless this device turned it on, so a phone keeps time
  applySettings({ glow: false, ...saved, fullscreen: false, offset: Number.isFinite(saved.offset) ? saved.offset : 0 });
  const events = new EventSource(`/events?k=${encodeURIComponent(shareKey)}`);
  events.onmessage = (e) => { try { onNow(JSON.parse(e.data)); } catch (err) { console.error(err); } };
  events.onerror = () => toast(say('n_lost'));
  events.onopen = () => el.toast.classList.remove('show');
  document.addEventListener('fullscreenchange', () => applySettings({ fullscreen: !!document.fullscreenElement }));
} else {
  // Opened in a normal browser: play a demo track so the styles can be previewed (index.html?style=lens&t=60, &pause freezes it).
  root.classList.add('demo');
  const q = new URLSearchParams(location.search);
  applySettings({ style: q.get('style') || 'aura', bg: q.get('bg') || 'art', clock: q.get('clock') || 'bold', clockColor: q.get('color') || 'auto' });
  audio.demoBpm = q.has('pause') ? 0 : 171; // a steady beat in place of real audio
  // Plays Lyric Shower's own little song, looping, with no lyrics fetched (this page is public on the website).
  // &real plays a well-known song from LRCLIB instead, to check real word timings while developing.
  const real = q.has('real');
  const from = +(q.get('t') || (real ? 27 : 0));
  let started = performance.now(), heldAt = 0;
  // The website runs this preview on its own page thread, so it holds the preview still while the page
  // scrolls or the preview is off screen, and lets it carry on from the same spot afterwards.
  addEventListener('message', (e) => {
    if (e.origin !== location.origin || typeof e.data?.hold !== 'boolean' || e.data.hold === !!heldAt) return;
    if (e.data.hold) heldAt = performance.now();
    else {
      started += performance.now() - heldAt;
      heldAt = 0;
      if (asleep) { asleep = false; requestAnimationFrame(frame); }
    }
    root.classList.toggle('held', !!heldAt);
  });
  if (q.get('art')) setArt(q.get('art'));
  const song = real ? { title: 'Blinding Lights', artist: 'The Weeknd', album: 'After Hours', duration: 200 }
    : { title: SAMPLE.title, artist: SAMPLE.artist, album: 'Demo', duration: SAMPLE.rec.duration };
  setInterval(() => {
    if (heldAt) return;
    const t = q.has('pause') ? from : from + (performance.now() - started) / 1000;
    onNow({ ...song, playing: !q.has('pause'), pos: real ? t : t % song.duration });
  }, 250);
}
requestAnimationFrame(frame);
