// Lyric Shower settings window, in the manner of macOS System Settings.
// Pages are described once (PAGES) and drawn from that; each row type has one builder. Every control reads and
// writes the app's settings through settingsBridge, and the window redraws itself when the language changes.
const bridge = window.settingsBridge || previewBridge();
const $ = (s, r = document) => r.querySelector(s);
const t = (key, vars) => I18N.t(S.ui, key, vars);

const LOOKS = ['aura', 'lens', 'kinetic', 'constellation', 'messages', 'karaoke', 'captions', 'typewriter', 'pop', 'cover'];
const LOOK_NAMES = { aura: 'Aura', lens: 'Lens', kinetic: 'Kinetic', constellation: 'Stars', messages: 'Messages', karaoke: 'Karaoke', captions: 'Captions', typewriter: 'Terminal', pop: 'Pop', cover: 'Cover' };
const LOOK_PICS = { constellation: 'stars', typewriter: 'terminal' }; // screenshots made for the website
const CLOCKS = ['bold', 'thin', 'serif', 'stacked', 'outline', 'neon', 'glass', 'liquid', 'flip', 'dots', 'analog', 'blood'];
const COLOURS = ['auto', 'white', 'album', 'gradient', 'rainbow', 'red', 'amber', 'mint', 'sky', 'pink', 'lilac'];

const ICONS = {
  lyrics: '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  background: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 16.5 5-5 4 4 3-3 5 5"/><circle cx="15.5" cy="9.5" r="1.4"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  window: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M9 20h6M12 16v4"/>',
  language: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.4 3.6 5.2 3.6 8.5s-1.2 6.1-3.6 8.5c-2.4-2.4-3.6-5.2-3.6-8.5S9.6 5.9 12 3.5z"/>',
  sharing: '<circle cx="12" cy="12" r="1.8"/><path d="M8.2 8.2a5.4 5.4 0 0 0 0 7.6M15.8 8.2a5.4 5.4 0 0 1 0 7.6M5.4 5.4a9.3 9.3 0 0 0 0 13.2M18.6 5.4a9.3 9.3 0 0 1 0 13.2"/>',
  about: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.8v.1"/>',
};
const CHECK = '<svg class="check" viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7"/></svg>';

const PAGES = [
  { id: 'lyrics', title: 'p_lyrics', color: '#ff375f', sections: [
    { label: 'look', rows: [{ type: 'looks' }] },
    { rows: [{ type: 'toggle', key: 'colorWords', title: 'colorWords', sub: 'colorWordsSub' }] },
    { rows: [{ type: 'timing', title: 'timing', sub: 'timingSub', kbd: 'Left Right' }] },
  ] },
  { id: 'background', title: 'p_background', color: '#0a84ff', sections: [
    { rows: ['art', 'black', 'clear'].map((v) => ({ type: 'radio', key: 'bg', val: v, title: `bg_${v}`, sub: `bgSub_${v}` })) },
    { rows: [{ type: 'toggle', key: 'glow', title: 'glow', sub: 'glowSub', kbd: 'G' }] },
  ] },
  { id: 'clock', title: 'p_clock', color: '#ff9f0a', sections: [
    { rows: [{ type: 'toggle', key: 'chrome', title: 'chrome', sub: 'chromeSub' }] },
    { rows: [
      { type: 'popup', key: 'clock', title: 'clockStyle', options: CLOCKS.map((v) => [v, `c_${v}`]) },
      { type: 'swatches', key: 'clockColor', title: 'clockColor', options: COLOURS },
    ] },
  ] },
  { id: 'window', title: 'p_window', color: '#5e5ce6', sections: [
    { rows: [
      { type: 'toggle', key: 'visible', title: 'visible', sub: 'visibleSub', kbd: 'L' },
      { type: 'toggle', key: 'fullscreen', title: 'fullscreen', sub: 'fullscreenSub', kbd: 'F' },
      { type: 'toggle', key: 'float', title: 'float', sub: 'floatSub' },
    ] },
  ] },
  { id: 'language', title: 'p_language', color: '#32ade6', sections: [
    { note: 'langNote', rows: [
      { type: 'radio', key: 'lang', val: 'auto', title: 'langAuto', sub: 'langAutoSub' },
      ...Object.keys(I18N.LANGS).map((v) => ({ type: 'radio', key: 'lang', val: v, name: I18N.LANGS[v] })),
    ] },
  ] },
  { id: 'sharing', title: 'p_sharing', color: '#30d158', sections: [
    { rows: [
      { type: 'action', act: 'studio', title: 'video', sub: 'videoSub', kbd: 'V' },
      { type: 'action', act: 'share', title: 'shareOpen', sub: 'shareOpenSub' },
      { type: 'toggle', key: 'share', title: 'shareOn', sub: 'shareOnSub' },
    ] },
  ] },
  { id: 'about', title: 'p_about', color: '#8e8e93', sections: [
    { rows: [{ type: 'about' }] },
    { rows: [
      { type: 'action', act: 'website', title: 'website', subText: 'lyric-shower.vercel.app' },
      { type: 'info', title: 'lyricsSource' },
      { type: 'action', act: 'quit', title: 'quit', danger: true },
    ] },
  ] },
];

