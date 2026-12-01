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

// ---------- The story ----------
// p runs 0 → 1 over the story's scroll length. Each element reads its own stretch of it:
//   .00–.09 the opening lifts away · .06–.31 lyrics fly into a laptop that builds itself
//   .29–.47 the laptop plays, with copy and downloads beside it · .45–.56 the camera dives into the screen
//   .56–.96 inside, a ring of windows turns one look at a time · .96–1 it fades, and the page slides over
if (!calm) {
  const story = document.querySelector('.story');
  const q = (s) => story.querySelector(s), qa = (s) => [...story.querySelectorAll(s)];
  const open = q('.c-open'), top = q('.top'), cue = q('.cue'), words = qa('.fly span'), sides = qa('.c-sides .side');
  const device = q('.device'), lid = q('.d-lid'), base = q('.d-base'), mark = q('.d-mark'), dScreen = q('.d-screen'), demo = q('.d-screen iframe');
  const lap = q('.c-laptop'), lapSides = qa('.c-laptop .side');
  const inside = q('.inside'), sunset = q('.sunset'), ring = q('.ring'), wins = qa('.win'), cap = q('.in-cap'), hint = q('.in-hint');
  const N = wins.length, STEP = 360 / N;

  // Where each word starts in the sky (spread on a golden-angle spiral) and where it lands inside the screen.
  const paths = words.map((_, i) => {
    const a = i * 2.39996, r = 0.3 + (i % 3) * 0.07;
    return { sx: Math.cos(a) * r, sy: Math.sin(a) * r * 0.85 - 0.04, ex: ((i % 5) - 2) * 0.05, ey: (Math.floor(i / 5) - 1) * 0.05 - 0.04, z: 0.75 + (i % 4) * 0.22, rot: ((i * 37) % 30) - 15 };
  });

  let start = 0, len = 1, R = 0, zoomTo = 3;
  function measure() {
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
    demo.style.transform = `scale(${sw / 1440})`;
  }

  let shown = -1;
  function caption(i) {
    shown = i;
    const fc = wins[i].querySelector('figcaption');
    cap.querySelector('.n').textContent = `${String(i + 1).padStart(2, '0')} / ${N}`;
    cap.querySelector('b').textContent = fc.querySelector('b').textContent;
    cap.querySelector('.t').textContent = fc.querySelector('span').textContent;
    cap.classList.remove('swap');
    void cap.offsetWidth; // restart the arrival
    cap.classList.add('swap');
  }

  let p = 0, target = 0, raf = 0;
  function render() {
    const seg = (a, b) => clamp01((p - a) / (b - a));
    const vw = innerWidth / 100, vh = innerHeight / 100;

    // 1. The opening lifts away; the corner bits go first.
    const o1 = 1 - seg(0.025, 0.09);
    open.style.opacity = o1;
    open.style.transform = `translateY(${-8 * vh * seg(0, 0.09)}px) scale(${1 - 0.05 * seg(0.025, 0.09)})`;
    open.style.filter = o1 < 1 ? `blur(${(1 - o1) * 10}px)` : '';
    open.style.visibility = o1 <= 0 ? 'hidden' : '';
    top.style.opacity = 1 - seg(0.01, 0.04);
    cue.style.opacity = 1 - seg(0, 0.025);

    // 2. Lyrics drift in from the sky and fly into the screen as the laptop builds itself.
    const wIn = seg(0.06, 0.11), travel = easeInOut(seg(0.08, 0.24)), wOut = seg(0.21, 0.25);
    words.forEach((el, i) => {
      const P = paths[i];
      const x = (P.sx + (P.ex - P.sx) * travel) * innerWidth, y = (P.sy + (P.ey - P.sy) * travel) * innerHeight;
      el.style.opacity = wIn * (1 - wOut);
      el.style.transform = `translate(${x}px, ${y}px) scale(${P.z * (1 - travel) + 0.2 * travel}) rotate(${P.rot * (1 - travel)}deg)`;
    });
    const so = seg(0.22, 0.25) * (1 - seg(0.29, 0.32));
    sides.forEach((el, i) => {
      el.style.opacity = so;
      el.style.transform = `translateX(${(i ? 1 : -1) * (1 - easeOut(seg(0.22, 0.27))) * 4 * vw}px)`;
    });
    const built = easeOut(seg(0.1, 0.27));
    lid.style.transform = `translateY(${(1 - built) * -75 * vh}px) rotateX(${(1 - built) * 42}deg)`;
    base.style.transform = `translateY(${(1 - built) * 65 * vh}px)`;
    mark.style.opacity = seg(0.26, 0.3) * (1 - seg(0.34, 0.365));
    if (p > 0.18 && !demo.src) demo.src = demo.dataset.src; // start the app only when it's about to be seen
    demo.style.opacity = seg(0.37, 0.41);

    // 3. Beside the finished laptop: what it does, and the download.
    const lo = seg(0.33, 0.37) * (1 - seg(0.44, 0.47));
    lapSides.forEach((el, i) => {
      el.style.opacity = lo;
      el.style.transform = `translateX(${(i ? 1 : -1) * (1 - easeOut(seg(0.33, 0.4))) * 3 * vw}px)`;
    });
    lap.classList.toggle('live', lo > 0.5);

    // The camera dives into the screen.
    const dive = easeInOut(seg(0.45, 0.55));
    device.style.opacity = seg(0.12, 0.2) * (1 - seg(0.52, 0.56));
    device.style.transform = `scale(${1 + (zoomTo - 1) * dive})`;

    // 4. Inside: the ring turns one window at a time, pausing on each, while dusk warms to sunset.
    const io = seg(0.5, 0.56) * (1 - seg(0.965, 0.995));
    inside.style.opacity = io;
    inside.classList.toggle('live', io > 0.5);
    sunset.style.opacity = seg(0.58, 0.95);
    const turn = seg(0.58, 0.94) * (N - 1), whole = Math.floor(turn);
    const settled = whole + easeInOut(Math.min(1, (turn - whole) * 1.4)); // linger on each look
    const angle = settled * STEP;
    ring.style.transform = `translateZ(${-R}px) rotateY(${-angle}deg)`;
    wins.forEach((w, i) => {
      const d = Math.abs((((i * STEP - angle) % 360) + 540) % 360 - 180);
      w.style.opacity = d > 95 ? 0 : 1 - (d / 95) * 0.55;
      w.style.filter = d < 2 ? '' : `brightness(${1 - (Math.min(d, 90) / 90) * 0.4})`;
    });
    const front = Math.round(settled) % N;
    if (front !== shown && io > 0) caption(front);
    hint.style.opacity = seg(0.555, 0.58) * (1 - seg(0.6, 0.63));
    cap.style.opacity = seg(0.565, 0.6) * (1 - seg(0.955, 0.985));
  }

  function tick() {
    p += (target - p) * 0.14; // ease toward the scroll position, so the film glides
    if (Math.abs(target - p) < 0.0003) p = target;
    render();
    raf = p === target ? 0 : requestAnimationFrame(tick);
  }
  function onScroll() {
    target = clamp01((scrollY - start) / len);
    if (!raf) raf = requestAnimationFrame(tick);
    html.classList.toggle('scrolled', scrollY > start + 0.04 * len);
    html.classList.toggle('on-paper', scrollY > start + story.offsetHeight - 70);
  }
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', () => { measure(); onScroll(); });
  measure();
  onScroll();
  p = target;
  render();
}
