const { app, BrowserWindow, screen, Tray, Menu, globalShortcut, nativeImage, session, desktopCapturer, ipcMain, shell, nativeTheme } = require('electron');
const { spawn } = require('child_process');
const crypto = require('crypto');
const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');
const I18N = require('./i18n');

const STYLES = {
  aura: 'Aura', lens: 'Lens', kinetic: 'Kinetic', constellation: 'Stars', messages: 'Messages',
  karaoke: 'Karaoke', captions: 'Captions', typewriter: 'Terminal', pop: 'Pop', cover: 'Cover',
};
const BACKGROUNDS = { art: 'Album art', black: 'Black', clear: 'See-through' };
const CLOCKS = {
  bold: 'Bold', thin: 'Thin', serif: 'Serif', stacked: 'Stacked', outline: 'Outline', neon: 'Neon',
  glass: 'Glass', liquid: 'Liquid glass', flip: 'Flip', dots: 'LED dots', analog: 'Analog', blood: 'Blood drip',
};
const CLOCK_COLORS = ['auto', 'white', 'album', 'gradient', 'rainbow', 'red', 'amber', 'mint', 'sky', 'pink', 'lilac'];
// Keep using the folder from before the app had a display name, so saved settings and plans carry over.
app.setPath('userData', path.join(app.getPath('appData'), 'lyric-shower'));
const settingsFile = path.join(app.getPath('userData'), 'settings.json');
let settings = {
  style: 'aura', glow: true, bg: 'art', colorWords: true, chrome: true, offset: 0, visible: true,
  clock: 'bold', clockColor: 'auto', fullscreen: false, lang: 'auto', float: false,
};
try {
  const saved = JSON.parse(fs.readFileSync(settingsFile, 'utf8').replace(/^\uFEFF/, ''));
  if ('backdrop' in saved && !('bg' in saved)) saved.bg = saved.backdrop ? 'art' : 'clear'; // older settings files
  delete saved.backdrop;
  if (saved.style === 'reel') saved.style = saved.reelStyle === 'cover' ? 'cover' : 'pop'; // the Reel look became the Pop and Cover looks
  delete saved.reelStyle;
  settings = { ...settings, ...saved, fullscreen: false }; // always start as the overlay
} catch {}

// What the page's settings panel may change, and how each value is checked.
const SETTABLE = {
  style: (v) => v in STYLES, bg: (v) => v in BACKGROUNDS, glow: (v) => typeof v === 'boolean',
  colorWords: (v) => typeof v === 'boolean', chrome: (v) => typeof v === 'boolean',
  offset: (v) => Number.isFinite(v) && Math.abs(v) <= 30,
  clock: (v) => v in CLOCKS, clockColor: (v) => CLOCK_COLORS.includes(v), fullscreen: (v) => typeof v === 'boolean',
  visible: (v) => typeof v === 'boolean', lang: (v) => v === 'auto' || v in I18N.LANGS, float: (v) => typeof v === 'boolean',
};

let win, tray, player, studio, shareWin, settingsWin, quitting = false;
// On a Mac the lyrics live in a normal window: no see-through layer over the whole screen and no edge glow (a layer
// over the whole screen, redrawn 60 times a second, overheated a fanless MacBook; a window redraws only itself).
// Its full screen is the Mac's own, in a space of its own like any Mac app's: the green button, ⌃⌘F or Ctrl+Option+F.
const windowed = process.platform === 'darwin';
let macFull = false; // the Mac window is in (or still leaving) its full screen
const backgrounds = () => Object.keys(BACKGROUNDS).filter((id) => !(windowed && id === 'clear')); // see-through needs the overlay
let playing = null, playingArt = null, savedVideo = null; // what the helper last reported, for the studio
const studioOpen = () => studio && !studio.isDestroyed();
const send = (ch, v) => win && !win.isDestroyed() && win.webContents.send(ch, v);
// The interface language: the one picked in Settings, or the computer's when we speak it.
const ui = () => I18N.resolve(settings.lang, app.getLocale());
const tr = (key, vars) => I18N.t(ui(), key, vars);
// What the pages are told: the saved settings plus the language to show them in.
const view = () => ({ ...settings, ui: ui(), locale: app.getLocale() });
function sendSettings() {
  send('settings', windowed ? { ...view(), windowed, glow: false } : view());
  if (settingsWin && !settingsWin.isDestroyed()) settingsWin.webContents.send('settings', view());
}

