// Lyric Shower website.
// - The story at the top: a pinned stage that plays as you scroll (skipped for reduced motion; without this
//   script the page lies flat and still works).
// - Picking a computer, download buttons in the visitor's order, the live demo, the highlights row, the menu,
//   and sections arriving as they come into view.
const html = document.documentElement;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
if (!calm) html.classList.add('cine');

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const easeOut = (x) => 1 - (1 - x) ** 3;
const easeInOut = (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);

// ---------- Which computer ----------
const ua = navigator.userAgent;
const touchMac = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1; // iPadOS reports itself as a Mac
const mobile = touchMac || /iPhone|iPad|iPod|Android/i.test(ua);
const guess = mobile ? null : /Mac/.test(navigator.platform || ua) ? 'mac' : 'windows';

// Every pair of download buttons puts this system first and makes it the strong one.
function order(os) {
  document.querySelectorAll('.mac-install').forEach((e) => (e.hidden = os !== 'mac')); // the Terminal route is Mac only
  document.querySelectorAll('[data-downloads]').forEach((box) => {
    const first = box.querySelector(`[data-os="${os}"]`), other = box.querySelector(`[data-os="${os === 'mac' ? 'windows' : 'mac'}"]`);
    box.prepend(first);
    if (first.classList.contains('btn')) {
      first.classList.replace('light', 'dark');
      other.classList.replace('dark', 'light');
    } else {
      first.classList.add('solid');
      other.classList.remove('solid');
    }
  });
}

// The opening asks which computer; the answer shapes the words and buttons.
function pick(os) {
  html.dataset.os = os || '';
  document.querySelectorAll('[data-for-all]').forEach((e) => (e.hidden = !!os));
  document.querySelectorAll('[data-for-mac]').forEach((e) => (e.hidden = os !== 'mac'));
  document.querySelectorAll('[data-for-windows]').forEach((e) => (e.hidden = os !== 'windows'));
  document.querySelector('.pick').hidden = !!os;
  document.querySelector('.picked').hidden = !os;
  const link = document.querySelector('[data-picked-link]');
  if (os) {
    link.href = `/download/${os}`;
    link.textContent = `Download for ${os === 'mac' ? 'Mac' : 'Windows'}`;
  }
  order(os || guess || 'windows');
  try { os ? localStorage.setItem('lyric-shower-os', os) : localStorage.removeItem('lyric-shower-os'); } catch {}
}
document.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => pick(b.dataset.pick)));
document.querySelector('[data-unpick]').addEventListener('click', () => pick(null));
let saved = null;
try { saved = localStorage.getItem('lyric-shower-os'); } catch {}
if (saved === 'mac' || saved === 'windows') pick(saved);
else if (guess) order(guess);

// Phones and tablets can't run it, so explain the second-screen route, and offer to send the page to a computer.
if (mobile) {
  const note = document.querySelector('.mobile-note');
  note.hidden = false;
  const share = note.querySelector('.share');
  if (navigator.share) {
    share.hidden = false;
    share.addEventListener('click', () => navigator.share({ title: 'Lyric Shower', text: 'Lyrics that light up, word by word. Free for Windows and Mac.', url: location.origin }).catch(() => {}));
  }
}

// ---------- The real app, running in the laptop further down ----------
const screen = document.querySelector('.laptop .screen'), frame = screen.querySelector('iframe');
new ResizeObserver(() => (frame.style.transform = `scale(${screen.clientWidth / 1440})`)).observe(screen);
document.querySelectorAll('.tabs [data-look]').forEach((tab, _, all) => tab.addEventListener('click', () => {
  all.forEach((t) => t.setAttribute('aria-pressed', t === tab));
  frame.src = `/index.html?style=${tab.dataset.look}&art=/build/icon.png`;
}));
// The app shares this page's thread, so it holds still while the page scrolls or it's off screen,
// and plays on from the same spot once the page is still and it's in view.
let demoSeen = false, scrolling = false, settle = 0;
const hold = () => frame.contentWindow?.postMessage({ hold: !demoSeen || scrolling }, location.origin);
frame.addEventListener('load', hold);
new IntersectionObserver(([e]) => { demoSeen = e.isIntersecting; hold(); }).observe(screen);
addEventListener('scroll', () => {
  if (!scrolling) { scrolling = true; hold(); }
  clearTimeout(settle);
  settle = setTimeout(() => { scrolling = false; hold(); }, 180);
}, { passive: true });

