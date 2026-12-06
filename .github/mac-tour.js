// The Mac test drive: drives the installed app over Chrome's debugging protocol (it is started with --inspect=9229
// for its main process and --remote-debugging-port=9222 for its pages, the way the local smoke tests use
// ipcMain.emit), takes screenshots, and measures what each scene costs the Mac.
//
// Usage: node mac-tour.js <output folder> <stage>
//   baseline  the Mac with the song playing and Lyric Shower not running, to compare against
//   measure   that the Mac's lyrics window behaves like one, then every look in it, clocks, backgrounds, paused and
//             hidden: smoothness, CPU, energy, memory
//             (run with no screen recording, which would take CPU from what's being measured)
//   soak      10 minutes playing one look, sampling memory every 30 s: does it keep climbing?
//   tour      the guided tour to watch (recorded): every look, clocks, Settings, full screen, languages, sharing
//   finish    nothing playing at all (closes Chrome), measured
//   fullscreen  the Mac's own full screen, however it's asked for, and leaving it: fullscreen-checks.json
//   share     a second Chrome, standing in for a phone, opens the sharing link: is it in time with the app? share-sync.txt
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const [out, stage] = process.argv.slice(2);
const wait = (s) => new Promise((r) => setTimeout(r, s * 1000));
let n = { tour: 0, measure: 60, fullscreen: 70, share: 80, finish: 90 }[stage] || 0; // screenshot numbers: the tour first, then the rest
const shot = (name) => { execFileSync('screencapture', ['-x', path.join(out, `${String(++n).padStart(2, '0')}-${name}.png`)]); console.log('shot', n, name); };

// Frames the lyrics page draws over `ms`, the gaps between them, and long tasks (main-thread work over 50 ms).
const FRAMES = `(ms) => new Promise((done) => {
  const gaps = [], longBefore = (window.__long || []).length;
  let last = performance.now();
  const end = last + ms;
  requestAnimationFrame(function step(now) {
    gaps.push(now - last); last = now;
    if (now < end) return requestAnimationFrame(step);
    gaps.sort((a, b) => a - b);
    done({ fps: Math.round(gaps.length * 1000 / ms), p95: Math.round(gaps[Math.floor(gaps.length * 0.95)]),
      worst: Math.round(gaps[gaps.length - 1]), stutters: gaps.filter((g) => g > 50).length,
      longTasks: (window.__long || []).length - longBefore });
  });
})`;

// top's MEM column (the "Memory" Activity Monitor shows): 123M, 4096K, 1.2G, maybe with a + or - after it.
const megabytes = (s = '') => { const m = s.match(/([\d.]+)([BKMG])/); return m ? +m[1] * { B: 1 / 1048576, K: 1 / 1024, M: 1, G: 1024 }[m[2]] : 0; };

// CPU %, energy impact and memory over 3 seconds (top's second sample), for each of Lyric Shower's processes by
// their role, and for WindowServer, which draws every window on the screen.
function sample() {
  const procs = {};
  for (const l of execFileSync('ps', ['-Aww', '-o', 'pid=,command=']).toString().split('\n')) {
    const m = l.trim().match(/^(\d+)\s+(.*)$/);
    if (m) procs[m[1]] = m[2];
  }
  const top = execFileSync('top', ['-l', '2', '-s', '3', '-stats', 'pid,cpu,power,mem', '-n', '800']).toString();
  const zero = () => ({ cpu: 0, energy: 0, mb: 0 });
  const parts = { main: zero(), gpu: zero(), pages: zero(), other: zero(), reader: zero() }, ws = zero();
  for (const l of top.slice(top.lastIndexOf('PID')).split('\n').slice(1)) {
    const [pid, cpu, power, mem] = l.trim().split(/\s+/), cmd = procs[pid];
    if (!cmd) continue;
    const part = /WindowServer/.test(cmd) ? ws : !cmd.includes('Lyric Shower') ? null
      : cmd.includes('perl') ? parts.reader : cmd.includes('--type=gpu-process') ? parts.gpu
      : cmd.includes('--type=renderer') ? parts.pages : cmd.includes('--type=') ? parts.other : parts.main;
    if (!part) continue;
    part.cpu += parseFloat(cpu) || 0; part.energy += parseFloat(power) || 0; part.mb += megabytes(mem);
  }
  const sum = (k) => Object.values(parts).reduce((a, p) => a + p[k], 0);
  return { cpu: sum('cpu'), energy: sum('energy'), mb: sum('mb'), parts, windowServer: ws };
}