function update(patch) {
  if (patch.fullscreen) patch.visible = true;
  if (patch.visible === false) patch.fullscreen = false;
  const modeChanged = ['fullscreen', 'float'].some((k) => k in patch && patch[k] !== settings[k]);
  settings = { ...settings, ...patch };
  settings.offset = Math.round(settings.offset * 100) / 100;
  fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
  fs.writeFileSync(settingsFile, JSON.stringify({ ...settings, fullscreen: false }));
  sendSettings();
  if ('offset' in patch) toDevices(offsetLine());
  if (modeChanged) applyMode();
  if (!settings.visible || studioOpen()) hideLyrics();
  else if (settings.fullscreen) { // brought forward as it goes full screen, not at every change (Settings stays in front)
    if (modeChanged || !win.isVisible()) windowed ? reveal() : (win.show(), win.focus());
  } else if (!win.isVisible()) windowed ? reveal() : win.showInactive(); // the overlay: showing again would lift it above the app in use
  buildMenu();
}
// The Mac's window, brought to the front (a menu-bar app isn't the active app until it asks)
const reveal = () => { win.show(); app.focus({ steal: true }); };
// A Mac window on its way out of full screen is hidden once it's back on the desktop: hidden mid-way, it left an empty
// black space behind.
function hideLyrics() {
  if (macFull) win.once('leave-full-screen', () => (!settings.visible || studioOpen()) && win.hide());
  else win.hide();
}

// Overlay: clicks fall through to the desktop except over the controls. Full screen: a normal window that takes the mouse and keys.
// On top of other apps only in full screen or when set to float; otherwise it sits on the desktop like a widget
// and the apps in use cover it. Settings and the sharing window follow, so they're never stuck under it.
// The Mac's window floats like any floating window (the overlay's level is above even full-screen apps); in its own
// full screen it has a space to itself, so nothing needs to float.
const onTop = () => (windowed ? settings.float && !settings.fullscreen : settings.fullscreen || settings.float);
const topLevel = windowed ? 'floating' : 'screen-saver';
function applyMode() {
  if (!windowed) {
    win.setFocusable(settings.fullscreen);
    win.setIgnoreMouseEvents(!settings.fullscreen);
  }
  for (const w of [win, settingsWin, shareWin]) {
    if (w && !w.isDestroyed() && !(w === win && macFull)) w.setAlwaysOnTop(onTop(), topLevel); // the Mac window: once it's out of full screen
  }
  if (windowed) win.setFullScreen(settings.fullscreen); // Electron skips a change it's already making
}

// What's playing: Apple scripting on a Mac (now-mac.js); on Windows a small helper reading the media session
// (now.py: bundled as now.exe in the installed app, run with Python from source).
function startHelper() {
  const onLine = (line) => {
    send('now', line);
    remember(line);
  };
  const fail = (why) => !quitting && onLine(JSON.stringify({ error: tr('e_cantRead', { why }) }));
  if (process.platform === 'darwin') {
    player = require('./now-mac').startMacHelper(onLine, fail);
    return;
  }
  const proc = app.isPackaged
    ? spawn(path.join(process.resourcesPath, 'helper', 'now.exe'), [], { windowsHide: true })
    : spawn('python', [path.join(__dirname, 'now.py')], { windowsHide: true });
  let buf = '';
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (d) => {
    buf += d;
    for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) onLine(buf.slice(0, i));
  });
  proc.stderr.on('data', (d) => console.error(String(d).trim()));
  proc.on('error', (e) => fail(e.code !== 'ENOENT' ? e.message
    : app.isPackaged ? tr('e_reinstall')
    : 'Python was not found. Install Python 3, then run: pip install -r requirements.txt'));
  proc.on('exit', (code) => code !== null && fail(tr('e_stopped', { code })));
  player = { command: (cmd) => proc.stdin.writable && proc.stdin.write(`${cmd}\n`), stop: () => proc.kill() };
}

