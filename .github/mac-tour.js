// The Mac test drive's guided tour: drives the installed app through every look, full screen, the backgrounds,
// clocks, languages, the Settings window and the page for other devices, taking a screenshot of each.
// The app is started with --inspect=9229 (its main process) and --remote-debugging-port=9222 (its pages), and this
// script steps it over Chrome's debugging protocol, the way the local smoke tests use ipcMain.emit.
// Usage: node mac-tour.js <folder for the screenshots>
const { execFileSync, spawn } = require('child_process');
const path = require('path');
const out = process.argv[2];
const wait = (s) => new Promise((r) => setTimeout(r, s * 1000));
let n = 0;
// CPU over 3 seconds (top's second sample), split by the app's parts, plus WindowServer (which draws every window).
const fs = require('fs');
function cpu(label) {
  const cmds = {};
  for (const l of execFileSync('ps', ['-Ao', 'pid=,command=']).toString().split('\n')) { const m = l.trim().match(/^(\d+)\s+(.*)$/); if (m) cmds[m[1]] = m[2]; }
  const top = execFileSync('top', ['-l', '2', '-s', '3', '-stats', 'pid,cpu', '-n', '500']).toString();
  const sum = { app: 0, gpu: 0, pages: 0, other: 0, reader: 0, windowServer: 0 };
  for (const l of top.slice(top.lastIndexOf('PID')).split('\n').slice(1)) {
    const [pid, c] = l.trim().split(/\s+/), cmd = cmds[pid] || '', v = parseFloat(c) || 0;
    if (/WindowServer/.test(cmd)) sum.windowServer += v;
    else if (!cmd.includes('Lyric Shower')) continue;
    else if (cmd.includes('perl')) sum.reader += v;
    else if (cmd.includes('(GPU)')) sum.gpu += v;
    else if (cmd.includes('(Renderer)')) sum.pages += v;
    else if (cmd.includes('Helper')) sum.other += v;
    else sum.app += v;
  }
  const total = sum.app + sum.gpu + sum.pages + sum.other + sum.reader;
  const f = path.join(out, 'cpu-by-scene.txt');
  if (!fs.existsSync(f)) fs.writeFileSync(f, 'scene                      | Lyric Shower total | main  gpu  pages other reader | WindowServer   (% of one core, over 3 s)\n');
  const p = (v, w = 5) => v.toFixed(1).padStart(w);
  fs.appendFileSync(f, `${label.padEnd(27)}| ${p(total, 18)} | ${p(sum.app)}${p(sum.gpu)}${p(sum.pages)}${p(sum.other)}${p(sum.reader, 7)} | ${p(sum.windowServer, 12)}\n`);
}
const shot = (name) => { execFileSync('screencapture', ['-x', path.join(out, `${String(++n).padStart(2, '0')}-${name}.png`)]); console.log('shot', n, name); };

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
          if (d.result?.exceptionDetails) throw new Error(`${expression}: ${d.result.exceptionDetails.exception?.description}`);
          return d.result?.result?.value;
        };
      }
    } catch {}
    await wait(1);
  }
  throw new Error(`nothing to drive on port ${port}`);
}

(async () => {
  const main = await connect(9229, () => true);
  const E = "process.mainModule.require('electron')";
  const set = (patch) => main(`${E}.ipcMain.emit('set', {}, ${JSON.stringify(patch)}); 0`);
  const page = await connect(9222, (t) => t.type === 'page' && t.url.endsWith('index.html'));
  const say = (text, s = 2.5) => page(`toast(${JSON.stringify(text)}, ${s * 1000}); 0`).catch(() => {});
  const LOOKS = ['aura', 'lens', 'kinetic', 'constellation', 'messages', 'karaoke', 'captions', 'typewriter', 'pop', 'cover'];

  await wait(4);
  shot('overlay-aura'); cpu('playing, overlay: aura');

  // Every look, as the overlay over the desktop
  for (const style of LOOKS.slice(1)) { await set({ style }); await wait(7); shot(`overlay-${style}`); cpu(`playing, overlay: ${style}`); }

  // Backgrounds
  await set({ style: 'aura', bg: 'black' }); await say('Background: black'); await wait(5); shot('background-black');
  await set({ bg: 'clear' }); await say('Background: see-through'); await wait(5); shot('background-see-through');
  await set({ bg: 'art' }); await wait(2);

  // Full screen, every look
  await set({ fullscreen: true }); await say('Full screen'); await wait(4);
  for (const style of LOOKS) { await set({ style }); await wait(6); shot(`fullscreen-${style}`); if (style === 'aura' || style === 'pop') cpu(`playing, full screen: ${style}`); }

  // Clocks and their colours (full screen, Lens: Aura has no clock)
  await set({ style: 'lens' });
  for (const clock of ['bold', 'thin', 'serif', 'stacked', 'outline', 'neon', 'glass', 'liquid', 'flip', 'dots', 'analog', 'blood']) {
    await set({ clock }); await say(`Clock: ${clock}`, 2); await wait(3); shot(`clock-${clock}`);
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
  await wait(10); shot('other-device-page');
  // CPU when nothing on screen moves with a song: paused, hidden, and nothing playing at all
  await set({ style: 'aura' }); await wait(2);
  await main(`${E}.ipcMain.emit('control', {}, 'toggle'); 0`); await wait(4); shot('paused'); cpu('paused (play/pause button)');
  await set({ visible: false }); await wait(3); cpu('paused, lyrics hidden');
  await set({ visible: true }); await main(`${E}.ipcMain.emit('control', {}, 'toggle'); 0`); await wait(4); shot('playing-again'); cpu('playing again');
  try { execFileSync('pkill', ['-x', 'Google Chrome']); } catch {} await wait(6); shot('nothing-playing'); cpu('nothing playing');
  console.log('tour done');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