let S = {}; // the app's settings, plus ui (language), locale, version and platform
let current = 'lyrics';
try { current = localStorage.getItem('settings-page') || current; } catch {}

// ---------- Building ----------
function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'html') e.innerHTML = v;
    else if (k === 'on') Object.entries(v).forEach(([ev, fn]) => e.addEventListener(ev, fn));
    else if (k in e && typeof v !== 'string') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat().filter((k) => k != null && k !== false));
  return e;
}
const badge = (p, big) => {
  const b = h('span', { class: big ? 'badge big' : 'badge', 'aria-hidden': 'true', html: `<svg viewBox="0 0 24 24">${ICONS[p.id]}</svg>` });
  b.style.setProperty('--c', p.color);
  return b;
};
const kbdText = (k) => (k ? (S.platform === 'darwin' ? '⌃⌥' : 'Ctrl+Alt+') + k.split(' ').map((x) => ({ Left: '←', Right: '→' }[x] || x)).join(' / ') : '');
// Both the current language and English, so a search in either finds the row.
const words = (...keys) => keys.filter(Boolean).map((k) => `${t(k)} ${I18N.t('en', k)}`).join(' ').toLowerCase();
const set = (patch) => bridge.set(patch);

const texts = (row, id) => h('span', { class: 'text' },
  h('span', { class: 'title', id }, row.name || t(row.title)),
  row.sub || row.subText ? h('span', { class: 'sub' }, row.subText || t(row.sub, { lang: I18N.LANGS[I18N.resolve('auto', S.locale)] })) : null);

let uid = 0;
const ROWS = {
  toggle(row) {
    const id = `r${uid++}`;
    const sw = h('button', { class: 'switch', role: 'switch', 'aria-labelledby': id, 'data-key': row.key });
    const flip = () => (row.key === 'share' ? bridge.act(S.share ? 'share-off' : 'share') : set({ [row.key]: !S[row.key] }));
    sw.addEventListener('click', (e) => { e.stopPropagation(); flip(); });
    return h('div', { class: 'row clickable', 'data-search': words(row.title, row.sub), on: { click: flip } },
      texts(row, id), row.kbd ? h('kbd', {}, kbdText(row.kbd)) : null, sw);
  },
  radio(row) {
    return h('button', { class: 'row clickable', role: 'radio', 'data-key': row.key, 'data-val': row.val, lang: row.name ? row.val : null,
      'data-search': row.name ? `${row.name} ${row.val}`.toLowerCase() : words(row.title, row.sub),
      on: { click: () => set({ [row.key]: row.val }) } }, texts(row), h('span', { html: CHECK }));
  },
  popup(row) {
    const id = `r${uid++}`;
    const sel = h('select', { class: 'popup', 'aria-labelledby': id, 'data-key': row.key, on: { change: (e) => set({ [row.key]: e.target.value }) } },
      row.options.map(([v, k]) => h('option', { value: v }, t(k))));
    return h('div', { class: 'row', 'data-search': words(row.title, ...row.options.map(([, k]) => k)) }, texts(row, id), sel);
  },
  swatches(row) {
    const id = `r${uid++}`;
    return h('div', { class: 'row', 'data-search': words(row.title, ...row.options.map((v) => `k_${v}`)) }, texts(row, id),
      h('div', { class: 'swatches', role: 'radiogroup', 'aria-labelledby': id },
        row.options.map((v) => h('button', { class: 'swatch', role: 'radio', 'data-key': row.key, 'data-val': v, 'aria-label': t(`k_${v}`), title: t(`k_${v}`),
          on: { click: () => set({ [row.key]: v }) } }))));
  },
  timing(row) {
    const nudge = (d) => set({ offset: Math.round((S.offset + d) * 100) / 100 });
    return h('div', { class: 'row', 'data-search': words(row.title, row.sub, 'earlier', 'later') }, texts(row),
      h('kbd', {}, kbdText(row.kbd)),
      h('button', { class: 'btn', 'data-reset': true, on: { click: () => set({ offset: 0 }) } }, t('reset')),
      h('div', { class: 'stepper' },
        h('button', { 'aria-label': t('earlier'), title: t('earlier'), on: { click: () => nudge(-0.25) } }, '−'),
        h('output', { 'data-offset': true }),
        h('button', { 'aria-label': t('later'), title: t('later'), on: { click: () => nudge(0.25) } }, '+')));
  },
  looks() {
    // Arrow keys move through the grid and pick as they go, like any radio group; only the chosen look is a Tab stop.
    const step = (e) => {
      const d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 5, ArrowUp: -5 }[e.key];
      if (!d) return;
      e.preventDefault();
      const n = (LOOKS.indexOf(S.style) + d + LOOKS.length) % LOOKS.length;
      set({ style: LOOKS[n] });
      e.currentTarget.children[n].focus();
    };
    const grid = h('div', { class: 'looks', role: 'radiogroup', 'aria-label': t('look'), on: { keydown: step } },
      LOOKS.map((v) => h('button', { class: 'tile', role: 'radio', 'data-key': 'style', 'data-val': v,
        'data-search': `${LOOK_NAMES[v]} ${words(`d_${v}`)}`.toLowerCase(), on: { click: () => set({ style: v }) } },
        h('img', { src: `site/img/looks/${LOOK_PICS[v] || v}.webp`, alt: '', loading: 'lazy', draggable: 'false' }),
        h('span', {}, LOOK_NAMES[v]))));
    return h('div', { class: 'row-looks', 'data-search': '' }, grid, h('p', { class: 'look-desc', 'aria-live': 'polite' }));
  },
  action(row) {
    // A destructive action is just its red label, the whole row the button; others get an Open button.
    if (row.danger) return h('button', { class: 'row clickable', 'data-search': words(row.title), on: { click: () => bridge.act(row.act) } },
      h('span', { class: 'text' }, h('span', { class: 'title danger' }, t(row.title))));
    return h('div', { class: 'row clickable', 'data-search': words(row.title, row.sub) + (row.subText || ''), on: { click: () => bridge.act(row.act) } },
      texts(row), row.kbd ? h('kbd', {}, kbdText(row.kbd)) : null,
      h('button', { class: 'btn', on: { click: (e) => { e.stopPropagation(); bridge.act(row.act); } } }, t('open')));
  },
  info(row) {
    return h('div', { class: 'row', 'data-search': words(row.title) }, h('span', { class: 'text' }, h('span', { class: 'sub' }, t(row.title))));
  },
  about() {
    return h('div', { class: 'about', 'data-search': words('tagline', 'madeBy', 'version') },
      h('span', { class: 'mark', 'aria-hidden': 'true' }), h('b', {}, 'Lyric Shower'),
      h('span', {}, t('version', { v: S.version })), h('span', {}, t('tagline')), h('span', {}, t('madeBy')));
  },
};