// What the helpers accept: play/pause and skips, or a volume from 0 to 1 ("vol 0.42").
const playerCommand = (cmd) => ['toggle', 'next', 'prev'].includes(cmd) || /^vol (0(\.\d{1,3})?|1(\.0{1,3})?)$/.test(cmd);

// Keep the latest song and cover for the studio and other devices, and pass every update on to them.
let lastNowLine = null, lastArtLine = null;
function remember(line) {
  let m;
  try { m = JSON.parse(line); } catch { return; }
  if ('art' in m) lastArtLine = line;
  else lastNowLine = line;
  toDevices(line);
  if ('art' in m) playingArt = m.art;
  else if ('title' in m) {
    const changed = (m.title && `${m.title}|${m.artist}`) !== (playing && `${playing.title}|${playing.artist}`);
    playing = m.title ? m : null;
    if (changed && studioOpen()) studio.webContents.send('studio-now', playing);
  }
}

// The video studio: its own normal window. The overlay steps aside while it's open, since it would cover it.
function openStudio() {
  if (studioOpen()) return studio.focus();
  if (settings.fullscreen) update({ fullscreen: false });
  studio = new BrowserWindow({
    width: 1240, height: 860, minWidth: 900, minHeight: 640, backgroundColor: '#0c0a10', autoHideMenuBar: true,
    title: 'Lyric Shower Studio', webPreferences: { preload: path.join(__dirname, 'studio-preload.js') },
  });
  studio.loadFile('studio.html');
  hideLyrics();
  studio.on('closed', () => {
    studio = null;
    if (settings.visible) { win.showInactive(); if (!windowed) win.setBounds(screen.getPrimaryDisplay().bounds); }
  });
}

// A large cover from Apple's public catalogue search (the one Windows shares is ~300 px, and browsers or Apple Music
// sometimes share an icon or a black square). Only the song's title and artist are sent; each song is asked once.
const covers = new Map();
function artwork(meta = {}) {
  const key = `${meta.title}\u0000${meta.artist}`;
  if (!covers.has(key)) {
    if (covers.size > 30) covers.delete(covers.keys().next().value);
    covers.set(key, findCover(meta).catch(() => null));
  }
  return covers.get(key);
}
async function findCover({ title, artist } = {}) {
  if (typeof title !== 'string' || typeof artist !== 'string') return null;
  const q = new URLSearchParams({ term: `${artist} ${title}`.slice(0, 200), media: 'music', entity: 'song', limit: '5' });
  const res = await fetch(`https://itunes.apple.com/search?${q}`, { signal: AbortSignal.timeout(6000) });
  if (!res.ok) return null;
  const { results = [] } = await res.json();
  const norm = (x) => String(x).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  // Only a real match: same title, and the same (first) artist. A wrong cover is worse than none.
  const t = norm(title), a = norm(artist.split(/,|&| x | feat\.? | ft\.? /i)[0]);
  const hit = results.find((r) => {
    const rt = norm(r.trackName), ra = norm(r.artistName);
    return (rt.startsWith(t) || t.startsWith(rt)) && rt.length > 0 && (ra.includes(a) || a.includes(ra));
  });
  if (!hit || !hit.artworkUrl100) return null;
  const img = await fetch(hit.artworkUrl100.replace('100x100bb', '1200x1200bb'), { signal: AbortSignal.timeout(8000) });
  if (!img.ok) return null;
  return `data:${img.headers.get('content-type') || 'image/jpeg'};base64,${Buffer.from(await img.arrayBuffer()).toString('base64')}`;
}