// ---------- Highlights: arrow buttons scroll one card ----------
const cards = document.querySelector('.cards');
document.querySelectorAll('[data-scroll]').forEach((b) => b.addEventListener('click', () => {
  const step = cards.querySelector('.card').getBoundingClientRect().width + 20;
  cards.scrollBy({ left: step * +b.dataset.scroll, behavior: 'smooth' });
}));

// ---------- Menu ----------
const menu = document.querySelector('.menu'), menuBtn = menu.querySelector('.menu-btn');
const setMenu = (open) => { menu.classList.toggle('open', open); menuBtn.setAttribute('aria-expanded', open); };
menuBtn.addEventListener('click', () => setMenu(!menu.classList.contains('open')));
menu.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => setMenu(false)));
document.addEventListener('click', (e) => !menu.contains(e.target) && setMenu(false));
document.addEventListener('keydown', (e) => e.key === 'Escape' && setMenu(false));

// ---------- Sections arrive as they come into view ----------
if (!calm) {
  const io = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
  }), { rootMargin: '0px 0px -12% 0px' });
  document.querySelectorAll('[data-io]').forEach((s) => io.observe(s));
}

// ---------- A trail of stars behind the pointer ----------
// Mouse and trackpad only, and not for reduced motion. One canvas over the page, drawn only while stars are
// alive; each star is a sparkle drawn once per colour, then stamped, so a frame is a few cheap image copies.
if (!calm && matchMedia('(hover: hover) and (pointer: fine)').matches) {
  const cv = document.createElement('canvas');
  cv.className = 'trail';
  cv.setAttribute('aria-hidden', 'true');
  document.body.append(cv);
  const ctx = cv.getContext('2d');

  const sparkle = ([r, g, b], glow) => {
    const c = document.createElement('canvas'), x = c.getContext('2d');
    c.width = c.height = 64;
    const halo = x.createRadialGradient(32, 32, 0, 32, 32, 30);
    halo.addColorStop(0, `rgb(${r} ${g} ${b} / ${glow})`);
    halo.addColorStop(1, `rgb(${r} ${g} ${b} / 0)`);
    x.fillStyle = halo;
    x.fillRect(0, 0, 64, 64);
    x.fillStyle = `rgb(${r} ${g} ${b})`; // four points curving in to the middle
    x.beginPath();
    x.moveTo(32, 4);
    x.quadraticCurveTo(35, 29, 60, 32);
    x.quadraticCurveTo(35, 35, 32, 60);
    x.quadraticCurveTo(29, 35, 4, 32);
    x.quadraticCurveTo(29, 29, 32, 4);
    x.fill();
    x.fillStyle = '#fff';
    x.beginPath();
    x.arc(32, 32, 2.6, 0, Math.PI * 2);
    x.fill();
    return c;
  };
  // Bright on the night sky; deeper so they still read on the light page further down.
  const night = [[255, 255, 255], [255, 159, 214], [143, 212, 255], [255, 211, 110]].map((c) => sparkle(c, 0.5));
  const day = [[123, 92, 255], [224, 85, 159], [58, 155, 224], [230, 160, 40]].map((c) => sparkle(c, 0.28));

  let stars = [], raf = 0, last = 0, lx = null, ly = 0, W = 0, H = 0, dpr = 1;
  const fit = () => {
    dpr = Math.min(2, devicePixelRatio || 1);
    W = innerWidth;
    H = innerHeight;
    cv.width = W * dpr;
    cv.height = H * dpr;
  };
  fit();
  addEventListener('resize', fit);

  function spawn(x, y) {
    if (stars.length > 140) stars.shift();
    const set = html.classList.contains('on-paper') ? day : night;
    stars.push({
      x, y, t: 0, life: 0.55 + Math.random() * 0.5,
      vx: (Math.random() - 0.5) * 40, vy: 15 + Math.random() * 45, // a little scatter, then a slow fall
      rot: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 3,
      size: 7 + Math.random() * 10, img: set[(Math.random() * set.length) | 0],
    });
  }

  function draw(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    stars = stars.filter((s) => (s.t += dt) < s.life);
    for (const s of stars) {
      const k = s.t / s.life;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vx *= 0.96;
      s.rot += s.vr * dt;
      const r = s.size * (1 - k * 0.7), cos = Math.cos(s.rot) * dpr, sin = Math.sin(s.rot) * dpr;
      ctx.globalAlpha = (1 - k) * (0.7 + 0.3 * Math.sin(s.t * 28 + s.rot * 5)); // fades, twinkling
      ctx.setTransform(cos, sin, -sin, cos, s.x * dpr, s.y * dpr);
      ctx.drawImage(s.img, -r, -r, r * 2, r * 2);
    }
    raf = stars.length ? requestAnimationFrame(draw) : 0;
  }

  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const x = e.clientX, y = e.clientY;
    if (lx === null) { lx = x; ly = y; return; }
    const n = Math.min(4, Math.floor(Math.hypot(x - lx, y - ly) / 12)); // one star every 12px travelled
    if (!n) return;
    for (let i = 1; i <= n; i++) spawn(lx + ((x - lx) * i) / n, ly + ((y - ly) * i) / n);
    lx = x;
    ly = y;
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(draw); }
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => (lx = null));
}

