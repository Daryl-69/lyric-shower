// The Mac test drive's guided tour: drives the installed app through every look, full screen, the backgrounds,
// clocks, languages, the Settings window and the page for other devices, taking a screenshot of each, and measures
// what each scene costs the Mac: smoothness, CPU, energy, memory, and WindowServer (which draws the whole screen).
// The app is started with --inspect=9229 (its main process) and --remote-debugging-port=9222 (its pages), and this
// script steps it over Chrome's debugging protocol, the way the local smoke tests use ipcMain.emit.
// Usage: node mac-tour.js <output folder> [baseline]   (baseline: measure once, with Lyric Shower not running)
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const out = process.argv[2];
const wait = (s) => new Promise((r) => setTimeout(r, s * 1000));
let n = 0;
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

// One scene, over 3 seconds: frames (when a page is given), and per process CPU %, energy impact and idle wake-ups
// (top's second sample, the numbers Activity Monitor shows) and memory.
const results = [];
async function measure(label, page) {
  const frames = page ? page(`(${FRAMES})(3000)`).catch(() => null) : null; // runs on the page while top samples
  await wait(0.1); // let that request go out before top holds this script up
  const procs = {};
  for (const l of execFileSync('ps', ['-Aww', '-o', 'pid=,rss=,command=']).toString().split('\n')) {
    const m = l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/);
    if (m) procs[m[1]] = { mb: +m[2] / 1024, cmd: m[3] };
  }
  const top = execFileSync('top', ['-l', '2', '-s', '3', '-stats', 'pid,cpu,idlew,power', '-n', '700']).toString();
  const zero = () => ({ cpu: 0, energy: 0, wakeups: 0, mb: 0 });
  const parts = { main: zero(), gpu: zero(), pages: zero(), other: zero(), reader: zero() }, ws = zero();
  for (const l of top.slice(top.lastIndexOf('PID')).split('\n').slice(1)) {
    const [pid, cpu, idlew, power] = l.trim().split(/\s+/), p = procs[pid];
    if (!p) continue;
    const part = /WindowServer/.test(p.cmd) ? ws : !p.cmd.includes('Lyric Shower') ? null
      : p.cmd.includes('perl') ? parts.reader : p.cmd.includes('(GPU)') ? parts.gpu : p.cmd.includes('(Renderer)') ? parts.pages
      : p.cmd.includes('Helper') ? parts.other : parts.main;
    if (!part) continue;
    part.cpu += parseFloat(cpu) || 0; part.energy += parseFloat(power) || 0; part.wakeups += parseInt(idlew, 10) || 0; part.mb += p.mb;
  }
  const sum = (k) => Object.values(parts).reduce((a, p) => a + p[k], 0);
  const row = { scene: label, frames: frames && (await frames), cpu: sum('cpu'), energy: sum('energy'), wakeups: sum('wakeups'), mb: sum('mb'), parts, windowServer: ws };
  results.push(row);
  fs.writeFileSync(path.join(out, 'performance.json'), JSON.stringify(results, null, 1));
  const f = path.join(out, 'performance.txt'), r = (v, w) => String(Math.round(v)).padStart(w);
  if (!fs.existsSync(f)) {
    fs.writeFileSync(f, [
      'What each scene costs the Mac, measured over 3 seconds (CPU: % of one core; energy: Activity Monitor\'s "Energy Impact";',
      'memory: all of Lyric Shower\'s processes; WindowServer: macOS drawing the whole screen, for every app).',
      '',
      `${'scene'.padEnd(36)}| fps  p95ms worst stutters | CPU% (main  gpu pages reader) | energy | wakeups | memory MB | WindowServer CPU%`,
    ].join('\n') + '\n');
  }
  const fr = row.frames ? `${r(row.frames.fps, 3)} ${r(row.frames.p95, 5)} ${r(row.frames.worst, 5)} ${r(row.frames.stutters, 8)}` : '   -     -     -        -';
  fs.appendFileSync(f, `${label.padEnd(36)}| ${fr} | ${r(row.cpu, 4)} (${r(parts.main.cpu, 5)}${r(parts.gpu.cpu, 5)}${r(parts.pages.cpu, 6)}${r(parts.reader.cpu, 7)}) | ${r(row.energy, 6)} | ${r(row.wakeups, 7)} | ${r(row.mb, 9)} | ${r(ws.cpu, 6)}\n`);
  console.log('measured', label);
}