// ---------- AI direction for the video studio's AI style ----------
// Claude reads the whole lyric sheet and plans a scene per line; director.js has the same plan made locally,
// which plays until (and wherever) this one isn't ready. Plans are kept on disk, so a song is only planned once.
const MOTIFS = ['rain', 'fire', 'night', 'city', 'ocean', 'love', 'heartbreak', 'money', 'speed', 'snow', 'smoke', 'lightning', 'sun', 'bloom', 'crown', 'dance', 'time', 'eyes', 'phone', 'devil', 'angel'];
const PLAN_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['scenes'],
  properties: {
    scenes: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        required: ['line', 'motif', 'emoji', 'hue', 'layout', 'transition', 'emphasis', 'energy'],
        properties: {
          line: { type: 'integer' },
          motif: { type: 'string', enum: MOTIFS },
          emoji: { type: 'string' },
          hue: { type: 'integer' },
          layout: { type: 'string', enum: ['giant', 'stack', 'left', 'split', 'tilt'] },
          transition: { type: 'string', enum: ['zoom', 'slide', 'cut', 'flash', 'glitch'] },
          emphasis: { type: 'array', items: { type: 'string' } },
          energy: { type: 'number' },
        },
      },
    },
  },
};
const DIRECTOR_PROMPT = `You direct short lyric music videos, the kind posted as Instagram Reels. A renderer turns your plan into motion graphics, one scene per lyric line, in time with the song.

For every line, plan its scene:
- motif: what the line is about or the feeling behind it, read from its meaning and the song's story, not only its literal words. The renderer draws it as a particle effect: rain (rain streaks), fire (rising embers), night (stars and shooting stars), city (soft city-light bokeh), ocean (waves), love (rising hearts), heartbreak (falling broken hearts), money (falling cash), speed (light streaks flying past), snow, smoke (drifting haze), lightning (lightning flashes), sun (light rays), bloom (falling petals), crown (sparkles), dance (disco beams), time (floating dust), eyes (bokeh), phone (bokeh), devil (embers), angel (light rays).
- emoji: one emoji that depicts the line, shown big when its key word is sung; an empty string when nothing fits well.
- hue: the scene's main colour, 0 to 359.
- layout: giant (huge centred type, for hooks and choruses), stack (centred stack), left (left-aligned, conversational), split (one word blown up between smaller ones), tilt (angled, energetic).
- transition: how the scene cuts in: zoom, slide, cut, flash (a burst of light, for the start of a chorus or a drop) or glitch (colour-split, for aggressive lines).
- emphasis: one to three words copied exactly from the line, the ones to blow up in colour.
- energy: 0 to 1, how hard the scene hits.

Keep a visual through-line: neighbouring lines in one section usually share a motif and hue, and the look changes when the section changes. Choruses hit harder and stay recognisable each time they come back. Vary layouts across verses. Plan every line, using its index.`;

async function direct(req) {
  if (!req || typeof req.title !== 'string' || typeof req.artist !== 'string' || !Array.isArray(req.lines) || req.lines.length > 400) return { error: 'bad request' };
  const lines = req.lines.map((l) => ({ text: String(l && l.text).slice(0, 300), start: Number(l && l.start) || 0 }));
  const id = crypto.createHash('sha1').update(JSON.stringify([req.title, req.artist, lines.map((l) => l.text)])).digest('hex');
  const file = path.join(app.getPath('userData'), 'directions', `${id}.json`);
  try { return { scenes: JSON.parse(fs.readFileSync(file, 'utf8')), cached: true }; } catch {}

  const Anthropic = require('@anthropic-ai/sdk').default;
  const sheet = lines.map((l, i) => `${i} [${Math.floor(l.start / 60)}:${String(Math.floor(l.start % 60)).padStart(2, '0')}] ${l.text}`).join('\n');
  let res;
  try {
    res = await new Anthropic().beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default', // if the model declines, Anthropic's recommended fallback model answers instead
      output_config: { effort: 'low', format: { type: 'json_schema', schema: PLAN_SCHEMA } },
      system: DIRECTOR_PROMPT,
      messages: [{ role: 'user', content: `Song: "${req.title.slice(0, 200)}" by ${req.artist.slice(0, 200)}\n\nLyrics (index, start time, line):\n${sheet}` }],
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return { error: 'The Anthropic API key was not accepted.' };
    if (e instanceof Anthropic.RateLimitError) return { error: 'The Anthropic API is rate limiting this key; try again shortly.' };
    if (e instanceof Anthropic.APIConnectionError) return { error: "Can't reach the Anthropic API." };
    if (e instanceof Anthropic.APIError) return { error: `The Anthropic API returned an error (${e.status}).` };
    return { error: 'no-key' }; // the SDK found no credentials, so nothing was sent
  }
  if (res.stop_reason !== 'end_turn') return { error: `The plan stopped early (${res.stop_reason}).` };
  let scenes;
  try { scenes = JSON.parse(res.content.find((b) => b.type === 'text').text).scenes; } catch { return { error: 'The plan came back unreadable.' }; }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(scenes));
  return { scenes };
}