// ---------- The story ----------
// p runs 0 → 1 over the story's scroll length. Each element reads its own stretch of it:
//   .00–.09 the opening lifts away · .06–.27 lyrics fly into a laptop that builds itself
//   .26–.47 the laptop shows the app, with copy and downloads beside it · .45–.56 the camera dives into the screen
//   .56–.96 inside, a ring of windows turns one look at a time · .96–1 it fades, and the page slides over
// Only transform and opacity change per frame, so the browser moves finished layers instead of repainting.
if (!calm) {
  const story = document.querySelector('.story');
  const q = (s) => story.querySelector(s), qa = (s) => [...story.querySelectorAll(s)];
  const open = q('.c-open'), top = q('.top'), cue = q('.cue'), words = qa('.fly span'), sides = qa('.c-sides .side');
  const device = q('.device'), lid = q('.d-lid'), base = q('.d-base'), mark = q('.d-mark'), dScreen = q('.d-screen'), shot = q('.d-screen img');
  const lap = q('.c-laptop'), lapSides = qa('.c-laptop .side');
  const inside = q('.inside'), sunset = q('.sunset'), ring = q('.ring'), wins = qa('.win'), cap = q('.in-cap'), hint = q('.in-hint');
  const N = wins.length, STEP = 360 / N;

  // Writes a style only when it changes, so the parts of the story at rest cost nothing each frame.
  const memo = new Map();
  const put = (el, prop, v) => {
    let m = memo.get(el);
    if (!m) memo.set(el, (m = {}));
    if (m[prop] !== v) el.style[prop] = m[prop] = v;
  };
  const r1 = (x) => Math.round(x * 10) / 10, r3 = (x) => Math.round(x * 1000) / 1000;

  // Where each word starts in the sky (spread on a golden-angle spiral) and where it lands inside the screen.
  const paths = words.map((_, i) => {
    const a = i * 2.39996, r = 0.3 + (i % 3) * 0.07;
    return { sx: Math.cos(a) * r, sy: Math.sin(a) * r * 0.85 - 0.04, ex: ((i % 5) - 2) * 0.05, ey: (Math.floor(i / 5) - 1) * 0.05 - 0.04, z: 0.75 + (i % 4) * 0.22, rot: ((i * 37) % 30) - 15 };
  });

  let start = 0, len = 1, R = 0, zoomTo = 3, vw0 = 0, vh0 = 0;
  function measure() {
    vw0 = innerWidth;
    vh0 = innerHeight;
    start = story.offsetTop;
    len = Math.max(1, story.offsetHeight - innerHeight);
    const ww = Math.min(innerWidth * (innerWidth < 760 ? 0.78 : 0.5), innerHeight * 0.9, 760);
    R = (ww / 2 / Math.tan(Math.PI / N)) * 1.08;
    story.style.setProperty('--ww', `${ww}px`);
    wins.forEach((w, i) => (w.style.transform = `rotateY(${i * STEP}deg) translateZ(${R}px)`));
    // Zoom until the laptop screen fills the window, around the screen's centre.
    const sw = dScreen.offsetWidth, sh = dScreen.offsetHeight;
    zoomTo = Math.max(innerWidth / sw, innerHeight / sh) * 1.12;
    const cy = lid.offsetTop + dScreen.offsetTop + sh / 2;
    device.style.transformOrigin = `50% ${(cy / device.offsetHeight) * 100}%`;
    memo.clear();
  }

  let shown = -1;
  function caption(i) {
    shown = i;
    const fc = wins[i].querySelector('figcaption');
    cap.querySelector('.n').textContent = `${String(i + 1).padStart(2, '0')} / ${N}`;
    cap.querySelector('b').textContent = fc.querySelector('b').textContent;
    cap.querySelector('.t').textContent = fc.querySelector('span').textContent;
    // Rises in from just below; the end state is whatever the scroll has set.
    cap.animate([{ opacity: 0, translate: '-50% 14px', filter: 'blur(6px)', offset: 0 }], { duration: 700, easing: 'cubic-bezier(.16, 1, .3, 1)' });
  }

  let p = 0, target = 0, raf = 0, then = 0;
  function render() {
    const seg = (a, b) => clamp01((p - a) / (b - a));
    const vw = innerWidth / 100, vh = innerHeight / 100;

    // 1. The opening lifts away; the corner bits go first.
    const o1 = 1 - seg(0.025, 0.09);
    put(open, 'opacity', r3(o1));
    put(open, 'transform', `translateY(${r1(-8 * vh * seg(0, 0.09))}px) scale(${r3(1 - 0.05 * seg(0.025, 0.09))})`);
    put(open, 'visibility', o1 <= 0 ? 'hidden' : '');
    put(top, 'opacity', r3(1 - seg(0.01, 0.04)));
    put(cue, 'opacity', r3(1 - seg(0, 0.025)));

    // 2. Lyrics drift in from the sky and fly into the screen as the laptop builds itself.
    const wIn = seg(0.06, 0.11), travel = easeInOut(seg(0.08, 0.24)), wOut = seg(0.21, 0.25);
    words.forEach((el, i) => {
      const P = paths[i];
      const x = (P.sx + (P.ex - P.sx) * travel) * innerWidth, y = (P.sy + (P.ey - P.sy) * travel) * innerHeight;
      put(el, 'opacity', r3(wIn * (1 - wOut)));
      put(el, 'transform', `translate(${r1(x)}px, ${r1(y)}px) scale(${r3(P.z * (1 - travel) + 0.2 * travel)}) rotate(${r1(P.rot * (1 - travel))}deg)`);
    });
    const so = seg(0.22, 0.25) * (1 - seg(0.29, 0.32));
    sides.forEach((el, i) => {
      put(el, 'opacity', r3(so));
      put(el, 'transform', `translateX(${r1((i ? 1 : -1) * (1 - easeOut(seg(0.22, 0.27))) * 4 * vw)}px)`);
    });
    const built = easeOut(seg(0.1, 0.27));
    put(lid, 'transform', `translateY(${r1((1 - built) * -75 * vh)}px) rotateX(${r1((1 - built) * 42)}deg)`);
    put(base, 'transform', `translateY(${r1((1 - built) * 65 * vh)}px)`);
    put(mark, 'opacity', r3(seg(0.26, 0.3) * (1 - seg(0.34, 0.365))));
    put(shot, 'opacity', r3(seg(0.37, 0.41)));

    // 3. Beside the finished laptop: what it does, and the download.
    const lo = seg(0.33, 0.37) * (1 - seg(0.44, 0.47));
    lapSides.forEach((el, i) => {
      put(el, 'opacity', r3(lo));
      put(el, 'transform', `translateX(${r1((i ? 1 : -1) * (1 - easeOut(seg(0.33, 0.4))) * 3 * vw)}px)`);
    });
    lap.classList.toggle('live', lo > 0.5);

    // The camera dives into the screen.
    const dive = easeInOut(seg(0.45, 0.55));
    put(device, 'opacity', r3(seg(0.12, 0.2) * (1 - seg(0.52, 0.56))));
    put(device, 'transform', `scale(${r3(1 + (zoomTo - 1) * dive)})`);

    // 4. Inside: the ring turns one window at a time, pausing on each, while dusk warms to sunset.
    const io = seg(0.5, 0.56) * (1 - seg(0.965, 0.995));
    put(inside, 'opacity', r3(io));
    inside.classList.toggle('live', io > 0.5);
    put(sunset, 'opacity', r3(seg(0.58, 0.95)));
    const turn = seg(0.58, 0.94) * (N - 1), whole = Math.floor(turn);
    const settled = whole + easeInOut(Math.min(1, (turn - whole) * 1.4)); // linger on each look
    const angle = settled * STEP;
    put(ring, 'transform', `translateZ(${r1(-R)}px) rotateY(${r3(-angle)}deg)`);
    wins.forEach((w, i) => {
      const d = Math.abs((((i * STEP - angle) % 360) + 540) % 360 - 180);
      put(w, 'opacity', d > 95 ? 0 : r3(1 - (d / 95) * 0.6));
    });
    const front = Math.round(settled) % N;
    if (front !== shown && io > 0) caption(front);
    put(hint, 'opacity', r3(seg(0.555, 0.58) * (1 - seg(0.6, 0.63))));
    put(cap, 'opacity', r3(seg(0.565, 0.6) * (1 - seg(0.955, 0.985))));
  }

  function tick(now) {
    const dt = then ? Math.min(0.05, (now - then) / 1000) : 1 / 60;
    then = now;
    // Glide toward the scroll position. Time-based, so it feels the same on a 60 Hz or a 144 Hz screen.
    p += (target - p) * (1 - Math.exp(-dt / 0.09));
    if (Math.abs(target - p) < 0.0002) p = target;
    render();
    if (p === target) raf = then = 0;
    else raf = requestAnimationFrame(tick);
  }
  function onScroll() {
    target = clamp01((scrollY - start) / len);
    if (!raf) raf = requestAnimationFrame(tick);
    html.classList.toggle('scrolled', scrollY > start + 0.04 * len);
    html.classList.toggle('on-paper', scrollY > start + story.offsetHeight - 70);
  }
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', () => {
    // A phone's toolbar changes the height as you scroll; measuring again for that would make the story jump.
    if (innerWidth === vw0 && Math.abs(innerHeight - vh0) < 160) return;
    measure();
    onScroll();
  });
  measure();
  onScroll();
  p = target;
  render();
}

// The Mac install command: Copy puts it on the clipboard (or selects it, where the clipboard isn't allowed).
document.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
  const code = b.previousElementSibling;
  try { await navigator.clipboard.writeText(code.textContent); b.textContent = 'Copied'; }
  catch { getSelection().selectAllChildren(code); b.textContent = 'Press ⌘C'; }
  setTimeout(() => (b.textContent = 'Copy'), 1800);
}));