function build() {
  document.documentElement.lang = S.ui;
  document.title = t('settings');
  I18N.apply(document, S.ui);
  $('.search input').placeholder = t('search');
  const nav = $('.pages'), scroll = $('.scroll');
  nav.replaceChildren(...PAGES.map((p) => h('button', { class: 'page-tab', role: 'tab', id: `tab-${p.id}`, 'aria-controls': `page-${p.id}`, 'data-page': p.id,
    on: { click: () => show(p.id) } }, badge(p), h('span', {}, t(p.title)))));
  // The Mac's lyrics are a window: it has no full screen, no edge glow and no see-through background.
  const shown = (r) => !(S.windowed && (r.key === 'fullscreen' || r.key === 'glow' || (r.key === 'bg' && r.val === 'clear')));
  scroll.replaceChildren(...PAGES.map((p) => h('section', { class: 'page', role: 'tabpanel', id: `page-${p.id}`, 'aria-labelledby': `tab-${p.id}`, 'data-page': p.id, 'data-title': words(p.title) },
    h('header', { class: 'page-head' }, badge(p, true), h('h1', {}, t(p.title))),
    p.sections.map((s) => ({ ...s, rows: s.rows.filter(shown) })).filter((s) => s.rows.length).map((s) => h('div', { class: 'section' },
      s.label ? h('p', { class: 'section-label' }, t(s.label)) : null,
      h('div', { class: 'group' }, s.rows.map((r) => ROWS[r.type](r))),
      s.note ? h('p', { class: 'section-note' }, t(s.note)) : null)))),
  h('p', { class: 'empty', hidden: true }));
  sync();
  search();
}