// ---------- Other devices: an iPad, phone or computer on the same Wi-Fi shows the lyrics in its browser ----------
// Off until the user opens "Show on another device". A random key in the link keeps others on the network out:
// without it a browser gets the page but no song and no controls.
const SHARE_PORT = 7171;
const SHARE_FILES = /^\/(index\.html|style\.css|fonts\.css|i18n\.js|renderer\.js|lyrics\.js|shared\.js|stars\.js|reel\.js|assets\/fonts\/[\w.-]+\.woff2)$/; // every file index.html loads (test.js checks)
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.woff2': 'font/woff2' };
const shareClients = new Set();
const toDevices = (line) => { for (const res of shareClients) res.write(`data: ${line}\n\n`); };
const offsetLine = () => JSON.stringify({ offset: settings.offset }); // the lyric timing set here, for the other devices too
let shareServer = null;

function startShare() {
  if (shareServer) return;
  shareServer = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://local');
    const allowed = !!settings.shareKey && url.searchParams.get('k') === settings.shareKey;
    if (url.pathname === '/events' && allowed) { // the song, live (Server-Sent Events)
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      for (const line of [offsetLine(), lastArtLine, lastNowLine]) if (line) res.write(`data: ${line}\n\n`);
      shareClients.add(res);
      req.on('close', () => shareClients.delete(res));
      return;
    }
    if (url.pathname === '/artwork' && allowed) { // the cover the app found for the song, so every device shows the same one
      artwork({ title: url.searchParams.get('title'), artist: url.searchParams.get('artist') })
        .then((cover) => res.writeHead(200, { 'Content-Type': 'text/plain' }).end(cover || ''));
      return;
    }
    if (url.pathname === '/control' && req.method === 'POST' && allowed) {
      const cmd = url.searchParams.get('cmd');
      if (playerCommand(cmd)) player?.command(cmd);
      return res.writeHead(204).end();
    }
    const file = url.pathname === '/' ? '/index.html' : url.pathname;
    if (!SHARE_FILES.test(file)) return res.writeHead(404).end();
    fs.readFile(path.join(__dirname, file), (err, data) => {
      if (err) return res.writeHead(404).end();
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] });
      res.end(data);
    });
  });
  shareServer.on('error', (e) => {
    console.error(`sharing to other devices stopped: ${e.message}`);
    shareServer = null;
  });
  shareServer.listen(SHARE_PORT, '0.0.0.0');
}

function stopShare() {
  for (const res of shareClients) res.end();
  shareClients.clear();
  shareServer?.close();
  shareServer = null;
}

// This computer's address on the local network (a private one when there are several).
function lanAddress() {
  const all = Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal);
  return (all.find((a) => /^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))\./.test(a.address)) || all[0] || { address: 'localhost' }).address;
}

async function openShare() {
  update({ share: true, shareKey: settings.shareKey || crypto.randomBytes(8).toString('hex') });
  startShare();
  const url = `http://${lanAddress()}:${SHARE_PORT}/?k=${settings.shareKey}`;
  const qr = await require('qrcode').toDataURL(url, { margin: 1, width: 360 });
  if (shareWin && !shareWin.isDestroyed()) shareWin.close();
  const w = (shareWin = new BrowserWindow({
    width: 440, height: 640, resizable: false, show: false, title: tr('s_window'), backgroundColor: '#0c0a10', autoHideMenuBar: true,
  }));
  w.setAlwaysOnTop(onTop(), topLevel); // above the lyrics when they're on top
  overFullScreen(w);
  w.loadFile('share.html', { query: { url, qr, lang: ui() } });
  w.once('ready-to-show', () => w.show());
}

// The Mac: Settings and the sharing window open over the lyrics' full screen. A window that may go full screen itself
// opens full screen in a space of its own there (as macOS does for any app's new windows), covering the lyrics.
function overFullScreen(w) {
  if (!windowed) return;
  w.setFullScreenable(false);
  w.setVisibleOnAllWorkspaces(false, { visibleOnFullScreen: true, skipTransformProcessType: true });
}

