// Stars: each lyric line traced as a constellation, star by star, on a canvas.
// Everything tied to the lyrics is computed from song time, so seeking and pausing stay correct.
/* exported Stars */
const Stars = (() => {
  let cv, ctx, W = 0, H = 0, dpr = 1, drawn = false;
  let built = null; // the line being traced: { line, nodes, edges }
  let fading = []; // finished lines drifting away: { nodes, edges, at, litT }
  let shooters = [], lastShot = 0, lastT = 0;
  const sky = [];
  let hue = 268, sat = 85;
  const tint = (a, l = 84) => `hsl(${hue} ${sat}% ${l}% / ${a})`;

  const clamp01 = (x) => Math.min(1, Math.max(0, x));
  const lerp = (a, b, f) => a + (b - a) * f;
  const easeOut = (f) => 1 - (1 - f) ** 3;
  const easeBack = (f) => 1 + 2.2 * (f - 1) ** 3 + 1.2 * (f - 1) ** 2;
  const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);

  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), a | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const hash = (s) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0;

  function init(canvas) {
    cv = canvas;
    ctx = cv.getContext('2d');
    for (let i = 0; i < 240; i++) {
      sky.push({ x: Math.random(), y: Math.random(), r: 0.35 + Math.random() ** 3 * 1.5, ph: Math.random() * 6.3, sp: 0.5 + Math.random() * 2 });
    }
  }

  function setColor(h, s) { hue = Math.round(h); sat = Math.round(s); }

  // A wandering path across the screen; the same line always draws the same shape.
  function layout(line) {
    const r = rng(hash(line.text + line.start));
    const n = line.words.length, m = Math.min(W, H);
    const box = { l: W * 0.14, r: W * 0.88, t: H * 0.32, b: H * 0.78 };
    const step = m * (0.16 + 0.05 * r()) * Math.min(1, 8 / n);
    let x = lerp(box.l, box.r, 0.15 + 0.5 * r()), y = lerp(box.t, box.b, 0.2 + 0.6 * r()), ang = r() * Math.PI * 2;
    const nodes = line.words.map((w, i) => {
      if (i) {
        ang += (r() - 0.5) * 2.4;
        const s = step * (0.7 + 0.6 * r());
        x += Math.cos(ang) * s;
        y += Math.sin(ang) * s * 0.8;
        if (x < box.l || x > box.r) { ang = Math.PI - ang; x = Math.min(box.r, Math.max(box.l, x)); }
        if (y < box.t || y > box.b) { ang = -ang; y = Math.min(box.b, Math.max(box.t, y)); }
      }
      return { x, y, w };
    });
    const edges = [];
    nodes.forEach((nd, i) => {
      if (i) edges.push({ a: i - 1, b: i, delay: 0 });
      if (i > 1 && r() < 0.4) { // a few cross-links close the shape, like a real constellation
        const j = Math.floor(r() * (i - 1));
        if (dist(nodes[j], nd) < m * 0.5) edges.push({ a: j, b: i, delay: 0.14 });
      }
    });
    return { line, nodes, edges };
  }

  function sparkle(x, y, r, a) {
    ctx.save();
    ctx.translate(x, y);
    ctx.globalAlpha = a;
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 2.6);
    g.addColorStop(0, tint(0.55, 88));
    g.addColorStop(1, tint(0));
    ctx.fillStyle = g;
    ctx.fillRect(-r * 2.6, -r * 2.6, r * 5.2, r * 5.2);
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.quadraticCurveTo(0, 0, r, 0);
    ctx.quadraticCurveTo(0, 0, 0, r);
    ctx.quadraticCurveTo(0, 0, -r, 0);
    ctx.quadraticCurveTo(0, 0, 0, -r);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.restore();
  }

  // The crosshair on the word being sung, with long light spikes (the star's tail).
  function reticle(x, y, size, spike, a) {
    ctx.save();
    ctx.translate(x, y);
    ctx.globalAlpha = a;
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, size * 3);
    g.addColorStop(0, tint(0.4, 80));
    g.addColorStop(1, tint(0));
    ctx.fillStyle = g;
    ctx.fillRect(-size * 3, -size * 3, size * 6, size * 6);
    for (const [dx, dy, len] of [[1, 0, spike], [-1, 0, spike], [0, 1, spike * 0.8], [0, -1, spike * 0.8]]) {
      const s = ctx.createLinearGradient(0, 0, dx * len, dy * len);
      s.addColorStop(0, 'rgb(255 255 255 / .9)');
      s.addColorStop(1, 'rgb(255 255 255 / 0)');
      ctx.strokeStyle = s;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(dx * size * 0.4, dy * size * 0.4);
      ctx.lineTo(dx * len, dy * len);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = 'rgb(255 255 255 / .92)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, size, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    sparkle(x, y, size * 0.62, a);
  }

  function edge(A, B, p, a) {
    const hx = lerp(A.x, B.x, p), hy = lerp(A.y, B.y, p);
    ctx.strokeStyle = `rgb(255 255 255 / ${0.5 * a})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(A.x, A.y);
    ctx.lineTo(hx, hy);
    ctx.stroke();
    if (p >= 1) return;
    // A comet runs ahead of the line as it is drawn.
    const tx = lerp(A.x, B.x, Math.max(0, p - 0.4)), ty = lerp(A.y, B.y, Math.max(0, p - 0.4));
    const g = ctx.createLinearGradient(tx, ty, hx, hy);
    g.addColorStop(0, tint(0));
    g.addColorStop(1, tint(0.95, 92));
    ctx.strokeStyle = g;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(hx, hy);
    ctx.stroke();
    sparkle(hx, hy, 5, a);
  }

  function label(nd, i, nodes, t, small, big, level, a) {
    const w = nd.w, next = nodes[i + 1];
    const shrink = next ? easeOut(clamp01((t - next.w.start) / 0.32)) : 0;
    const grow = easeBack(clamp01((t - w.start) / 0.3));
    const size = lerp(big * (0.55 + 0.45 * grow), small, shrink);
    ctx.font = `${Math.round(lerp(800, 600, shrink))} ${size}px "Inter Tight", sans-serif`;
    const text = w.text, width = ctx.measureText(text).width;
    const left = lerp(nd.x - width / 2, nd.x + 11, shrink);
    const base = lerp(nd.y + 26 + size * 0.78, nd.y + size * 0.36, shrink);
    ctx.globalAlpha = a * lerp(1, 0.82, shrink) * clamp01(grow * 1.6);

    // Typing: letters light one by one while the word is sung; the newest one blooms.
    const typed = shrink > 0 ? 1 : clamp01(((t - w.start) / Math.max(0.05, w.end - w.start)) * 2);
    const chars = graphemes(text), lit = Math.ceil(typed * chars.length);
    const head = chars.slice(0, lit).join(''), headW = ctx.measureText(head).width;

    ctx.shadowColor = 'rgb(0 0 0 / .5)';
    ctx.shadowBlur = shrink ? 6 : 18;
    ctx.shadowOffsetY = shrink ? 1 : 4;
    ctx.fillStyle = 'rgb(255 255 255 / .18)';
    if (lit < chars.length) ctx.fillText(chars.slice(lit).join(''), left + headW, base);
    ctx.fillStyle = w.kh != null ? `hsl(${w.kh} 95% 80%)` : '#fff'; // colourful keywords
    ctx.fillText(head, left, base);
    if (!shrink && lit) { // soft glow on what has been typed, brightest on the newest letter
      ctx.shadowOffsetY = 0;
      ctx.shadowColor = w.kh != null ? `hsl(${w.kh} 95% 62% / .95)` : tint(0.9, 82);
      ctx.shadowBlur = 16 + level * 26;
      ctx.fillText(head, left, base);
      const bloom = 1 - clamp01((typed * chars.length - (lit - 1)) * 0.6);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha *= 0.55 + 0.45 * bloom;
      ctx.shadowBlur = 30;
      ctx.fillText(chars[lit - 1], left + ctx.measureText(chars.slice(0, lit - 1).join('')).width, base);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.shadowColor = 'transparent';
    ctx.globalAlpha = 1;
  }

  function drawShape(shape, t, a, audio, live) {
    const { nodes, edges } = shape;
    const m = Math.min(W, H), small = Math.max(12, m * 0.016), big = Math.max(34, Math.min(96, m * 0.072));
    const lit = nodes.filter((nd) => nd.w.start <= t);
    for (const e of edges) {
      const p = easeOut(clamp01((t - nodes[e.b].w.start - e.delay) / 0.34));
      if (p > 0) edge(nodes[e.a], nodes[e.b], p, a);
    }
    lit.forEach((nd) => {
      const age = t - nd.w.start;
      sparkle(nd.x, nd.y, 3.2 + (age < 0.5 ? (1 - age / 0.5) * 4 : 0), a * 0.95);
      if (live && age < 0.7) { // a ring bursts out as the star lights
        ctx.strokeStyle = tint(0.6 * (1 - age / 0.7) * a, 88);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(nd.x, nd.y, 6 + easeOut(age / 0.7) * 70, 0, Math.PI * 2);
        ctx.stroke();
      }
    });
    lit.forEach((nd, i) => label(nd, i, nodes, live ? t : Infinity, small, big, audio.level, a));
    if (!live || !lit.length) return;

    const cur = lit.length - 1, to = nodes[cur], from = nodes[Math.max(0, cur - 1)];
    const age = t - to.w.start, f = easeOut(clamp01(age / 0.3));
    const spike = 60 + audio.level * 120 + Math.max(0, 1 - age / 0.5) * 160 + audio.kick * 70;
    reticle(lerp(from.x, to.x, f), lerp(from.y, to.y, f), 15 + audio.kick * 4, spike, a * (cur ? 1 : clamp01(age / 0.25)));
  }

  function drawSky(now, audio) {
    const time = now / 1000;
    for (const s of sky) {
      const tw = 0.5 + 0.5 * Math.sin(time * s.sp + s.ph);
      ctx.globalAlpha = Math.min(1, (0.12 + 0.5 * tw) * (0.75 + audio.level * 0.9));
      ctx.fillStyle = s.r > 1 ? tint(1, 92) : '#fff';
      ctx.beginPath();
      ctx.arc(s.x * W, s.y * H, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // Shooting stars: on a strong beat, or now and then when it is quiet.
    if ((audio.fired && now - lastShot > 1600) || now - lastShot > 9000) {
      lastShot = now;
      const fromLeft = Math.random() < 0.5;
      shooters.push({ x: W * (fromLeft ? 0.1 + Math.random() * 0.4 : 0.5 + Math.random() * 0.4), y: H * Math.random() * 0.35, vx: (fromLeft ? 1 : -1) * W * 0.55, vy: H * 0.32, born: now });
    }
    shooters = shooters.filter((s) => now - s.born < 1000);
    for (const s of shooters) {
      const age = (now - s.born) / 1000, x = s.x + s.vx * age, y = s.y + s.vy * age;
      const len = 0.28, g = ctx.createLinearGradient(x - s.vx * len, y - s.vy * len, x, y);
      g.addColorStop(0, tint(0));
      g.addColorStop(1, `rgb(255 255 255 / ${0.9 * (1 - age)})`);
      ctx.strokeStyle = g;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x - s.vx * len, y - s.vy * len);
      ctx.lineTo(x, y);
      ctx.stroke();
    }
  }

  function frame(t, lines, active, audio, now) {
    const d = devicePixelRatio || 1;
    if (innerWidth !== W || innerHeight !== H || d !== dpr) {
      W = innerWidth; H = innerHeight; dpr = d;
      cv.width = W * d; cv.height = H * d;
      if (built) built = layout(built.line);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    drawn = true;
    drawSky(now, audio);

    const line = active >= 0 ? lines[active] : null;
    if (built && built.line !== line) {
      fading.push({ ...built, at: now, litT: lastT });
      built = null;
    }
    if (line && !built) built = layout(line);
    lastT = t;

    fading = fading.filter((s) => now - s.at < 1300);
    for (const s of fading) {
      const f = (now - s.at) / 1300;
      ctx.save();
      ctx.translate(0, -30 * easeOut(f));
      drawShape(s, s.litT, (1 - f) ** 2, audio, false);
      ctx.restore();
    }
    if (built) drawShape(built, t, 1, audio, true);
  }

  function clear() {
    if (!drawn) return;
    ctx.clearRect(0, 0, cv.width, cv.height);
    drawn = false;
    built = null;
    fading = [];
  }

  return { init, setColor, frame, clear };
})();