async function connect(port, pick) {
  for (let i = 0; i < 60; i++) {
    try {
      const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(pick);
      if (target) {
        const ws = new WebSocket(target.webSocketDebuggerUrl);
        await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = fail; });
        let id = 0;
        const pending = new Map();
        ws.onmessage = (m) => { const d = JSON.parse(m.data); pending.get(d.id)?.(d); pending.delete(d.id); };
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

(async () => {
  if (process.argv[3] === 'baseline') { await measure('baseline: song playing, no Lyric Shower'); process.exit(0); }

  const main = await connect(9229, () => true);
  const E = "process.mainModule.require('electron')";
  const set = (patch) => main(`${E}.ipcMain.emit('set', {}, ${JSON.stringify(patch)}); 0`);
  const page = await connect(9222, (t) => t.type === 'page' && t.url.endsWith('index.html'));
  const say = (text, s = 2.5) => page(`toast(${JSON.stringify(text)}, ${s * 1000}); 0`).catch(() => {});
  await page("window.__long = []; new PerformanceObserver((l) => window.__long.push(...l.getEntries().map((e) => e.duration))).observe({ type: 'longtask' }); 0");
  fs.writeFileSync(path.join(out, 'gpu.txt'), JSON.stringify(await main(`${E}.app.getGPUFeatureStatus()`), null, 1));
  const LOOKS = ['aura', 'lens', 'kinetic', 'constellation', 'messages', 'karaoke', 'captions', 'typewriter', 'pop', 'cover'];

  await wait(4);
  shot('overlay-aura'); await measure('playing, overlay: aura', page);

  // Which process is which, with their full command lines (once, while playing)
  fs.writeFileSync(path.join(out, 'processes.txt'), execFileSync('ps', ['-Aww', '-o', 'pid,%cpu,rss,command']).toString()
    .split('\n').filter((l, i) => i === 0 || /Lyric Shower|WindowServer/.test(l)).map((l) => l.slice(0, 260)).join('\n'));

  // Every look, as the overlay over the desktop
  for (const style of LOOKS.slice(1)) { await set({ style }); await wait(6); shot(`overlay-${style}`); await measure(`playing, overlay: ${style}`, page); }

  // What each layer costs: the same scene again with one layer taken away (or held still) at a time
  const GLOW = ['no edge glow', '.glow-layer { display: none !important }'];
  const STILL = ['background held still', '.stage *, .glow-layer * { animation-play-state: paused !important }'];
  const LAYERS = {
    aura: [['as is', ''], GLOW, ['edge glow not spinning', '.edge { animation-play-state: paused !important }'],
      ['no colour blobs', '.blob { display: none !important }'], ['colour blobs not blurred', '.blob { filter: none !important }'],
      ['no blurred cover behind', '.aura-bg img { display: none !important }'], STILL,
      ['lyrics only', '.aura-bg, .backdrop, .glow-layer, .player { display: none !important }']],
    karaoke: [['as is', ''], GLOW, ['no smoke', '.smoke { display: none !important }'], ['smoke not blurred', '.smoke { filter: none !important }'],
      ['cover not drifting', '.backdrop img { animation-play-state: paused !important }'], STILL,
      ['lyrics only', '.aura-bg, .backdrop, .glow-layer, .clock, .controls { display: none !important }']],
  };
  for (const [look, layers] of Object.entries(LAYERS)) {
    await set({ style: look }); await wait(4);
    for (const [label, css] of layers) {
      await page(`(() => { let s = document.getElementById('exp'); if (!s) { s = document.createElement('style'); s.id = 'exp'; document.head.append(s); } s.textContent = ${JSON.stringify(css)}; return 0; })()`);
      await wait(2); await measure(`${look}: ${label}`, page);
    }
    await page("document.getElementById('exp')?.remove(); 0");
  }

  // Backgrounds
  await set({ style: 'aura', bg: 'black' }); await say('Background: black'); await wait(5); shot('background-black'); await measure('playing, background black', page);
  await set({ bg: 'clear' }); await say('Background: see-through'); await wait(5); shot('background-see-through'); await measure('playing, background see-through', page);
  await set({ bg: 'art' }); await wait(2);

  // Full screen, every look
  await set({ fullscreen: true }); await say('Full screen'); await wait(4);
  for (const style of LOOKS) { await set({ style }); await wait(5); shot(`fullscreen-${style}`); await measure(`playing, full screen: ${style}`, page); }

  // Clocks and their colours (full screen, Lens: Aura has no clock)
  await set({ style: 'lens' });
  for (const clock of ['bold', 'thin', 'serif', 'stacked', 'outline', 'neon', 'glass', 'liquid', 'flip', 'dots', 'analog', 'blood']) {
    await set({ clock }); await say(`Clock: ${clock}`, 2); await wait(2); shot(`clock-${clock}`); await measure(`playing, clock: ${clock}`, page);
  }
  await set({ clock: 'bold' });
  for (const clockColor of ['gradient', 'rainbow', 'mint', 'auto']) { await set({ clockColor }); await say(`Clock colour: ${clockColor}`, 2); await wait(3); shot(`clock-colour-${clockColor}`); }

  await set({ style: 'aura', fullscreen: false }); await wait(3);

  // The Settings window, page by page
  await main(`${E}.ipcMain.emit('open-settings', {}); 0`);
  const settings = await connect(9222, (t) => t.type === 'page' && t.url.includes('settings.html'));
  await wait(3);
  for (const id of ['lyrics', 'background', 'clock', 'window', 'language', 'sharing', 'about']) {
    await settings(`document.querySelector('.page-tab[data-page="${id}"]').click(); 0`); await wait(3); shot(`settings-${id}`);
  }
  await measure('playing, Settings window open', page);
  await settings(`document.querySelector('.page-tab[data-page="lyrics"]').click(); 0`); await wait(1);
  await settings(`document.querySelector('.tile[data-val="karaoke"]').click(); 0`); await wait(3); shot('settings-pick-karaoke');
  // Languages: the menus, buttons and Settings change (lyrics stay in the language they're sung in)
  for (const lang of ['es', 'ptBR', 'hi', 'bn']) { await set({ lang }); await wait(4); shot(`language-${lang}`); }
  await set({ lang: 'auto' }); await wait(2);
  await settings('window.close(); 0').catch(() => {});
  await wait(2);

  // Show on another device: the QR code, then the page a phone or another computer opens
  await main(`${E}.ipcMain.emit('share'); 0`); await wait(4); shot('share-qr');
  const link = await main(`new URL(${E}.BrowserWindow.getAllWindows().map((w) => w.webContents.getURL()).find((u) => u.includes('share.html'))).searchParams.get('url')`);
  spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--user-data-dir=/tmp/chrome', link], { detached: true, stdio: 'ignore' }).unref();
  await wait(10); shot('other-device-page'); await measure('playing, shown on another device', page);

  // When nothing on screen moves with a song: paused, hidden, and nothing playing at all (no frame counting here:
  // counting frames would itself make the page draw)
  await set({ style: 'aura' }); await wait(2);
  await main(`${E}.ipcMain.emit('control', {}, 'toggle'); 0`); await wait(5); shot('paused'); await measure('paused (play/pause button)');
  await set({ visible: false }); await wait(4); await measure('paused, lyrics hidden');
  await set({ visible: true }); await main(`${E}.ipcMain.emit('control', {}, 'toggle'); 0`); await wait(5); shot('playing-again'); await measure('playing again', page);
  try { execFileSync('pkill', ['-x', 'Google Chrome']); } catch {}
  await wait(8); shot('nothing-playing'); await measure('nothing playing');
  await wait(20); await measure('nothing playing, 30 s later');
  console.log('tour done');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