// One scene: the page's frames (when a page is given) while top samples.
const results = [];
async function measure(label, page) {
  const frames = page ? page(`(${FRAMES})(3000)`).catch(() => null) : null;
  await wait(0.1); // let that request go out before top holds this script up
  const s = sample();
  const row = { scene: label, frames: frames && (await frames), ...s };
  results.push(row);
  const json = path.join(out, 'performance.json');
  let all = [];
  try { all = JSON.parse(fs.readFileSync(json, 'utf8')); } catch {}
  fs.writeFileSync(json, JSON.stringify([...all, row], null, 1));
  const f = path.join(out, 'performance.txt'), r = (v, w) => String(Math.round(v)).padStart(w);
  if (!fs.existsSync(f)) {
    fs.writeFileSync(f, [
      'What each scene costs the Mac, measured over 3 seconds with no screen recording running.',
      'fps: frames the lyrics drew per second (60 is smooth); p95/worst: the slowest gaps between frames, in ms;',
      'stutters: gaps over 50 ms. CPU: % of one core (main = the app, gpu = its drawing process, pages = the lyrics',
      'page); energy: Activity Monitor\'s "Energy Impact"; memory: Activity Monitor\'s "Memory", all of the app\'s processes;',
      'WindowServer: macOS drawing the whole screen, for every app.',
      '',
      `${'scene'.padEnd(36)}| fps  p95 worst stutters | CPU% (main  gpu pages reader) | energy | memory MB | WindowServer CPU%`,
    ].join('\n') + '\n');
  }
  const fr = row.frames ? `${r(row.frames.fps, 3)} ${r(row.frames.p95, 4)} ${r(row.frames.worst, 5)} ${r(row.frames.stutters, 8)}` : '  -    -     -        -';
  const p = s.parts;
  fs.appendFileSync(f, `${label.padEnd(36)}| ${fr} | ${r(s.cpu, 4)} (${r(p.main.cpu, 5)}${r(p.gpu.cpu, 5)}${r(p.pages.cpu, 6)}${r(p.reader.cpu, 7)}) | ${r(s.energy, 6)} | ${r(s.mb, 9)} | ${r(s.windowServer.cpu, 6)}\n`);
  console.log('measured', label);
}

async function connect(port, pick, onEvent) {
  for (let i = 0; i < 60; i++) {
    try {
      const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(pick);
      if (target) {
        const ws = new WebSocket(target.webSocketDebuggerUrl);
        await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = fail; });
        let id = 0;
        const pending = new Map();
        ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.method) onEvent?.(d); pending.get(d.id)?.(d); pending.delete(d.id); };
        if (onEvent) ws.send(JSON.stringify({ id: ++id, method: 'Runtime.enable' })); // the page's console and errors, from the start
        return async (expression) => {
          const d = await new Promise((ok) => { pending.set(++id, ok); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })); });
          if (d.result?.exceptionDetails) throw new Error(`${expression.slice(0, 80)}: ${d.result.exceptionDetails.exception?.description}`);
          return d.result?.result?.value;
        };
      }
    } catch {}
    await wait(1);
  }
  throw new Error(`nothing to drive on port ${port}`);
}

// The sharing window's link, once that window has loaded (up to 20 s); every window's address if it never does.
async function shareLink(main, E) {
  const urls = `${E}.BrowserWindow.getAllWindows().map((w) => w.webContents.getURL())`;
  for (let i = 0; i < 20; i++) {
    const u = (await main(urls)).find((x) => x.includes('share.html'));
    if (u) return new URL(u).searchParams.get('url');
    await wait(1);
  }
  throw new Error(`no sharing window; windows: ${(await main(urls)).map((x) => x.slice(0, 80)).join(', ')}`);
}

const LOOKS = ['aura', 'lens', 'kinetic', 'constellation', 'messages', 'karaoke', 'captions', 'typewriter', 'pop', 'cover'];
const CLOCKS = ['bold', 'thin', 'serif', 'stacked', 'outline', 'neon', 'glass', 'liquid', 'flip', 'dots', 'analog', 'blood'];