// Reflects the settings in every control, without rebuilding (so focus stays put).
function sync() {
  document.querySelectorAll('[data-key]').forEach((e) => {
    const v = S[e.dataset.key];
    if (e.tagName === 'SELECT') e.value = v;
    else if (e.classList.contains('switch')) e.setAttribute('aria-checked', !!v);
    else e.setAttribute('aria-checked', v === e.dataset.val);
  });
  document.querySelectorAll('[data-offset]').forEach((o) => (o.value = `${S.offset > 0 ? '+' : ''}${(S.offset || 0).toFixed(2)} s`));
  document.querySelectorAll('[data-reset]').forEach((b) => (b.hidden = !S.offset)); // nothing to reset at zero
  document.querySelectorAll('.look-desc').forEach((d) => (d.textContent = t(`d_${S.style}`)));
  document.querySelectorAll('.tile').forEach((b) => (b.tabIndex = b.dataset.val === S.style ? 0 : -1));
}

function show(id) {
  current = PAGES.some((p) => p.id === id) ? id : 'lyrics';
  try { localStorage.setItem('settings-page', current); } catch {}
  if ($('.search input').value) { $('.search input').value = ''; search(); }
  document.querySelectorAll('.page-tab').forEach((b) => {
    const on = b.dataset.page === current;
    b.setAttribute('aria-selected', on);
    b.tabIndex = on ? 0 : -1;
  });
  document.querySelectorAll('.page').forEach((p) => (p.hidden = p.dataset.page !== current));
  $('.scroll').scrollTop = 0;
}

// Search: every page with a match shows, under its heading, with only the matching rows (and looks).
function search() {
  const q = $('.search input').value.trim().toLowerCase();
  document.body.classList.toggle('searching', !!q);
  if (!q) {
    document.querySelectorAll('[hidden][data-search], .section[hidden], .page-tab[hidden], .row.found').forEach((e) => { e.hidden = false; e.classList.remove('found'); });
    document.querySelectorAll('.tile').forEach((e) => (e.hidden = false));
    $('.empty').hidden = true;
    return show(current);
  }
  let any = false;
  document.querySelectorAll('.page').forEach((page) => {
    const whole = page.dataset.title.includes(q);
    let pageHit = false;
    page.querySelectorAll('.section').forEach((sec) => {
      let secHit = false;
      sec.querySelectorAll('[data-search]').forEach((row) => {
        let hit = whole || row.dataset.search.includes(q);
        const tiles = row.querySelectorAll('.tile');
        if (tiles.length) {
          tiles.forEach((tile) => { tile.hidden = !(whole || tile.dataset.search.includes(q)); hit = hit || !tile.hidden; });
        }
        row.hidden = !hit;
        row.classList.toggle('found', hit && !whole && !tiles.length);
        secHit = secHit || hit;
      });
      sec.hidden = !secHit;
      pageHit = pageHit || secHit;
    });
    page.hidden = !pageHit;
    $(`.page-tab[data-page="${page.dataset.page}"]`).hidden = !pageHit;
    any = any || pageHit;
  });
  const empty = $('.empty');
  empty.hidden = any;
  empty.textContent = t('noResults', { q: $('.search input').value.trim() });
}

// ---------- Keys ----------
$('.search input').addEventListener('input', search);
document.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 'f') { e.preventDefault(); $('.search input').focus(); $('.search input').select(); }
  else if (mod && e.key.toLowerCase() === 'w') { e.preventDefault(); bridge.act('close'); }
  else if (e.key === 'Escape' && $('.search input').value) { $('.search input').value = ''; search(); }
  else if (e.target.classList.contains('page-tab') && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    e.preventDefault();
    const tabs = [...document.querySelectorAll('.page-tab:not([hidden])')];
    const next = tabs[(tabs.indexOf(e.target) + (e.key === 'ArrowDown' ? 1 : tabs.length - 1)) % tabs.length];
    show(next.dataset.page);
    next.focus();
  }
});
document.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => bridge.act(b.dataset.act)));

// ---------- Start ----------
bridge.get().then((v) => {
  S = v;
  document.body.classList.toggle('mac', v.platform === 'darwin');
  document.body.classList.toggle('glass', !!v.glass);
  build();
});
bridge.on((v) => {
  const relabel = v.ui !== S.ui;
  S = { ...S, ...v };
  relabel ? build() : sync();
});

// Outside the app (design previews in a browser) the window keeps its own settings in memory.
function previewBridge() {
  let s = { style: 'aura', bg: 'art', glow: true, colorWords: true, chrome: true, offset: 0, visible: true, clock: 'bold', clockColor: 'auto', fullscreen: false, lang: 'auto', share: false, float: false };
  const subs = [];
  const view = () => ({ ...s, ui: I18N.resolve(s.lang, navigator.language), locale: navigator.language, version: 'preview', platform: 'preview', glass: new URLSearchParams(location.search).has('glass') });
  return {
    get: async () => view(),
    set: (p) => { s = { ...s, ...p }; subs.forEach((f) => f(view())); },
    act: (name) => console.log('settings action:', name),
    on: (f) => subs.push(f),
  };
}