// Settings: a window of its own in the style of macOS System Settings (settings.html). It floats above the
// overlay, so changes show live around it. On a Mac it gets the real traffic lights and sidebar vibrancy.
// Glass: the system blurs whatever is behind the window (Windows 11's acrylic, a Mac's vibrancy) and the page draws
// liquid-glass panes over it. Older Windows has no such material, so it keeps a solid background.
const glassWindows = process.platform === 'darwin' || (process.platform === 'win32' && Number(os.release().split('.')[2]) >= 22621);
function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) return settingsWin.focus();
  const mac = process.platform === 'darwin';
  settingsWin = new BrowserWindow({
    width: 780, height: 560, minWidth: 700, minHeight: 480, show: false, title: tr('settings'),
    frame: mac, titleBarStyle: mac ? 'hiddenInset' : undefined, trafficLightPosition: { x: 18, y: 18 },
    vibrancy: mac ? 'under-window' : undefined, visualEffectState: 'active',
    backgroundMaterial: glassWindows && !mac ? 'acrylic' : undefined,
    backgroundColor: glassWindows ? '#00000000' : nativeTheme.shouldUseDarkColors ? '#1e1e1e' : '#f2f2f2',
    autoHideMenuBar: true, webPreferences: { preload: path.join(__dirname, 'settings-preload.js') },
  });
  settingsWin.setAlwaysOnTop(onTop(), topLevel); // above the lyrics when they're on top
  overFullScreen(settingsWin);
  settingsWin.loadFile('settings.html');
  settingsWin.once('ready-to-show', () => settingsWin.show());
}

function settingsAction(e, name) {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (name === 'close') w?.close();
  else if (name === 'minimize') w?.minimize();
  else if (name === 'zoom') w?.isMaximized() ? w.unmaximize() : w?.maximize();
  else if (name === 'studio') openStudio();
  else if (name === 'share') openShare();
  else if (name === 'share-off') { update({ share: false }); stopShare(); }
  else if (name === 'website') shell.openExternal('https://lyric-shower.vercel.app');
  else if (name === 'quit') app.quit();
}

// Saves a finished video to Videos\Lyric Shower, never overwriting an earlier one.
function saveVideo(name, bytes) {
  if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > 2 ** 31) throw new Error('not a video');
  const base = String(name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Lyric video';
  const dir = path.join(app.getPath('videos'), 'Lyric Shower');
  fs.mkdirSync(dir, { recursive: true });
  let file = path.join(dir, `${base}.mp4`);
  for (let n = 2; fs.existsSync(file); n++) file = path.join(dir, `${base} (${n}).mp4`);
  fs.writeFileSync(file, bytes);
  savedVideo = file;
  return path.basename(file);
}

// Tray icon drawn in code: a soft ring, so there is no image file to ship.
function trayIcon() {
  const n = 32, px = Buffer.alloc(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const d = Math.hypot(x - 15.5, y - 15.5), a = Math.max(0, 1 - Math.abs(d - 10) / 3.5);
    px.set([250, 140, 200, Math.round(a * 255)], (y * n + x) * 4); // BGRA
  }
  return nativeImage.createFromBitmap(px, { width: n, height: n, scaleFactor: 2 });
}

