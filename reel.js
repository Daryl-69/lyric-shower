/* global isKeyword, keywordHues, pickHue, lineSeed, Director */
// Lyric video styles for the studio, drawn on a 1080×1920 canvas.
// Every frame is a pure function of song time, so the preview and the exported video match exactly.
const Reel = (() => {
  const VW = 1080, VH = 1920; // the 9:16 video
  let W = VW, H = VH; // the frame being drawn: the video, or the screen when drawing a look (drawLook)
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const prog = (t, from, dur) => clamp01((t - from) / dur);
  const easeOut = (x) => 1 - (1 - x) ** 3;
  const easeBack = (x) => 1 + 2.7 * (x - 1) ** 3 + 1.7 * (x - 1) ** 2; // overshoots a little, like a spring
  const easeInOut = (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
  const mmss = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
  const sans = (weight, size) => `${weight} ${size}px "Inter Tight", sans-serif`;
  const serif = (size) => `${size}px "Instrument Serif", serif`;
  const newCanvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

  // ---------- Song data, prepared once per song ----------
  function prepare({ title, artist, lines, art, palette }) {
    const [ha, sa] = palette.a, [hb, sb] = palette.b;
    const sat = (s) => Math.round(Math.min(0.95, Math.max(0.5, s)) * 100);
    const hues = keywordHues(art ? palette : null); // the cover's colours, or every colour without one
    const s = {
      title, artist, art,
      accent: `hsl(${ha} ${sat(sa)}% 62%)`, accent2: `hsl(${hb} ${sat(sb)}% 62%)`,
      soft: `hsl(${ha} ${sat(sa)}% 84%)`, deep: `hsl(${ha} ${Math.round(sa * 45)}% 7%)`,
      cache: new Map(),
      lines: lines.map((l, i) => {
        const seed = lineSeed(l.text, i);
        return { ...l, seed, me: seed % 10 < 3, words: l.words.map((w, j) => ({ ...w, kw: isKeyword(w), hue: pickHue(hues, seed, j) })) };
      }),
    };
    s.duration = (lines.length ? lines[lines.length - 1].end : 0) + 4;
    // The AI style's plan: a scene per line (director.js); Claude's plan can replace it later (setPlan).
    if (typeof Director !== 'undefined') ({ board: s.board, main: s.main } = Director.plan(s.lines, ha)); // only the video studio loads it
    // Chat: now and then a line arrives as a shared Maps location (same rule as the overlay).
    let lastMap = -9;
    s.lines.forEach((l, i) => {
      if (!l.me && l.seed % 4 === 1 && l.words.length >= 5 && i - lastMap >= 6) { l.map = true; lastMap = i; }
    });
    s.bg = backdrop(s);
    s.grain = grain();
    return s;
  }

  // object-fit: cover
  function drawCover(ctx, img, x, y, w, h) {
    const r = Math.max(w / img.width, h / img.height), sw = w / r, sh = h / r;
    ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
  }

  // The blurred cover (or album-colour blobs), darkened at the edges. Drawn once; frames just move it.
  function backdrop(s) {
    const c = newCanvas(W, H), x = c.getContext('2d');
    x.fillStyle = s.deep;
    x.fillRect(0, 0, W, H);
    if (s.art) {
      x.filter = 'blur(70px) saturate(1.5) brightness(.58)';
      drawCover(x, s.art, -220, -220, W + 440, H + 440);
      x.filter = 'none';
    } else {
      for (const [cx, cy, col] of [[W * 0.2, H * 0.25, s.accent], [W * 0.85, H * 0.78, s.accent2]]) {
        const g = x.createRadialGradient(cx, cy, 0, cx, cy, W);
        g.addColorStop(0, col);
        g.addColorStop(1, 'transparent');
        x.globalAlpha = 0.55;
        x.fillStyle = g;
        x.fillRect(0, 0, W, H);
      }
      x.globalAlpha = 1;
    }
    const v = x.createRadialGradient(W / 2, H * 0.5, H * 0.18, W / 2, H * 0.5, H * 0.78);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,.62)');
    x.fillStyle = v;
    x.fillRect(0, 0, W, H);
    return c;
  }

  function grain() {
    const c = newCanvas(256, 256), x = c.getContext('2d'), d = x.createImageData(256, 256);
    for (let i = 0; i < d.data.length; i += 4) {
      const g = Math.random() * 255;
      d.data[i] = d.data[i + 1] = d.data[i + 2] = g;
      d.data[i + 3] = 255;
    }
    x.putImageData(d, 0, 0);
    return c;
  }

  // ---------- Timing ----------
  // The line being sung (or just sung), and when it starts leaving.
  function lineAt(lines, t) {
    let i = -1;
    while (i + 1 < lines.length && lines[i + 1].start <= t) i++;
    return i;
  }
  const leaveAt = (lines, i) => (lines[i + 1] ? Math.min(lines[i + 1].start, lines[i].end + 1.2) : lines[i].end + 1.2);
  const inGap = (lines, i, t) => lines[i + 1] && t > leaveAt(lines, i) + 0.3 && lines[i + 1].start - t > 0.6;

  // A flare that fires as each word starts (stronger on keywords) and fades.
  function onset(s, t) {
    const i = lineAt(s.lines, t);
    if (i < 0) return 0;
    let last = null;
    for (const w of s.lines[i].words) if (w.start <= t) last = w;
    return last ? Math.exp(-(t - last.start) * 5) * (last.kw ? 1 : 0.6) : 0;
  }

  // ---------- Text layout ----------
  // Breaks words into rows no wider than maxW; each word may carry its own font.
  function wrap(ctx, words, maxW, fontOf) {
    const rows = [];
    let row = { words: [], w: 0, h: 0 };
    for (const w of words) {
      ctx.font = fontOf(w);
      const width = ctx.measureText(w.label).width, space = ctx.measureText(' ').width;
      if (row.words.length && row.w + space + width > maxW) { rows.push(row); row = { words: [], w: 0, h: 0 }; }
      row.w += (row.words.length ? space : 0) + width;
      row.words.push({ w, x: row.w - width, width, font: ctx.font });
    }
    if (row.words.length) rows.push(row);
    return rows;
  }

  function cached(s, key, make) {
    if (!s.cache.has(key)) s.cache.set(key, make());
    return s.cache.get(key);
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  }

  // ---------- Shared pieces ----------
  // Small "now playing" chip at the top: cover, title, artist.
  function trackChip(ctx, s, y) {
    ctx.font = sans(650, 34);
    const tw = ctx.measureText(s.title).width;
    ctx.font = sans(500, 28);
    const aw = ctx.measureText(s.artist).width;
    const w = 84 + 22 + Math.min(620, Math.max(tw, aw)) + 34, x = (W - w) / 2;
    ctx.fillStyle = 'rgba(10,8,14,.45)';
    roundRect(ctx, x, y, w, 108, 30);
    ctx.fill();
    ctx.save();
    roundRect(ctx, x + 12, y + 12, 84, 84, 18);
    ctx.clip();
    if (s.art) drawCover(ctx, s.art, x + 12, y + 12, 84, 84);
    else { ctx.fillStyle = s.accent; ctx.fill(); }
    ctx.restore();
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fff';
    ctx.font = sans(650, 34);
    ctx.fillText(s.title, x + 118, y + 50, 620);
    ctx.fillStyle = s.soft;
    ctx.font = sans(500, 28);
    ctx.fillText(s.artist, x + 118, y + 86, 620);
  }

  function progressBar(ctx, s, t, x, y, w) {
    ctx.fillStyle = 'rgba(255,255,255,.22)';
    roundRect(ctx, x, y, w, 8, 4);
    ctx.fill();
    ctx.fillStyle = '#fff';
    roundRect(ctx, x, y, Math.max(8, w * clamp01(t / s.duration)), 8, 4);
    ctx.fill();
    ctx.font = sans(500, 26);
    ctx.fillStyle = 'rgba(255,255,255,.7)';
    ctx.textAlign = 'left';
    ctx.fillText(mmss(t), x, y + 46);
    ctx.textAlign = 'right';
    ctx.fillText(`-${mmss(s.duration - t)}`, x + w, y + 46);
  }

  function gapDots(ctx, s, t, x, y, size) {
    for (let k = 0; k < 3; k++) {
      const b = 0.5 + 0.5 * Math.sin(t * 5 - k * 0.8);
      ctx.globalAlpha = 0.35 + 0.65 * b;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(x + (k - 1) * size * 2.6, y, size * (0.8 + 0.25 * b), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // ---------- Pop: words spring in one by one, stacked big in the middle ----------
  function pop(ctx, s, t) {
    trackChip(ctx, s, 230);
    progressBar(ctx, s, t, 150, 1470, 780);
    const i = lineAt(s.lines, t);
    if (i < 0) return gapDots(ctx, s, t, W / 2, 960, 16);
    for (const k of [i - 1, i]) {
      if (k < 0) continue;
      const out = easeOut(prog(t, leaveAt(s.lines, k), 0.4));
      if (out < 1) popLine(ctx, s, k, t, 1 - out, -170 * out, POP_VIDEO);
    }
    if (inGap(s.lines, i, t)) gapDots(ctx, s, t, W / 2, 960, 16);
  }

  // Where Pop sets a line: centre, widest row, the sizes to try (largest first) and the most rows allowed.
  const POP_VIDEO = { cx: VW / 2, cy: 1000, maxW: 900, sizes: [132, 118, 104, 92, 80, 70], rows: 4 };

  function popLine(ctx, s, k, t, alpha, dy, box) {
    const l = s.lines[k];
    const lay = cached(s, `pop${k}|${box.maxW}|${box.sizes[0]}`, () => {
      const words = l.words.map((w) => ({ ...w, label: w.text.toUpperCase() }));
      for (const size of box.sizes) {
        const rows = wrap(ctx, words, box.maxW, () => sans(900, size));
        if (rows.length <= box.rows || size === box.sizes[box.sizes.length - 1]) return { size, rows };
      }
    });
    const lh = lay.size * 1.06, top = box.cy - (lay.rows.length * lh) / 2 + lay.size * 0.8;
    lay.rows.forEach((row, r) => {
      const x0 = box.cx - row.w / 2, y = top + r * lh + dy;
      row.words.forEach(({ w, x, width }, j) => {
        const a = prog(t, w.start - 0.06, 0.34);
        if (a <= 0) return;
        const singing = t >= w.start && t < w.end;
        ctx.save();
        ctx.translate(x0 + x + width / 2, y);
        ctx.rotate((1 - easeOut(a)) * (j % 2 ? 0.14 : -0.14));
        const sc = 0.45 + 0.55 * easeBack(a) + (singing ? 0.05 : 0);
        ctx.scale(sc, sc);
        ctx.translate(0, (1 - easeOut(a)) * lay.size * 0.45);
        ctx.globalAlpha = alpha * easeOut(a);
        ctx.font = sans(900, lay.size);
        ctx.textAlign = 'center';
        if (w.kw) {
          ctx.shadowColor = `hsl(${w.hue} 95% 58%)`;
          ctx.shadowBlur = lay.size * 0.38;
          ctx.fillStyle = `hsl(${w.hue} 95% 72%)`;
        } else {
          ctx.shadowColor = 'rgba(0,0,0,.4)';
          ctx.shadowBlur = lay.size * 0.18;
          ctx.fillStyle = '#fff';
        }
        ctx.fillText(w.label, 0, 0);
        if (singing) { // a bar sweeps under the word being sung
          ctx.shadowBlur = 0;
          ctx.fillRect(-width / 2, lay.size * 0.16, width * prog(t, w.start, w.end - w.start), lay.size * 0.07);
        }
        ctx.restore();
      });
    });
  }

  // ---------- Captions: two or three huge words at a time, the sung word in a colour block ----------
  function captions(ctx, s, t, v, pulse) {
    trackChip(ctx, s, 230);
    const i = lineAt(s.lines, t);
    if (i < 0 || t > leaveAt(s.lines, i) + 0.25) return i >= 0 && inGap(s.lines, i, t) && gapDots(ctx, s, t, W / 2, 1000, 18);
    const l = s.lines[i];
    const chunks = cached(s, `cap${i}`, () => {
      const out = [];
      let cur = [];
      for (const w of l.words) {
        if (cur.length >= 3 || (cur.length && w.text.length > 9)) { out.push(cur); cur = []; }
        cur.push({ ...w, label: w.text.toUpperCase() });
      }
      if (cur.length) out.push(cur);
      return out.map((words) => {
        for (const size of [168, 148, 128, 110]) {
          const rows = wrap(ctx, words, 920, () => sans(900, size));
          if (rows.length <= 2 || size === 110) return { size, rows, start: words[0].start };
        }
      });
    });
    let c = chunks[0];
    for (const ch of chunks) if (ch.start <= t) c = ch;
    const fade = 1 - prog(t, leaveAt(s.lines, i), 0.25);
    const lh = c.size * 1.1, top = 1010 - (c.rows.length * lh) / 2 + c.size * 0.78;
    let k = 0;
    c.rows.forEach((row, r) => {
      const x0 = (W - row.w) / 2, y = top + r * lh;
      for (const { w, x, width } of row.words) {
        const a = prog(t, c.start + k++ * 0.05, 0.3);
        const singing = t >= w.start && t < w.end;
        ctx.save();
        ctx.translate(x0 + x + width / 2, y - c.size * 0.35);
        const sc = (0.35 + 0.65 * easeBack(a)) * (singing ? 1.08 + pulse * 0.06 : 1);
        ctx.scale(sc, sc);
        if (singing) ctx.rotate(-0.045);
        ctx.translate(0, c.size * 0.35);
        ctx.globalAlpha = fade * easeOut(a);
        ctx.font = sans(900, c.size);
        ctx.textAlign = 'center';
        if (singing) {
          ctx.fillStyle = w.kw ? `hsl(${w.hue} 85% 50%)` : s.accent;
          roundRect(ctx, -width / 2 - c.size * 0.14, -c.size * 0.86, width + c.size * 0.28, c.size * 1.08, c.size * 0.16);
          ctx.fill();
          ctx.fillStyle = '#fff';
        } else {
          ctx.lineJoin = 'round';
          ctx.lineWidth = c.size * 0.1;
          ctx.strokeStyle = 'rgba(0,0,0,.8)';
          ctx.strokeText(w.label, 0, 0);
          ctx.fillStyle = w.kw ? `hsl(${w.hue} 95% 74%)` : '#fff';
        }
        ctx.fillText(w.label, 0, 0);
        ctx.restore();
      }
    });
  }

  // ---------- Chat: the lock-screen Messages reel ----------
  const CHAT = { x: 96, right: W - 96, top: 640, maxW: 780, size: 46, padX: 34, padY: 22, gap: 18 };

  function bubble(ctx, s, j, t) {
    const l = s.lines[j];
    const live = t < l.end + 0.4;
    const build = () => {
      const words = (live ? l.words.filter((w) => w.start <= t) : l.words).map((w) => {
        // The word being sung is big and bold, then settles back to normal size.
        const big = t < w.end ? 1 : 1 - easeOut(prog(t, w.end, 0.3));
        return { ...w, label: w.text, size: CHAT.size * (1 + 0.4 * (live ? big : 0)), bold: live && big > 0.5 };
      });
      const rows = wrap(ctx, words, (l.map ? CHAT.maxW : CHAT.maxW * 0.86) - CHAT.padX * 2, (w) => sans(w.bold ? 760 : 600, w.size));
      rows.forEach((r) => (r.h = Math.max(...r.words.map((x) => x.w.size)) * 1.22));
      const textH = rows.reduce((n, r) => n + r.h, 0) || CHAT.size * 1.22;
      const w = l.map ? CHAT.maxW : Math.max(CHAT.size * 2, ...rows.map((r) => r.w)) + CHAT.padX * 2;
      const head = l.map ? 210 : 0, loc = l.map ? 50 : 0;
      return { rows, w, h: head + textH + CHAT.padY * 2 + loc, head };
    };
    return live ? build() : cached(s, `chat${j}`, build);
  }

  function chat(ctx, s, t) {
    ctx.textAlign = 'center';
    ctx.shadowColor = 'rgba(0,0,0,.3)';
    ctx.shadowBlur = 30;
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    const now = new Date(); // the real time, like a lock screen
    ctx.font = sans(600, 42);
    ctx.fillText(now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }), W / 2, 300);
    ctx.font = sans(700, 230);
    ctx.fillText(`${now.getHours() % 12 || 12}:${String(now.getMinutes()).padStart(2, '0')}`, W / 2, 520);
    ctx.shadowBlur = 0;

    const i = lineAt(s.lines, t);
    if (i < 0) return;
    const e = easeInOut(prog(t, s.lines[i].start, 0.45));
    let y = CHAT.top;
    for (let j = i - 4; j <= i; j++) {
      if (j < 0) continue;
      const b = bubble(ctx, s, j, t), l = s.lines[j];
      let alpha = 1 - (i - j) * 0.08, scale = 1, dy = 0, share = 1;
      if (j === i - 4) { alpha *= 1 - e; share = 1 - e; dy = -50 * e; } // the oldest bubble drifts up and away
      if (j === i) {
        const a = prog(t, l.start, 0.45);
        alpha *= easeOut(a);
        scale = 0.7 + 0.3 * easeBack(a);
        dy = (1 - easeOut(a)) * 30;
      }
      if (alpha > 0.01) drawBubble(ctx, s, l, b, t, y + dy, alpha, scale);
      y += (b.h + CHAT.gap) * share;
    }
    if (inGap(s.lines, i, t)) { // "typing…"
      ctx.fillStyle = 'rgba(20,20,24,.88)';
      roundRect(ctx, CHAT.x, y, 150, 84, 42);
      ctx.fill();
      gapDots(ctx, s, t, CHAT.x + 75, y + 42, 9);
    }
  }

  function drawBubble(ctx, s, l, b, t, y, alpha, scale) {
    const x = l.me ? CHAT.right - b.w : CHAT.x;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(l.me ? x + b.w : x, y + b.h);
    ctx.scale(scale, scale);
    ctx.translate(l.me ? -b.w : 0, -b.h);
    const fill = l.me ? '#0a84ff' : 'rgba(20,20,24,.88)';
    ctx.shadowColor = 'rgba(0,0,0,.35)';
    ctx.shadowBlur = 30;
    ctx.shadowOffsetY = 10;
    ctx.fillStyle = fill;
    roundRect(ctx, 0, 0, b.w, b.h, l.map ? 34 : 44);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    if (!l.map) { // the tail
      ctx.beginPath();
      if (l.me) { ctx.moveTo(b.w - 30, b.h - 26); ctx.quadraticCurveTo(b.w + 2, b.h - 4, b.w + 14, b.h); ctx.quadraticCurveTo(b.w - 22, b.h + 2, b.w - 46, b.h - 10); }
      else { ctx.moveTo(30, b.h - 26); ctx.quadraticCurveTo(-2, b.h - 4, -14, b.h); ctx.quadraticCurveTo(22, b.h + 2, 46, b.h - 10); }
      ctx.fill();
    }
    if (l.map) drawMap(ctx, b, t, l);
    let ty = b.head + CHAT.padY;
    ctx.textAlign = 'left';
    for (const row of b.rows) {
      ty += row.h;
      for (const { w, x: wx, font } of row.words) {
        const drop = l.map || t > w.end ? 1 : easeBack(prog(t, w.start, 0.4));
        ctx.font = font;
        ctx.globalAlpha = alpha * clamp01(drop * 1.5);
        ctx.fillStyle = w.kw ? `hsl(${w.hue} ${l.me ? '100% 86%' : '95% 76%'})` : '#fff';
        ctx.fillText(w.label, CHAT.padX + wx, ty - row.h * 0.24 - (1 - drop) * 30);
      }
    }
    if (l.map) {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = 'rgba(255,255,255,.6)';
      ctx.font = sans(500, 30);
      ctx.beginPath();
      ctx.arc(CHAT.padX + 10, ty + 30, 9, 0, Math.PI * 2);
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255,255,255,.6)';
      ctx.stroke();
      ctx.fillText(s.artist, CHAT.padX + 32, ty + 40);
    }
    ctx.restore();
  }

  // A little dark map with roads, water, a park and a pin that drops in.
  function drawMap(ctx, b, t, l) {
    ctx.save();
    roundRect(ctx, 0, 0, b.w, b.head, [34, 34, 0, 0]);
    ctx.clip();
    ctx.fillStyle = '#222c35';
    ctx.fillRect(0, 0, b.w, b.head);
    for (const [cx, cy, r, col] of [[b.w * 0.84, b.head * 0.15, 240, 'rgba(64,112,168,.8)'], [b.w * 0.12, b.head * 0.95, 260, 'rgba(66,112,76,.65)']]) {
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, col);
      g.addColorStop(1, 'transparent');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, b.w, b.head);
    }
    ctx.strokeStyle = 'rgba(255,255,255,.06)';
    ctx.lineWidth = 2;
    for (let gx = 0; gx < b.w; gx += 46) { ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, b.head); ctx.stroke(); }
    for (let gy = 0; gy < b.head; gy += 38) { ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(b.w, gy); ctx.stroke(); }
    for (const [x1, y1, x2, y2, wd, col] of [[b.w * 0.18, b.head, b.w * 0.62, 0, 14, 'rgba(255,196,92,.6)'], [0, b.head * 0.3, b.w, b.head * 0.9, 7, 'rgba(255,255,255,.22)']]) {
      ctx.strokeStyle = col;
      ctx.lineWidth = wd;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,255,255,.8)';
    ctx.font = sans(650, 24);
    ctx.textAlign = 'left';
    ctx.fillText('Maps', 26, 42);
    const a = easeBack(prog(t, l.start + 0.1, 0.6));
    const px = b.w / 2, py = b.head * 0.52 - (1 - a) * 70;
    ctx.globalAlpha *= clamp01(a * 2);
    ctx.shadowColor = 'rgba(0,0,0,.45)';
    ctx.shadowBlur = 14;
    ctx.fillStyle = '#ff3b30';
    ctx.beginPath();
    ctx.arc(px, py - 26, 24, Math.PI * 0.85, Math.PI * 2.15);
    ctx.lineTo(px, py + 8);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(px, py - 28, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // ---------- Cover: the album cover floats above lines that come into focus letter by letter ----------
  function coverStyle(ctx, s, t, v, pulse) {
    // Slow light leaks in the album's colours.
    ctx.globalCompositeOperation = 'screen';
    for (const [k, col] of [[0, s.accent], [1, s.accent2]]) {
      const cx = W * (0.5 + 0.45 * Math.sin(v * 0.23 + k * 2.4)), cy = H * (0.35 + 0.3 * Math.cos(v * 0.17 + k * 1.7));
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 700);
      g.addColorStop(0, col);
      g.addColorStop(1, 'transparent');
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    const size = 600 * (1 + pulse * 0.015), cx = W / 2, cy = 640 + Math.sin(v * 0.9) * 10;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.55)';
    ctx.shadowBlur = 80;
    ctx.shadowOffsetY = 30;
    ctx.fillStyle = s.accent;
    roundRect(ctx, cx - size / 2, cy - size / 2, size, size, 30);
    ctx.fill();
    ctx.restore();
    ctx.save();
    roundRect(ctx, cx - size / 2, cy - size / 2, size, size, 30);
    ctx.clip();
    if (s.art) drawCover(ctx, s.art, cx - size / 2, cy - size / 2, size, size);
    ctx.restore();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = sans(700, 50);
    ctx.fillText(s.title, W / 2, 1040, 900);
    ctx.fillStyle = s.soft;
    ctx.font = sans(500, 38);
    ctx.fillText(s.artist, W / 2, 1096, 900);
    progressBar(ctx, s, t, 190, 1140, 700);

    const i = lineAt(s.lines, t);
    if (i < 0) return;
    let curH = 0;
    for (const k of [i - 1, i]) {
      if (k < 0) continue;
      const out = easeOut(prog(t, leaveAt(s.lines, k), 0.5));
      if (out < 1) curH = serifLine(ctx, s, k, t, 1 - out, -40 * out, 1, 1420, SERIF_VIDEO);
    }
    // The next line waits, small and dim, underneath.
    if (s.lines[i + 1] && t < leaveAt(s.lines, i)) serifLine(ctx, s, i + 1, -1, 0.32 * easeOut(prog(t, s.lines[i].start, 0.6)), 0, 0.6, 1420 + curH / 2 + 40 + serifLayout(ctx, s, i + 1, SERIF_VIDEO).h * 0.3, SERIF_VIDEO);
    if (inGap(s.lines, i, t)) gapDots(ctx, s, t, W / 2, 1420, 12);
  }

  // One line in the serif face; letters light up as they're sung (t < 0 draws it all dim, as a preview of what's next).
  const SERIF_VIDEO = { cx: VW / 2, maxW: 920, sizes: [100, 88, 76, 66] };

  // How a line breaks in the serif face, and its height (rows × line height).
  function serifLayout(ctx, s, k, box) {
    const l = s.lines[k], last = box.sizes[box.sizes.length - 1];
    return cached(s, `serif${k}|${box.maxW}|${box.sizes[0]}`, () => {
      const words = l.words.map((w) => ({ ...w, label: w.text }));
      for (const size of box.sizes) {
        const rows = wrap(ctx, words, box.maxW, () => serif(size));
        if (rows.length <= 3 || size === last) {
          ctx.font = serif(size);
          rows.forEach((r) => r.words.forEach((x) => (x.chars = graphemes(x.w.label).map((ch, n, all) => ({ ch, x: ctx.measureText(all.slice(0, n).join('')).width })))));
          return { size, rows, h: rows.length * size * 1.08 };
        }
      }
    });
  }

  function serifLine(ctx, s, k, t, alpha, dy, scale, y, box) {
    const lay = serifLayout(ctx, s, k, box), lh = lay.size * 1.08;
    ctx.save();
    ctx.translate(box.cx, y + dy);
    ctx.scale(scale, scale);
    ctx.font = serif(lay.size);
    ctx.textAlign = 'left';
    const top = -(lay.rows.length * lh) / 2 + lay.size * 0.8;
    lay.rows.forEach((row, r) => {
      for (const { w, x, chars } of row.words) {
        const dur = Math.max(0.05, w.end - w.start) / 1.6;
        chars.forEach(({ ch, x: cx }, n) => {
          const litAt = w.start + (n / chars.length) * dur;
          const lit = t >= litAt;
          const glow = lit ? 1 - prog(t, litAt, 0.7) : 0;
          ctx.globalAlpha = alpha * (lit || t < 0 ? 1 : 0.2);
          ctx.shadowColor = w.kw ? `hsl(${w.hue} 95% 65%)` : 'rgba(255,255,255,.9)';
          ctx.shadowBlur = 12 + glow * 40;
          ctx.fillStyle = lit && w.kw ? `hsl(${w.hue} 95% 80%)` : '#fff';
          ctx.fillText(ch, -row.w / 2 + x + cx, top + r * lh);
        });
      }
    });
    ctx.restore();
    return lay.rows.length * lh * scale;
  }

  // ---------- AI: a directed music video, one scene per line (planned by director.js, or by Claude) ----------
  const rnd = (i, k = 0) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); }; // stable "random" per particle
  const EMOJI = (size) => `${Math.round(size)}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
  const TAU = Math.PI * 2;

  function emojiDrift(ctx, t, sc, a, set, dir) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < 16 + sc.energy * 10; i++) {
      const size = 50 + rnd(i, 3) * 70;
      let y = ((rnd(i, 1) * (H + 300) + t * (90 + rnd(i, 2) * 160)) % (H + 300)) - 150;
      if (dir < 0) y = H - y;
      ctx.save();
      ctx.globalAlpha = a * 0.85;
      ctx.translate(rnd(i) * W + Math.sin(t * (0.7 + rnd(i, 4)) + i) * 60, y);
      ctx.rotate(Math.sin(t + i) * 0.4);
      ctx.font = EMOJI(size);
      ctx.fillText(set[i % set.length], 0, 0);
      ctx.restore();
    }
    ctx.textBaseline = 'alphabetic';
  }

  // Particle effects; each is a pure function of time. a = how visible (for cross-fades).
  const FX = {
    rain(ctx, t, sc, a) {
      ctx.strokeStyle = `hsl(${sc.hue} 70% 85% / ${0.35 * a})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let i = 0; i < 120 + sc.energy * 80; i++) {
        const y = ((rnd(i, 1) * (H + 300) + t * (1500 + rnd(i, 2) * 900)) % (H + 300)) - 150, len = 40 + rnd(i, 3) * 60;
        const x = rnd(i) * (W + 300) - y * 0.15;
        ctx.moveTo(x, y);
        ctx.lineTo(x - len * 0.15, y + len);
      }
      ctx.stroke();
    },
    embers(ctx, t, sc, a) {
      const g = ctx.createLinearGradient(0, H, 0, H * 0.5);
      g.addColorStop(0, `hsl(${sc.hue} 100% 50% / ${0.4 * a})`);
      g.addColorStop(1, 'transparent');
      ctx.fillStyle = g;
      ctx.fillRect(0, H * 0.5, W, H * 0.5);
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 70 + sc.energy * 60; i++) {
        const y = H + 50 - ((rnd(i, 1) * (H + 100) + t * (120 + rnd(i, 2) * 260)) % (H + 100)), life = Math.max(0, y / H);
        ctx.fillStyle = `hsl(${20 + rnd(i, 5) * 25} 100% ${55 + life * 10}% / ${a * (0.3 + 0.7 * life)})`;
        ctx.beginPath();
        ctx.arc(rnd(i) * W + Math.sin(t * (0.8 + rnd(i, 3)) + i) * 50, y, 2 + rnd(i, 4) * 5, 0, TAU);
        ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
    },
    stars(ctx, t, sc, a) {
      for (let i = 0; i < 170; i++) {
        const tw = 0.5 + 0.5 * Math.sin(t * (1 + rnd(i, 2) * 3) + i), r = 1 + rnd(i, 4) * 2.6;
        ctx.fillStyle = `rgba(255,255,255,${a * (0.15 + 0.75 * tw) * rnd(i, 3)})`;
        ctx.fillRect(rnd(i) * W, rnd(i, 1) * H, r, r);
      }
      const k = Math.floor(t / 2.6), p = t / 2.6 - k; // a shooting star every few seconds
      if (p < 0.35) {
        const q = p / 0.35, x = rnd(k, 7) * W * 0.6 + q * 600, y = rnd(k, 8) * H * 0.4 + q * 300;
        const g = ctx.createLinearGradient(x - 240, y - 120, x, y);
        g.addColorStop(0, 'transparent');
        g.addColorStop(1, `rgba(255,255,255,${a * (1 - q)})`);
        ctx.strokeStyle = g;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(x - 240, y - 120);
        ctx.lineTo(x, y);
        ctx.stroke();
      }
    },
    bokeh(ctx, t, sc, a) {
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 26; i++) {
        const x = ((rnd(i) * W + t * (10 + rnd(i, 2) * 30)) % (W + 200)) - 100, y = rnd(i, 1) * H + Math.sin(t * 0.5 + i) * 30;
        const r = 40 + rnd(i, 3) * 110, h = sc.hue + (rnd(i, 4) - 0.5) * 90;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `hsl(${h} 90% 70% / ${0.28 * a})`);
        g.addColorStop(0.7, `hsl(${h} 90% 60% / ${0.1 * a})`);
        g.addColorStop(1, 'transparent');
        ctx.fillStyle = g;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
      ctx.globalCompositeOperation = 'source-over';
    },
    waves(ctx, t, sc, a) {
      for (let k = 0; k < 4; k++) {
        ctx.fillStyle = `hsl(${sc.hue + k * 8} 80% ${30 + k * 8}% / ${0.3 * a})`;
        ctx.beginPath();
        ctx.moveTo(0, H);
        for (let x = 0; x <= W; x += 30) ctx.lineTo(x, H * (0.72 + k * 0.06) + Math.sin(x / (160 + k * 40) + t * (0.9 + k * 0.3)) * (30 + k * 10));
        ctx.lineTo(W, H);
        ctx.fill();
      }
    },
    snow(ctx, t, sc, a) {
      ctx.fillStyle = `rgba(255,255,255,${0.8 * a})`;
      for (let i = 0; i < 130; i++) {
        const y = ((rnd(i, 1) * (H + 40) + t * (60 + rnd(i, 2) * 90)) % (H + 40)) - 20;
        ctx.beginPath();
        ctx.arc(rnd(i) * W + Math.sin(t + i) * 30, y, 2 + rnd(i, 3) * 5, 0, TAU);
        ctx.fill();
      }
    },
    smoke(ctx, t, sc, a) {
      for (let i = 0; i < 7; i++) {
        const x = W * rnd(i) + Math.sin(t * 0.15 + i) * 200, y = H * (0.3 + 0.6 * rnd(i, 1)) - ((t * 20) % 400), r = 350 + rnd(i, 2) * 300;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `hsl(${sc.hue} 30% 85% / ${0.12 * a})`);
        g.addColorStop(1, 'transparent');
        ctx.fillStyle = g;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
    },
    warp(ctx, t, sc, a) { // light streaks flying past, like speed
      ctx.strokeStyle = `hsl(${sc.hue} 90% 80% / ${0.5 * a})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let i = 0; i < 90; i++) {
        const ang = rnd(i) * TAU, d = (rnd(i, 1) * 1200 + t * (900 + rnd(i, 2) * 900)) % 1200, c = Math.cos(ang), s = Math.sin(ang);
        ctx.moveTo(W / 2 + c * d, H / 2 + s * d);
        ctx.lineTo(W / 2 + c * d * 1.25, H / 2 + s * d * 1.25);
      }
      ctx.stroke();
    },
    bolts(ctx, t, sc, a) { // lightning now and then
      const k = Math.floor(t / 1.4), p = t / 1.4 - k;
      if (p > 0.18 || rnd(k, 3) < 0.35) return;
      const f = 1 - p / 0.18;
      ctx.fillStyle = `hsl(${sc.hue} 100% 85% / ${0.25 * f * a})`;
      ctx.fillRect(0, 0, W, H);
      ctx.save();
      ctx.strokeStyle = `rgba(255,255,240,${f * a})`;
      ctx.lineWidth = 6;
      ctx.shadowColor = `hsl(${sc.hue} 100% 70%)`;
      ctx.shadowBlur = 30;
      ctx.beginPath();
      let x = W * (0.2 + 0.6 * rnd(k)), y = 0;
      ctx.moveTo(x, y);
      for (let j = 1; j <= 12; j++) { x += (rnd(k, j) - 0.5) * 160; y += H * 0.06; ctx.lineTo(x, y); }
      ctx.stroke();
      ctx.restore();
    },
    rays(ctx, t, sc, a) {
      ctx.save();
      ctx.translate(W / 2, -100);
      ctx.rotate(Math.sin(t * 0.2) * 0.15 - 0.95);
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 12; i++) {
        ctx.rotate(0.16);
        ctx.fillStyle = `hsl(${sc.hue} 100% 75% / ${(0.06 + 0.04 * Math.sin(t + i)) * a})`;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(-90, H * 1.3);
        ctx.lineTo(90, H * 1.3);
        ctx.fill();
      }
      ctx.restore();
    },
    sparkles(ctx, t, sc, a) {
      ctx.fillStyle = `hsl(${sc.hue} 100% 85%)`;
      for (let i = 0; i < 45; i++) {
        const tw = Math.max(0, Math.sin(t * (1.5 + rnd(i, 2) * 2) + i * 2));
        if (tw < 0.05) continue;
        const x = rnd(i) * W, y = rnd(i, 1) * H, r = (10 + rnd(i, 3) * 24) * tw;
        ctx.globalAlpha = a * tw;
        ctx.beginPath();
        ctx.moveTo(x, y - r);
        ctx.quadraticCurveTo(x, y, x + r, y);
        ctx.quadraticCurveTo(x, y, x, y + r);
        ctx.quadraticCurveTo(x, y, x - r, y);
        ctx.quadraticCurveTo(x, y, x, y - r);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    },
    disco(ctx, t, sc, a) {
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 6; i++) {
        const g = ctx.createLinearGradient(0, 0, 0, H * 1.2);
        g.addColorStop(0, `hsl(${(sc.hue + i * 60) % 360} 100% 65% / ${0.35 * a})`);
        g.addColorStop(1, 'transparent');
        ctx.save();
        ctx.translate(i % 2 ? W : 0, 0);
        ctx.rotate(Math.sin(t * (0.6 + i * 0.1) + i) * 0.5 + (i % 2 ? 0.7 : -0.7));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(-70, H * 1.2);
        ctx.lineTo(70, H * 1.2);
        ctx.fill();
        ctx.restore();
      }
      ctx.globalCompositeOperation = 'source-over';
      FX.sparkles(ctx, t, sc, a * 0.6);
    },
    dust(ctx, t, sc, a) {
      for (let i = 0; i < 90; i++) {
        const y = (((rnd(i, 1) * H - t * (8 + rnd(i, 2) * 14)) % H) + H) % H;
        ctx.fillStyle = `hsl(${sc.hue} 60% 85% / ${a * 0.55 * rnd(i, 3)})`;
        ctx.fillRect(rnd(i) * W + Math.sin(t * 0.3 + i) * 60, y, 3, 3);
      }
    },
    hearts: (ctx, t, sc, a) => emojiDrift(ctx, t, sc, a, ['❤️', '💖', '💕'], -1),
    shards: (ctx, t, sc, a) => emojiDrift(ctx, t, sc, a, ['💔', '🥀'], 1),
    money: (ctx, t, sc, a) => emojiDrift(ctx, t, sc, a, ['💸', '💵', '💰'], 1),
    petals: (ctx, t, sc, a) => emojiDrift(ctx, t, sc, a, ['🌸', '🌹', '🌺'], 1),
  };
  const fxOf = (motif) => FX[(Director.MOTIFS[motif] || {}).fx] || FX.bokeh;

  // How each layout sets type: base size, how much bigger emphasised words are, alignment, entrance, tilt, centre height.
  const LAYOUT = {
    giant: { size: 100, emph: 1.75, align: 'center', upper: true, enter: 'pop', rot: 0, y: 1120 },
    stack: { size: 112, emph: 1.4, align: 'center', upper: true, enter: 'pop', rot: 0, y: 1080 },
    left: { size: 104, emph: 1.5, align: 'left', upper: false, enter: 'slide', rot: 0, y: 1100 },
    split: { size: 84, emph: 2, align: 'center', upper: false, enter: 'drop', rot: 0, y: 1090 },
    tilt: { size: 108, emph: 1.45, align: 'center', upper: true, enter: 'pop', rot: -0.09, y: 1060 },
  };
  const HERO = { giant: [W / 2, 600, 330], stack: [W / 2, 580, 270], left: [W * 0.76, 600, 290], split: [W / 2, 570, 250], tilt: [W * 0.72, 540, 270] };

  function wash(ctx, sc, a) {
    const g = ctx.createRadialGradient(W / 2, H * 0.45, 60, W / 2, H * 0.5, H * 0.8);
    g.addColorStop(0, `hsl(${sc.hue} 75% 30% / ${0.62 * a})`);
    g.addColorStop(1, `hsl(${sc.hue} 60% 5% / ${0.9 * a})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  // When the last emphasised word of line i started (for camera shakes).
  function lastHit(s, i, t) {
    let at = null;
    for (const j of s.board[i].emphasis) { const w = s.lines[i].words[j]; if (w && w.start <= t && (at === null || w.start > at)) at = w.start; }
    return at;
  }

  function aiStyle(ctx, s, t, v, pulse) {
    const i = lineAt(s.lines, t);
    const sc = s.board[Math.max(0, i)], prev = i > 0 ? s.board[i - 1] : null;
    const start = i >= 0 ? s.lines[i].start : 0, into = i >= 0 ? prog(t, start, 0.5) : 1, e = easeOut(into);
    // 1. The scene's colour wash over the album backdrop, cross-fading from the last scene.
    if (prev && into < 1) { wash(ctx, prev, 1); wash(ctx, sc, e); } else wash(ctx, sc, 1);
    // 2. Its particles; the last scene's fade out as the new ones fade in.
    const changed = prev && prev.motif !== sc.motif;
    if (changed && into < 1) fxOf(prev.motif)(ctx, t, prev, 1 - e);
    fxOf(i < 0 ? s.main : sc.motif)(ctx, t, sc, changed ? e : 1);
    // 3. Camera: the cut's move, a slow push-in, and a shake when an emphasised word hits.
    let zoom = 1 + (i >= 0 ? 0.04 * prog(t, start, Math.max(1, s.lines[i].end - start)) : 0), dx = 0, dy = 0;
    if (sc.transition === 'zoom') zoom += 0.22 * (1 - e);
    if (sc.transition === 'slide') dx = 240 * (1 - e) * (i % 2 ? 1 : -1);
    const hit = i >= 0 ? lastHit(s, i, t) : null;
    if (hit !== null) {
      const k = Math.exp(-(t - hit) * 9), f = Math.floor(t * 60);
      dx += (rnd(f) - 0.5) * 30 * k * (0.5 + sc.energy);
      dy += (rnd(f, 1) - 0.5) * 30 * k * (0.5 + sc.energy);
      zoom += 0.035 * k;
    }
    ctx.save();
    ctx.translate(W / 2 + dx, H / 2 + dy);
    ctx.scale(zoom, zoom);
    ctx.translate(-W / 2, -H / 2);
    if (i < 0) titleCard(ctx, s, t);
    else {
      for (const k of [i - 1, i]) {
        if (k < 0) continue;
        const out = easeOut(prog(t, leaveAt(s.lines, k), 0.35));
        if (out >= 1) continue;
        hero(ctx, s, k, t, 1 - out, pulse);
        aiLine(ctx, s, k, t, 1 - out, -150 * out);
      }
    }
    ctx.restore();
    // 4. Cuts: a flash of light into each chorus; light pulses on the words while it lasts.
    if (sc.transition === 'flash' && into < 1) {
      ctx.fillStyle = `hsl(${sc.hue} 100% 92% / ${(1 - into) ** 2 * 0.85})`;
      ctx.fillRect(0, 0, W, H);
    }
    if (sc.chorus) {
      ctx.fillStyle = `hsl(${sc.hue} 100% 70% / ${pulse * 0.13})`;
      ctx.fillRect(0, 0, W, H);
    }
    if (i >= 0 && inGap(s.lines, i, t)) gapDots(ctx, s, t, W / 2, 1100, 16);
  }

  // Before the first line: the song's title over its main motif.
  function titleCard(ctx, s, t) {
    const first = s.lines[0], a = easeOut(prog(t, 0.2, 0.8)) * (first ? 1 - prog(t, first.start - 0.6, 0.5) : 1);
    if (a <= 0) return;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = EMOJI(260 * (0.8 + 0.2 * easeBack(prog(t, 0.2, 0.8))));
    ctx.fillText(Director.MOTIFS[s.main].emoji[0], W / 2, 640 + Math.sin(t * 2) * 12);
    ctx.textBaseline = 'alphabetic';
    ctx.shadowColor = 'rgba(0,0,0,.45)';
    ctx.shadowBlur = 30;
    ctx.fillStyle = '#fff';
    const rows = wrap(ctx, [{ label: s.title.toUpperCase() }], 900, () => sans(900, 120));
    ctx.font = sans(900, rows[0].w > 900 ? 90 : 120);
    ctx.fillText(s.title.toUpperCase(), W / 2, 1060, 940);
    ctx.fillStyle = s.soft;
    ctx.font = sans(600, 52);
    ctx.fillText(s.artist, W / 2, 1140, 900);
    ctx.restore();
  }

  // The big emoji for what the line is about; it pops in when the word naming it is sung.
  function hero(ctx, s, k, t, alpha, pulse) {
    const sc = s.board[k];
    if (!sc.emoji) return;
    const l = s.lines[k], w = l.words[sc.emphasis[0]], at = w ? w.start : l.start;
    const a = prog(t, at - 0.08, 0.5);
    if (a <= 0) return;
    const [x, y, size] = HERO[sc.layout] || HERO.stack;
    ctx.save();
    ctx.globalAlpha = alpha * clamp01(a * 2);
    ctx.translate(x, y + Math.sin(t * 2 + k) * 14);
    ctx.rotate(Math.sin(t * 1.3 + k) * 0.12 - (1 - easeOut(a)) * 0.6);
    const sz = size * easeBack(a) * (1 + pulse * 0.08);
    ctx.shadowColor = `hsl(${sc.hue} 100% 60%)`;
    ctx.shadowBlur = 70;
    ctx.font = EMOJI(sz);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(sc.emoji, 0, 0);
    ctx.restore();
  }

  function aiLine(ctx, s, k, t, alpha, dyExit) {
    const l = s.lines[k], sc = s.board[k], L = LAYOUT[sc.layout] || LAYOUT.stack;
    const lay = cached(s, `ai${k}|${sc.layout}|${sc.emphasis.join(',')}`, () => {
      const words = l.words.map((w, j) => ({ ...w, emph: sc.emphasis.includes(j), label: L.upper ? w.text.toUpperCase() : w.text }));
      for (const f of [1, 0.88, 0.76, 0.66, 0.56]) {
        const sizeOf = (w) => Math.round(L.size * f * (w.emph ? L.emph : 1));
        const rows = wrap(ctx, words, L.align === 'left' ? 840 : 930, (w) => sans(w.emph ? 900 : 800, sizeOf(w)));
        rows.forEach((r) => { r.h = Math.max(...r.words.map((x) => sizeOf(x.w))) * 1.04; r.words.forEach((x) => (x.size = sizeOf(x.w))); });
        if (rows.length <= 4 || f === 0.56) return { rows, h: rows.reduce((n, r) => n + r.h, 0) };
      }
    });
    const into = prog(t, l.start, 0.5), glitching = sc.transition === 'glitch' && into < 1;
    ctx.save();
    ctx.translate(W / 2, L.y + dyExit);
    ctx.rotate(L.rot);
    let y = -lay.h / 2;
    for (const row of lay.rows) {
      y += row.h;
      const x0 = L.align === 'left' ? -W / 2 + 100 : -row.w / 2;
      for (const { w, x, width, font, size } of row.words) {
        const a = prog(t, w.start - 0.05, 0.32);
        if (a <= 0) continue;
        ctx.save();
        ctx.translate(x0 + x + width / 2, y - size * 0.3);
        if (L.enter === 'slide') ctx.translate((1 - easeOut(a)) * -110, 0);
        if (L.enter === 'drop') ctx.translate(0, (1 - easeBack(a)) * -90);
        const pop = L.enter === 'pop' ? 0.4 + 0.6 * easeBack(a) : 1;
        const sc2 = pop * (w.emph ? 1 + 0.08 * Math.exp(-(t - w.start) * 6) : 1);
        ctx.scale(sc2, sc2);
        ctx.globalAlpha = alpha * easeOut(a);
        ctx.font = font;
        ctx.textAlign = 'center';
        const by = size * 0.3;
        // A colour split on glitch cuts and as an emphasised word lands.
        if (glitching || (w.emph && t - w.start < 0.16)) {
          const o = (glitching ? 1 - into : 1 - (t - w.start) / 0.16) * 14;
          ctx.globalCompositeOperation = 'lighter';
          ctx.fillStyle = 'rgba(255,0,90,.7)';
          ctx.fillText(w.label, -o, by);
          ctx.fillStyle = 'rgba(0,220,255,.7)';
          ctx.fillText(w.label, o, by);
          ctx.globalCompositeOperation = 'source-over';
        }
        if (w.emph) {
          ctx.shadowColor = `hsl(${sc.hue} 100% 58%)`;
          ctx.shadowBlur = 50;
          ctx.fillStyle = `hsl(${sc.hue} 95% 72%)`;
        } else {
          ctx.shadowColor = 'rgba(0,0,0,.45)';
          ctx.shadowBlur = 24;
          ctx.fillStyle = t < w.end ? '#fff' : 'rgba(255,255,255,.9)';
        }
        ctx.fillText(w.label, 0, by);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  const STYLES = { ai: aiStyle, pop, captions, chat, cover: coverStyle };

  // ---------- One frame ----------
  // clip = { start, len } in song seconds; t = song time of this frame.
  function draw(ctx, style, s, t, clip) {
    const v = t - clip.start, pulse = onset(s, t);
    ctx.save();
    // The backdrop drifts and zooms slowly, and kicks a little on each word.
    const z = 1.1 + 0.04 * Math.sin(v * 0.21) + pulse * 0.012;
    ctx.save(); // relative transforms, so a caller can scale the whole frame to a smaller canvas
    ctx.translate(W / 2 + Math.sin(v * 0.13) * 30, H / 2 + Math.cos(v * 0.11) * 40);
    ctx.scale(z, z);
    ctx.drawImage(s.bg, -W / 2, -H / 2);
    ctx.restore();
    ctx.fillStyle = s.accent;
    ctx.globalAlpha = pulse * 0.07;
    ctx.globalCompositeOperation = 'screen';
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    STYLES[style](ctx, s, t, v, pulse);
    // Film grain, re-placed every frame.
    const k = Math.floor(v * 24);
    ctx.globalAlpha = 0.06;
    ctx.globalCompositeOperation = 'overlay';
    const pat = ctx.createPattern(s.grain, 'repeat');
    pat.setTransform(new DOMMatrix().translate((k * 97) % 256, (k * 57) % 256));
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over';
    // Fade in from black and out at the end.
    const fade = Math.min(prog(v, 0, 0.45), prog(clip.len - v, 0, 0.5));
    ctx.globalAlpha = 1 - fade;
    ctx.fillStyle = '#000';
    if (fade < 1) ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  // The best stretch for a short video: the one with the most repeated (chorus) lines; the earliest wins a tie.
  function chorusStart(lines, len) {
    const key = (l) => l.text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const count = new Map();
    for (const l of lines) count.set(key(l), (count.get(key(l)) || 0) + 1);
    let best = 0, bestScore = -1;
    for (const l of lines) {
      const s0 = Math.max(0, l.start - 0.4);
      let score = 0;
      for (const m of lines) if (m.start >= s0 && m.end <= s0 + len) score += (count.get(key(m)) > 1 ? 1 : 0.35) * Math.min(m.words.length, 8);
      if (score > bestScore + 0.01) { bestScore = score; best = s0; }
    }
    return best;
  }

  // ---------- The overlay's Pop and Cover looks: the same motion, laid out for a landscape screen ----------
  // Drawn on a transparent canvas the size of the screen (CSS pixels), over whatever background the overlay uses.
  function popLook(ctx, s, t) {
    const box = { cx: W / 2, cy: H * 0.58, maxW: W * 0.74, sizes: [0.15, 0.135, 0.12, 0.105, 0.092, 0.08, 0.07].map((f) => Math.round(H * f)), rows: 3 };
    const i = lineAt(s.lines, t);
    if (i < 0) return;
    for (const k of [i - 1, i]) {
      if (k < 0) continue;
      const out = easeOut(prog(t, leaveAt(s.lines, k), 0.4));
      if (out < 1) popLine(ctx, s, k, t, 1 - out, -H * 0.1 * out, box);
    }
  }

  // The cover on the left with the song under it; the lines come into focus on the right.
  function coverLook(ctx, s, t, v, pulse) {
    const size = Math.min(H * 0.5, W * 0.3) * (1 + pulse * 0.015), cx = W * 0.3, cy = H * 0.5 + Math.sin(v * 0.9) * H * 0.006;
    ctx.globalCompositeOperation = 'screen'; // a soft glow of the album's colours behind the cover
    const g = ctx.createRadialGradient(cx, cy, size * 0.2, cx, cy, size * 1.3);
    g.addColorStop(0, s.accent);
    g.addColorStop(1, 'transparent');
    ctx.globalAlpha = 0.28 + pulse * 0.1;
    ctx.fillStyle = g;
    ctx.fillRect(cx - size * 1.3, cy - size * 1.3, size * 2.6, size * 2.6);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.55)';
    ctx.shadowBlur = size * 0.14;
    ctx.shadowOffsetY = size * 0.05;
    ctx.fillStyle = s.accent;
    roundRect(ctx, cx - size / 2, cy - size / 2, size, size, size * 0.05);
    ctx.fill();
    ctx.restore();
    ctx.save();
    roundRect(ctx, cx - size / 2, cy - size / 2, size, size, size * 0.05);
    ctx.clip();
    if (s.art) drawCover(ctx, s.art, cx - size / 2, cy - size / 2, size, size);
    ctx.restore();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = sans(700, Math.round(H * 0.034));
    ctx.fillText(s.title, cx, cy + size / 2 + H * 0.065, size * 1.4);
    ctx.fillStyle = s.soft;
    ctx.font = sans(500, Math.round(H * 0.026));
    ctx.fillText(s.artist, cx, cy + size / 2 + H * 0.105, size * 1.4);

    const i = lineAt(s.lines, t);
    if (i < 0) return;
    const box = { cx: W * 0.69, maxW: W * 0.4, sizes: [0.1, 0.088, 0.076, 0.066, 0.058].map((f) => Math.round(H * f)) }, y = H * 0.5;
    let curH = 0;
    for (const k of [i - 1, i]) {
      if (k < 0) continue;
      const out = easeOut(prog(t, leaveAt(s.lines, k), 0.5));
      if (out < 1) curH = serifLine(ctx, s, k, t, 1 - out, -H * 0.03 * out, 1, y, box);
    }
    if (s.lines[i + 1] && t < leaveAt(s.lines, i)) serifLine(ctx, s, i + 1, -1, 0.32 * easeOut(prog(t, s.lines[i].start, 0.6)), 0, 0.6, y + curH / 2 + H * 0.035 + serifLayout(ctx, s, i + 1, box).h * 0.3, box);
  }

  const LOOKS = { pop: popLook, cover: coverLook };

  // One frame of a look at the screen's size (w × h CSS pixels); everything else matches the video's motion.
  function drawLook(ctx, style, s, t, w, h) {
    W = w;
    H = h;
    try {
      ctx.save();
      LOOKS[style](ctx, s, t, t, onset(s, t));
      ctx.restore();
    } finally {
      W = VW;
      H = VH;
    }
  }

  // Swap in a new plan (Claude's) for the lines from `from` on, so what's already on screen doesn't jump.
  function setPlan(s, plan, from = 0) {
    plan.board.forEach((b, i) => { if (i >= from) s.board[i] = b; });
    s.main = plan.main;
  }

  return { W: VW, H: VH, prepare, draw, drawLook, chorusStart, setPlan, STYLES: Object.keys(STYLES) };
})();

if (typeof module !== 'undefined') module.exports = { Reel };