(async () => {
  if (stage === 'baseline') { await measure('baseline: song playing, no Lyric Shower'); process.exit(0); }

  const main = await connect(9229, () => true);
  const E = "process.mainModule.require('electron')";
  const set = (patch) => main(`${E}.ipcMain.emit('set', {}, ${JSON.stringify(patch)}); 0`);
  const page = await connect(9222, (t) => t.type === 'page' && t.url.endsWith('index.html'));
  const say = (text, s = 2.5) => page(`toast(${JSON.stringify(text)}, ${s * 1000}); 0`).catch(() => {});

  if (stage === 'measure') {
    await page("window.__long = []; new PerformanceObserver((l) => window.__long.push(...l.getEntries().map((e) => e.duration))).observe({ type: 'longtask' }); 0");
    fs.writeFileSync(path.join(out, 'gpu.txt'), JSON.stringify(await main(`${E}.app.getGPUFeatureStatus()`), null, 1));
    fs.writeFileSync(path.join(out, 'processes.txt'), execFileSync('ps', ['-Aww', '-o', 'pid,%cpu,rss,command']).toString()
      .split('\n').filter((l, i) => i === 0 || /Lyric Shower|WindowServer/.test(l)).map((l) => l.slice(0, 220)).join('\n'));
    // Every scene is measured at the same moment of the song (the chorus at 0:57, busy with words), so a quiet
    // stretch of the song can't make one scene look cheaper than another: the song is moved there through the
    // Mac's Now Playing, the way Control Center's scrubber does it.
    const R = '/Applications/Lyric Shower.app/Contents/Resources/mediaremote';
    const at = async (label, pg) => {
      try { execFileSync('/usr/bin/perl', [`${R}/mediaremote-adapter.pl`, `${R}/MediaRemoteAdapter.framework`, 'seek', '57000000'], { timeout: 5000 }); } catch {}
      await wait(3.5); await measure(label, pg);
    };
    // The Mac's lyrics window: what it is, and that it behaves like one
    const W = `${E}.BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('index.html'))`;
    const windowState = async () => ({
      ...(await main(`(() => { const w = ${W}; return { bounds: w.getBounds(), visible: w.isVisible(), destroyed: w.isDestroyed(), onTop: w.isAlwaysOnTop(), fullScreen: w.isFullScreen() }; })()`)),
      page: await page("({ windowed: document.body.classList.contains('windowed'), glow: document.body.classList.contains('glow'), glowLayer: getComputedStyle(document.querySelector('.glow-layer')).display, blobMoving: getComputedStyle(document.querySelector('.blob')).animationName })"),
    });
    const checks = { atStart: await windowState() };
    await set({ fullscreen: true }); await wait(4); checks.afterAskingForFullScreen = await windowState();
    await set({ fullscreen: false }); await wait(4); checks.afterLeavingFullScreen = await windowState();
    await main(`${W}.close(); 0`); await wait(2); checks.afterCloseButton = await windowState(); // hides it, the app keeps running
    await set({ visible: true }); await wait(2); checks.afterShowingAgain = await windowState();
    fs.writeFileSync(path.join(out, 'window-checks.json'), JSON.stringify(checks, null, 1));
    shot('measure-window');

    await set({ style: 'aura' }); await wait(3);
    for (const style of LOOKS) { await set({ style }); await wait(2); await at(`playing, window: ${style}`, page); }
    // the Mac's own full screen: the whole display to draw
    await set({ style: 'aura', fullscreen: true }); await wait(4); await at('playing, full screen: aura', page);
    await set({ style: 'lens' }); await wait(2); await at('playing, full screen: lens', page);
    await set({ style: 'aura', fullscreen: false }); await wait(4);
    await set({ style: 'aura', bg: 'black' }); await wait(2); await at('playing, window: background black', page);
    await set({ bg: 'art', style: 'lens' }); // Aura has no clock
    for (const clock of CLOCKS) { await set({ clock }); await wait(1); await at(`playing, window clock: ${clock}`, page); }
    await set({ clock: 'bold', style: 'aura' }); await wait(3);
    await main(`${E}.ipcMain.emit('open-settings', {}); 0`); await wait(4); shot('measure-settings-open');
    await at('playing, Settings window open', page);
    const settings = await connect(9222, (t) => t.type === 'page' && t.url.includes('settings.html'));
    await settings('window.close(); 0').catch(() => {}); await wait(3);
    // when nothing on screen moves with a song (no frame counting here: counting frames would make the page draw)
    // the play/pause button, as the app's controls press it: did the song really stop (and start again)?
    const isPaused = () => page("document.body.classList.contains('paused')");
    await main(`${E}.ipcMain.emit('control', {}, 'toggle'); 0`); await wait(5); shot('measure-paused');
    await measure((await isPaused()) ? 'paused (play/pause button)' : 'NOT PAUSED: play/pause did nothing');
    await set({ visible: false }); await wait(4); await measure('paused, lyrics hidden');
    await set({ visible: true }); await main(`${E}.ipcMain.emit('control', {}, 'toggle'); 0`); await wait(5);
    await measure((await isPaused()) ? 'NOT PLAYING AGAIN: play/pause did nothing' : 'playing again', page);
  }

  if (stage === 'soak') {
    // 10 minutes in the everyday setting (Aura in its window, playing): memory and CPU every 30 s, and the lyrics
    // page's own JavaScript memory and element count, to tell a leak from caches settling. The steady CPU here is
    // what decides whether a fanless MacBook warms up.
    await set({ style: 'aura', visible: true }); await wait(3);
    const f = path.join(out, 'soak.txt');
    fs.writeFileSync(f, '10 minutes playing, Aura in its window. Memory as Activity Monitor shows it.\n\n'
      + ' time | memory MB (main  gpu pages) | page JS MB  elements | CPU%\n');
    const t0 = Date.now();
    for (let i = 0; i <= 20; i++) {
      const s = sample();
      const pg = await page('({ js: performance.memory.usedJSHeapSize / 1048576, nodes: document.getElementsByTagName("*").length })');
      const r = (v, w) => String(Math.round(v)).padStart(w);
      fs.appendFileSync(f, `${r((Date.now() - t0) / 1000, 4)}s | ${r(s.mb, 9)} (${r(s.parts.main.mb, 5)}${r(s.parts.gpu.mb, 5)}${r(s.parts.pages.mb, 6)}) | ${r(pg.js, 10)} ${r(pg.nodes, 9)} | ${r(s.cpu, 4)}\n`);
      console.log('soak', i);
      if (i < 20) await wait(27);
    }
  }

  if (stage === 'tour') {
    await set({ style: 'aura', bg: 'art', visible: true }); await wait(4);
    shot('window-aura');
    for (const style of LOOKS.slice(1)) { await set({ style }); await wait(6); shot(`window-${style}`); }
    await set({ style: 'aura', bg: 'black' }); await say('Background: black'); await wait(5); shot('background-black');
    await set({ bg: 'art' }); await wait(2);
    await set({ style: 'lens' }); // Aura has no clock
    for (const clock of CLOCKS) { await set({ clock }); await say(`Clock: ${clock}`, 2); await wait(3); shot(`clock-${clock}`); }
    await set({ clock: 'bold' });
    for (const clockColor of ['gradient', 'rainbow', 'mint', 'auto']) { await set({ clockColor }); await say(`Clock colour: ${clockColor}`, 2); await wait(3); shot(`clock-colour-${clockColor}`); }
    // the Mac's own full screen (what the green button does), then back to the window
    await set({ style: 'aura', fullscreen: true }); await wait(4); await say('Full screen, in a space of its own'); await wait(3); shot('fullscreen-aura');
    await set({ style: 'karaoke' }); await wait(5); shot('fullscreen-karaoke');
    await set({ style: 'aura', fullscreen: false }); await wait(4); shot('back-in-the-window');
    await main(`${E}.ipcMain.emit('open-settings', {}); 0`);
    const settings = await connect(9222, (t) => t.type === 'page' && t.url.includes('settings.html'));
    await wait(3);
    for (const id of ['lyrics', 'background', 'clock', 'window', 'language', 'sharing', 'about']) {
      await settings(`document.querySelector('.page-tab[data-page="${id}"]').click(); 0`); await wait(3); shot(`settings-${id}`);
    }
    await settings(`document.querySelector('.page-tab[data-page="lyrics"]').click(); 0`); await wait(1);
    await settings(`document.querySelector('.tile[data-val="karaoke"]').click(); 0`); await wait(3); shot('settings-pick-karaoke');
    for (const lang of ['es', 'ptBR', 'hi', 'bn']) { await set({ lang }); await wait(4); shot(`language-${lang}`); }
    await set({ lang: 'auto', style: 'aura' }); await wait(2);
    await settings('window.close(); 0').catch(() => {});
    await wait(2);
    await main(`${E}.ipcMain.emit('share'); 0`); await wait(4); shot('share-qr');
    const link = await shareLink(main, E);
    // a phone-sized Chrome of its own, beside the app's window
    spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--user-data-dir=/tmp/phone-tour', '--no-first-run', '--no-default-browser-check',
      '--window-size=420,700', '--window-position=600,40', link], { detached: true, stdio: 'ignore' }).unref();
    await wait(15); shot('other-device-page');
    try { execFileSync('pkill', ['-f', 'user-data-dir=/tmp/phone-tour']); } catch {}
  }

  if (stage === 'fullscreen') {
    const W = `${E}.BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('index.html'))`;
    const state = async () => ({
      ...(await main(`(() => { const w = ${W}, d = ${E}.screen.getDisplayMatching(w.getBounds()); return { bounds: w.getBounds(), content: w.getContentBounds(), display: d.bounds, visible: w.isVisible(), fullScreen: w.isFullScreen(), onTop: w.isAlwaysOnTop() }; })()`)),
      page: await page(`({ fullscreen: document.body.classList.contains('fullscreen'), windowed: document.body.classList.contains('windowed'),
        dragStrip: getComputedStyle(document.querySelector('.drag')).display, pointer: getComputedStyle(document.body).cursor,
        fullScreenButton: getComputedStyle(document.querySelector('.controls [data-toggle="fullscreen"]')).display })`),
    });
    const checks = { atStart: await state() };
    await set({ fullscreen: true }); await wait(4); checks.fromSettings = await state(); shot('fullscreen-on');
    // Settings and the sharing window open over the full-screen lyrics, not on the desktop out of sight
    await main(`${E}.ipcMain.emit('open-settings', {}); 0`); await wait(5); shot('fullscreen-settings-open');
    const settings = await connect(9222, (t) => t.type === 'page' && t.url.includes('settings.html'));
    await wait(2); checks.settingsHasFullScreen = await settings(`!!document.querySelector('.switch[data-key="fullscreen"]')`);
    await settings(`document.querySelector('.tile[data-val="karaoke"]').click(); 0`); await wait(4); shot('fullscreen-settings-after-picking-a-look'); // Settings stays in front
    await set({ style: 'aura' });
    await settings('window.close(); 0').catch(() => {}); await wait(3);
    await main(`${E}.ipcMain.emit('share'); 0`); await wait(5); shot('fullscreen-share-open');
    await main(`${E}.BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('share.html'))?.close(); 0`); await wait(2);
    checks.stillFullScreen = await state();
    await set({ fullscreen: false }); await wait(4); checks.leftFromSettings = await state(); shot('fullscreen-off');
    // what the green button does
    await main(`${W}.setFullScreen(true); 0`); await wait(4); checks.greenButtonIn = await state();
    await main(`${W}.setFullScreen(false); 0`); await wait(4); checks.greenButtonOut = await state();
    // hidden while full screen (the menu-bar icon, ⌃⌥L): back on the desktop, no empty black space left
    await set({ fullscreen: true }); await wait(4);
    await set({ visible: false }); await wait(5); checks.hiddenFromFullScreen = await state(); shot('fullscreen-then-hidden');
    await set({ visible: true }); await wait(3); checks.shownAgain = await state();
    // floating, then full screen: nothing floats in full screen, and it floats again after
    await set({ float: true }); await wait(1); checks.floating = await state();
    await set({ fullscreen: true }); await wait(4); checks.floatingThenFullScreen = await state();
    await set({ fullscreen: false }); await wait(4); checks.floatingAfter = await state();
    await set({ float: false });
    // Esc in the lyrics leaves full screen
    await set({ fullscreen: true }); await wait(4);
    await page("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); 0"); await wait(4); checks.afterEsc = await state();
    fs.writeFileSync(path.join(out, 'fullscreen-checks.json'), JSON.stringify(checks, null, 1));
  }

  if (stage === 'share') {
    await main(`${E}.ipcMain.emit('share'); 0`); await wait(3);
    const link = await shareLink(main, E);
    const lines = [`link: ${link}`];
    // the stream another device gets, straight from the app, for 4 s (covers cut short)
    const raw = path.join(out, 'share-events-raw.txt');
    try { execFileSync('curl', ['-sN', '--max-time', '4', '-o', raw, link.replace('/?k=', '/events?k=')]); } catch {} // curl stops at the time limit
    const events = fs.existsSync(raw) ? fs.readFileSync(raw, 'utf8').split('\n').filter((l) => l.startsWith('data:')) : [];
    fs.writeFileSync(path.join(out, 'share-events.txt'), events.map((l) => l.slice(0, 300)).join('\n') + '\n');
    try { fs.unlinkSync(raw); } catch {}
    lines.push(`messages in 4 s: ${events.length}`);
    // the phone: a second Chrome of its own, opening the link
    const log = [];
    spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--user-data-dir=/tmp/phone', '--no-first-run', '--no-default-browser-check',
      '--remote-debugging-port=9333', '--window-size=420,700', '--window-position=600,40', link], { detached: true, stdio: 'ignore' }).unref();
    const phone = await connect(9333, (t) => t.type === 'page' && t.url.includes(':7171/'), (d) => {
      if (d.method === 'Runtime.consoleAPICalled') log.push(`console.${d.params.type}: ${d.params.args.map((a) => a.value ?? a.description).join(' ')}`.slice(0, 500));
      if (d.method === 'Runtime.exceptionThrown') log.push(`error: ${d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text}`.slice(0, 500));
    });
    const STATE = `({ pos: +position().toFixed(2), dur: clock.duration, playing: clock.playing, title: el.title.textContent, lyrics: track ? track.status + ' ' + track.lines.length : null,
      shows: el.cur.textContent + ' / ' + el.dur.textContent, toast: el.toast.classList.contains('show') ? el.toast.textContent : '' })`;
    for (let i = 1; i <= 12; i++) {
      await wait(2);
      const [a, p] = await Promise.all([page(STATE), phone(STATE).catch((e) => ({ error: e.message.slice(0, 200) }))]);
      lines.push(`${String(i * 2).padStart(3)} s  app   ${JSON.stringify(a)}`, `       phone ${JSON.stringify(p)}${p.pos != null ? `  apart: ${(p.pos - a.pos).toFixed(2)} s` : ''}`);
    }
    shot('share-phone');
    // the same cover on both, the computer's lyric timing followed, and how smoothly each draws
    const coverOf = "(cover.shown || 'none').slice(0, 300)";
    const [appCover, phoneCover] = await Promise.all([page(coverOf), phone(coverOf)]);
    lines.push('', `same cover on the phone as in the app: ${appCover === phoneCover ? 'yes' : `NO (app ${appCover.slice(0, 40)}, phone ${phoneCover.slice(0, 40)})`}`);
    await set({ offset: 1.25 }); await wait(2);
    lines.push(`timing set to +1.25 s on the computer, the phone follows by: ${await phone('hostOffset')} s`);
    await set({ offset: 0 }); await wait(1);
    // one at a time, so they don't share the Mac's graphics while measured
    lines.push(`drawing, app:   ${JSON.stringify(await page(`(${FRAMES})(3000)`))}`);
    lines.push(`drawing, phone (edge glow off, its default): ${JSON.stringify(await phone(`(${FRAMES})(3000)`))}`);
    await phone("change({ glow: true }); 0"); await wait(2);
    lines.push(`drawing, phone (edge glow on): ${JSON.stringify(await phone(`(${FRAMES})(3000)`))}`);
    lines.push('', "the phone page's console:", ...(log.length ? log : ['(nothing)']));
    lines.push('', `proxy settings: ${execFileSync('scutil', ['--proxy']).toString().replace(/\s+/g, ' ')}`);
    fs.writeFileSync(path.join(out, 'share-sync.txt'), lines.join('\n') + '\n');
    try { execFileSync('pkill', ['-f', 'user-data-dir=/tmp/phone']); } catch {}
  }

  if (stage === 'finish') {
    try { execFileSync('pkill', ['-x', 'Google Chrome']); } catch {}
    await wait(8); shot('nothing-playing'); await measure('nothing playing');
    await wait(20); await measure('nothing playing, 30 s later');
  }
  console.log(stage, 'done');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