function buildMenu() {
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: tr('m_settings'), click: openSettings },
    { type: 'separator' },
    { label: tr('visible'), type: 'checkbox', checked: settings.visible, accelerator: 'Ctrl+Alt+L', click: () => update({ visible: !settings.visible }) },
    { label: tr('fullscreen'), type: 'checkbox', checked: settings.fullscreen, accelerator: 'Ctrl+Alt+F', click: () => update({ fullscreen: !settings.fullscreen }) },
    { label: tr('float'), type: 'checkbox', checked: settings.float, click: () => update({ float: !settings.float }) },
    { label: tr('m_video'), accelerator: 'Ctrl+Alt+V', click: openStudio },
    { label: tr('m_shareOpen'), click: openShare },
    { label: tr('m_shareOn'), type: 'checkbox', checked: !!settings.share, click: () => (settings.share ? (update({ share: false }), stopShare()) : openShare()) },
    { type: 'separator' },
    ...Object.entries(STYLES).map(([id, label]) => ({
      label, type: 'radio', checked: settings.style === id, click: () => update({ style: id }),
    })),
    { label: tr('m_prevStyle'), accelerator: 'Ctrl+Alt+Up', click: () => cycleStyle(-1) },
    { label: tr('m_nextStyle'), accelerator: 'Ctrl+Alt+Down', click: () => cycleStyle(1) },
    ...(windowed ? [] : [{ label: tr('glow'), type: 'checkbox', checked: settings.glow, accelerator: 'Ctrl+Alt+G', click: () => update({ glow: !settings.glow }) }]),
    { label: tr('colorWords'), type: 'checkbox', checked: settings.colorWords, click: () => update({ colorWords: !settings.colorWords }) },
    { label: tr('chrome'), type: 'checkbox', checked: settings.chrome, click: () => update({ chrome: !settings.chrome }) },
    { label: tr('p_background'), submenu: backgrounds().map((id) => ({
      label: tr(`bg_${id}`), type: 'radio', checked: settings.bg === id, click: () => update({ bg: id }),
    })) },
    { label: tr('m_nextBg'), accelerator: 'Ctrl+Alt+B', click: cycleBackground },
    { label: tr('m_clockStyle'), submenu: Object.keys(CLOCKS).map((id) => ({
      label: tr(`c_${id}`), type: 'radio', checked: settings.clock === id, click: () => update({ clock: id }),
    })) },
    { type: 'separator' },
    { label: tr('m_earlier'), accelerator: 'Ctrl+Alt+Left', click: () => update({ offset: settings.offset - 0.25 }) },
    { label: tr('m_later'), accelerator: 'Ctrl+Alt+Right', click: () => update({ offset: settings.offset + 0.25 }) },
    { label: tr('m_resetTiming', { v: `${settings.offset >= 0 ? '+' : ''}${settings.offset}` }), enabled: settings.offset !== 0, click: () => update({ offset: 0 }) },
    { type: 'separator' },
    { label: tr('quit'), click: () => app.quit() },
  ]));
}

function cycleStyle(d = 1) {
  const ids = Object.keys(STYLES);
  update({ style: ids[(ids.indexOf(settings.style) + d + ids.length) % ids.length] });
}

function cycleBackground() {
  const ids = backgrounds();
  update({ bg: ids[(ids.indexOf(settings.bg) + 1) % ids.length] });
}

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required'); // audio analysis starts without a click

