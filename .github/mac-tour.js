// The Mac test drive: drives the installed app over Chrome's debugging protocol (it is started with --inspect=9229
// for its main process and --remote-debugging-port=9222 for its pages, the way the local smoke tests use
// ipcMain.emit), takes screenshots, and measures what each scene costs the Mac.
//
// Usage: node mac-tour.js <output folder> <stage>
//   baseline  the Mac with the song playing and Lyric Shower not running, to compare against
//   measure   every look, full screen, clocks, backgrounds, paused and hidden: smoothness, CPU, energy, memory
//             (run with no screen recording, which would take CPU from what's being measured)
//   soak      10 minutes playing one look, sampling memory every 30 s: does it keep climbing?
//   tour      the guided tour to watch (recorded): every look, full screen, clocks, Settings, languages, sharing
//   finish    nothing playing at all (closes Chrome), measured
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const [out, stage] = process.argv.slice(2);
const wait = (s) => new Promise((r) => setTimeout(r, s * 1000));
let n = { tour: 0, measure: 60, finish: 90 }[stage] || 0; // screenshot numbers: the tour first, then the rest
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
    // Variants of a scene, as a stylesheet the page adopts (its security policy blocks <style> tags, not these)
    const variant = (css) => page(`(() => { const s = new CSSStyleSheet(); s.replaceSync(${JSON.stringify(css)}); document.adoptedStyleSheets = [s]; return 0; })()`);

    await set({ style: 'aura', fullscreen: false }); await wait(3);
    for (const style of LOOKS) { await set({ style }); await wait(2); await at(`playing, overlay: ${style}`, page); }
    // What each layer costs: the same scene with one layer taken away, held still, or drawn the old way
    const GLOW = ['no edge glow', '.glow-layer { display: none !important }'];
    const STILL = ['background held still', '.stage *, .glow-layer * { animation-play-state: paused !important }'];
    const LAYERS = {
      aura: [['as is', ''],
        ['old way: colour blobs blurred live', '.blob { width: 75vmax !important; background: var(--c) !important; filter: blur(90px) !important } .b1 { left: -24vmax !important; top: -30vmax !important } .b2 { right: -28vmax !important; bottom: -34vmax !important }'],
        GLOW, ['no colour blobs', '.blob { display: none !important }'], ['no blurred cover behind', '.aura-bg img { display: none !important }'],
        STILL, ['lyrics only', '.aura-bg, .backdrop, .glow-layer, .player { display: none !important }'], ['as is, again', '']],
      karaoke: [['as is', ''], ['old way: smoke blurred live', '.smoke { filter: blur(70px) !important }'], GLOW,
        ['cover not drifting', '.backdrop img { animation-play-state: paused !important }'], STILL,
        ['lyrics only', '.aura-bg, .backdrop, .glow-layer, .clock, .controls { display: none !important }'], ['as is, again', '']],
    };
    for (const [look, layers] of Object.entries(LAYERS)) {
      await set({ style: look }); await wait(3);
      for (const [label, css] of layers) { await variant(css); await at(`${look}: ${label}`, page); }
      await variant('');
    }
    await set({ style: 'aura', bg: 'black' }); await wait(2); await at('playing, background black', page);
    await set({ bg: 'clear' }); await wait(2); await at('playing, background see-through', page);
    await set({ bg: 'art', fullscreen: true }); await wait(3);
    for (const style of LOOKS) { await set({ style }); await wait(2); await at(`playing, full screen: ${style}`, page); }
    await set({ style: 'lens' });
    for (const clock of CLOCKS) { await set({ clock }); await wait(1); await at(`playing, full screen clock: ${clock}`, page); }
    await set({ clock: 'bold', style: 'aura', fullscreen: false }); await wait(3);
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
    // 10 minutes in the everyday setting (Aura over the desktop, playing): memory and CPU every 30 s, and the
    // lyrics page's own JavaScript memory and element count, to tell a leak from caches settling
    await set({ style: 'aura', fullscreen: false, visible: true }); await wait(3);
    const f = path.join(out, 'soak.txt');
    fs.writeFileSync(f, '10 minutes playing, Aura over the desktop. Memory as Activity Monitor shows it.\n\n'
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
    await set({ style: 'aura', fullscreen: false, bg: 'art', visible: true }); await wait(4);
    shot('overlay-aura');
    for (const style of LOOKS.slice(1)) { await set({ style }); await wait(6); shot(`overlay-${style}`); }
    await set({ style: 'aura', bg: 'black' }); await say('Background: black'); await wait(5); shot('background-black');
    await set({ bg: 'clear' }); await say('Background: see-through'); await wait(5); shot('background-see-through');
    await set({ bg: 'art' }); await wait(2);
    await set({ fullscreen: true }); await say('Full screen'); await wait(4);
    for (const style of LOOKS) { await set({ style }); await wait(5); shot(`fullscreen-${style}`); }
    await set({ style: 'lens' }); // Aura has no clock
    for (const clock of CLOCKS) { await set({ clock }); await say(`Clock: ${clock}`, 2); await wait(3); shot(`clock-${clock}`); }
    await set({ clock: 'bold' });
    for (const clockColor of ['gradient', 'rainbow', 'mint', 'auto']) { await set({ clockColor }); await say(`Clock colour: ${clockColor}`, 2); await wait(3); shot(`clock-colour-${clockColor}`); }
    await set({ style: 'aura', fullscreen: false }); await wait(3);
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
    const link = await main(`new URL(${E}.BrowserWindow.getAllWindows().map((w) => w.webContents.getURL()).find((u) => u.includes('share.html'))).searchParams.get('url')`);
    spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--user-data-dir=/tmp/chrome', link], { detached: true, stdio: 'ignore' }).unref();
    await wait(10); shot('other-device-page');
  }

  if (stage === 'finish') {
    try { execFileSync('pkill', ['-x', 'Google Chrome']); } catch {}
    await wait(8); shot('nothing-playing'); await measure('nothing playing');
    await wait(20); await measure('nothing playing, 30 s later');
  }
  console.log(stage, 'done');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
