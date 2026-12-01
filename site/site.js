// Lyric Shower website: download buttons for the visitor's computer, the live demo in the laptop, and the highlight row.
// Without this script the page still works: both downloads show, and the demo plays Aura.

// ---------- Downloads: the visitor's own system first ----------
const ua = navigator.userAgent;
const touchMac = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1; // iPadOS reports itself as a Mac
const mobile = touchMac || /iPhone|iPad|iPod|Android/i.test(ua);
const mac = !mobile && /Mac/.test(navigator.platform || ua);

document.querySelectorAll('[data-downloads]').forEach((box) => {
  const win = box.querySelector('[data-os="windows"]'), apple = box.querySelector('[data-os="mac"]');
  if (mac) {
    box.prepend(apple);
    apple.classList.replace('light', 'dark');
    win.classList.replace('dark', 'light');
  }
});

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

// ---------- The real app, running in the laptop ----------
const screen = document.querySelector('.screen'), frame = screen.querySelector('iframe');
new ResizeObserver(() => (frame.style.transform = `scale(${screen.clientWidth / 1440})`)).observe(screen);

document.querySelectorAll('.tabs [data-look]').forEach((tab, _, all) => tab.addEventListener('click', () => {
  all.forEach((t) => t.setAttribute('aria-pressed', t === tab));
  frame.src = `/index.html?sample&style=${tab.dataset.look}&art=/build/icon.png`;
}));

// ---------- Highlights: arrow buttons scroll one card ----------
const cards = document.querySelector('.cards');
document.querySelectorAll('[data-scroll]').forEach((b) => b.addEventListener('click', () => {
  const step = cards.querySelector('.card').getBoundingClientRect().width + 20;
  cards.scrollBy({ left: step * +b.dataset.scroll, behavior: 'smooth' });
}));