if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(() => {
  // shortcut: primary display only; add a window per screen.getAllDisplays() if you want lyrics on every monitor.
  const { bounds } = screen.getPrimaryDisplay();
  win = new BrowserWindow(windowed ? {
    // the Mac: an ordinary window, opaque (nothing behind it to blend), with the traffic lights over the lyrics
    width: 960, height: 600, minWidth: 480, minHeight: 320, show: false, title: 'Lyric Shower',
    titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 14 }, backgroundColor: '#0d0a14',
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  } : {
    ...bounds, transparent: true, frame: false, resizable: false, movable: false,
    skipTaskbar: true, focusable: false, hasShadow: false, show: false,
    backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  if (windowed) {
    // the close button hides the window; the menu-bar icon (or Ctrl+Option+L) brings it back
    win.on('close', (e) => { if (!quitting) { e.preventDefault(); update({ visible: false }); } });
    // full screen however it was asked for (the green button, ⌃⌘F, Fn F, Settings, the menu): Settings and the menu follow
    win.on('enter-full-screen', () => { macFull = true; if (!settings.fullscreen) update({ fullscreen: true }); });
    win.on('leave-full-screen', () => {
      macFull = false;
      if (settings.fullscreen) update({ fullscreen: false });
      else win.setAlwaysOnTop(onTop(), topLevel);
    });
  } else {
    // Clicks fall through to the desktop, except over the controls and settings dot (the page says when).
    // Electron's mouse-move forwarding is unreliable on Windows, so we read the cursor ourselves and ask the page what's under it.
    win.setIgnoreMouseEvents(true);
    let lastPointer = '';
    const pointerTimer = setInterval(() => {
      if (win.isDestroyed()) return clearInterval(pointerTimer); // quitting: the window goes first (touching it then threw an error box)
      if (settings.fullscreen || !win.isVisible()) { lastPointer = ''; return; } // back as the overlay: check again
      const p = screen.getCursorScreenPoint(), b = win.getBounds();
      const at = `${p.x - b.x},${p.y - b.y}`;
      if (at === lastPointer) return; // a still mouse needs no new hit test (each one makes the page work out its layout)
      lastPointer = at;
      send('pointer', { x: p.x - b.x, y: p.y - b.y });
    }, 50);
  }
  ipcMain.on('interactive', (_e, on) => {
    if (!settings.fullscreen && !windowed) win.setIgnoreMouseEvents(!on);
  });
  ipcMain.on('set', (_e, patch) => {
    const ok = Object.fromEntries(Object.entries(patch || {}).filter(([k, v]) => SETTABLE[k] && SETTABLE[k](v)));
    if (Object.keys(ok).length) update(ok);
  });
  ipcMain.on('studio', openStudio);
  ipcMain.on('share', openShare);
  ipcMain.on('open-settings', openSettings);
  ipcMain.on('settings-act', settingsAction);
  ipcMain.handle('settings-get', () => ({ ...view(), version: app.getVersion(), platform: process.platform, glass: glassWindows, windowed }));
  ipcMain.handle('now-playing', () => playing && { ...playing, art: playingArt });
  ipcMain.handle('artwork', (_e, meta) => artwork(meta).catch(() => null));
  ipcMain.handle('direct', (_e, req) => direct(req).catch((e) => ({ error: e.message })));
  ipcMain.handle('save-video', (_e, name, bytes) => saveVideo(name, bytes));
  ipcMain.on('reveal', () => savedVideo && shell.showItemInFolder(savedVideo));
  ipcMain.on('control', (_e, cmd) => {
    if (playerCommand(cmd)) player?.command(cmd);
  });
  applyMode();
  if (process.platform === 'darwin') app.dock?.hide(); // a menu-bar app: the tray icon is its home

  // Let the page hear what the PC is playing (Windows loopback), so effects move with the beat.
  // Only the audio is analysed, in the page, and nothing is recorded or sent anywhere.
  session.defaultSession.setDisplayMediaRequestHandler((_req, callback) => {
    desktopCapturer.getSources({ types: ['screen'] })
      .then((sources) => callback({ video: sources[0], audio: 'loopback' }))
      .catch(() => callback({}));
  });
  win.webContents.on('console-message', (e, ...legacy) => console.log('[page]', e.message ?? legacy[1]));

  win.loadFile('index.html');
  win.webContents.on('did-finish-load', () => {
    sendSettings();
    if (windowed) { if (settings.visible) reveal(); }
    else {
      if (settings.visible) win.showInactive();
      win.setBounds(screen.getPrimaryDisplay().bounds); // Windows trims a window taller than the work area when it's created; cover the whole screen
    }
    // Hearing the PC's sound (loopback) only exists on Windows; elsewhere effects follow the lyrics.
    if (process.platform === 'win32') win.webContents.executeJavaScript('window.listen && listen()', true); // true = a user gesture
  });

  tray = new Tray(trayIcon());
  tray.setToolTip('Lyric Shower');
  tray.on('click', () => update({ visible: !settings.visible }));
  buildMenu();

  globalShortcut.register('Ctrl+Alt+L', () => update({ visible: !settings.visible }));
  globalShortcut.register('Ctrl+Alt+F', () => update({ fullscreen: !settings.fullscreen }));
  globalShortcut.register('Ctrl+Alt+V', openStudio);
  globalShortcut.register('Ctrl+Alt+S', () => cycleStyle(1));
  globalShortcut.register('Ctrl+Alt+Up', () => cycleStyle(-1));
  globalShortcut.register('Ctrl+Alt+Down', () => cycleStyle(1));
  if (!windowed) globalShortcut.register('Ctrl+Alt+G', () => update({ glow: !settings.glow }));
  globalShortcut.register('Ctrl+Alt+B', cycleBackground);
  globalShortcut.register('Ctrl+Alt+Left', () => update({ offset: settings.offset - 0.25 }));
  globalShortcut.register('Ctrl+Alt+Right', () => update({ offset: settings.offset + 0.25 }));

  startHelper();
  if (settings.share) startShare(); // keeps a bookmarked link on the iPad working
});

app.on('before-quit', () => { quitting = true; player?.stop(); stopShare(); });
app.on('will-quit', () => globalShortcut.unregisterAll());
