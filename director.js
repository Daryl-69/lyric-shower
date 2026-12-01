/* global isKeyword, lineSeed */
// The Reel's "director": reads the lyrics and plans a music video, one scene per line.
// It runs locally in a few milliseconds, so the video starts at once; when Claude is set up, its plan
// (same shape, see main.js) replaces the scenes that haven't played yet.
const Director = (() => {
  // What a line can be about. `words` trigger it; `fx` is the particle effect drawn behind the words.
  const MOTIFS = {
    rain:       { fx: 'rain',     hue: 212, emoji: ['🌧️', '💧'], words: 'rain raining cry cried crying tears tear storm drown drowning wet pour pouring blue' },
    fire:       { fx: 'embers',   hue: 18,  emoji: ['🔥'], words: 'fire burn burning burned flame flames hot heat blaze lit ignite' },
    night:      { fx: 'stars',    hue: 250, emoji: ['🌙', '✨', '🌌'], words: 'star stars sky skies moon night nights midnight tonight galaxy space universe dark darkness' },
    city:       { fx: 'bokeh',    hue: 290, emoji: ['🌃', '🌆'], words: 'city cities lights street streets downtown neon vegas town avenue skyline' },
    ocean:      { fx: 'waves',    hue: 195, emoji: ['🌊'], words: 'ocean oceans sea seas wave waves water beach river swim tide deep shore' },
    love:       { fx: 'hearts',   hue: 340, emoji: ['❤️', '💞', '😍'], words: 'love lovin loving loved heart hearts kiss kisses baby babe darling lover hold touch' },
    heartbreak: { fx: 'shards',   hue: 330, emoji: ['💔', '🥀'], words: 'broken break breaking lonely alone gone goodbye lost miss missing hurt pain leave left cold-hearted' },
    money:      { fx: 'money',    hue: 135, emoji: ['💸', '💰', '💎'], words: 'money cash rich bands dollar dollars gold diamond diamonds chain chains racks paid bank millions' },
    speed:      { fx: 'warp',     hue: 8,   emoji: ['🏎️', '💨'], words: 'run running ran drive driving fast speed car cars road highway race racing fly flying ride riding' },
    snow:       { fx: 'snow',     hue: 200, emoji: ['❄️'], words: 'cold snow ice icy freeze frozen winter chill' },
    smoke:      { fx: 'smoke',    hue: 270, emoji: ['💨', '🌫️'], words: 'smoke smoking high blow haze weed faded numb numbing hazy' },
    lightning:  { fx: 'bolts',    hue: 52,  emoji: ['⚡'], words: 'thunder lightning electric shock power energy crazy wild insane' },
    sun:        { fx: 'rays',     hue: 38,  emoji: ['☀️', '🌅'], words: 'sun summer shine shining sunshine bright day days morning golden glow' },
    bloom:      { fx: 'petals',   hue: 345, emoji: ['🌹', '🌸'], words: 'flower flowers rose roses bloom blooming garden spring petals' },
    crown:      { fx: 'sparkles', hue: 45,  emoji: ['👑', '🏆'], words: 'king queen crown boss win winning winner champion throne legend' },
    dance:      { fx: 'disco',    hue: 300, emoji: ['🪩', '🎶', '💃'], words: 'dance dancing move moving body groove beat music song songs radio sing party club' },
    time:       { fx: 'dust',     hue: 30,  emoji: ['⏳', '🕰️'], words: 'time clock late forever again wait waiting minute minutes seconds hours yesterday' },
    eyes:       { fx: 'bokeh',    hue: 185, emoji: ['👀', '👁️'], words: 'eyes eye see seeing look looking watch watching blind blinded stare' },
    phone:      { fx: 'bokeh',    hue: 210, emoji: ['📱'], words: 'phone call calling text texting message ring' },
    devil:      { fx: 'embers',   hue: 0,   emoji: ['😈'], words: 'devil demon demons sin sins sinner evil hell wicked' },
    angel:      { fx: 'rays',     hue: 50,  emoji: ['😇', '🙏'], words: 'angel angels heaven pray praying prayer god soul holy bless blessed' },
  };
  const LAYOUTS = ['stack', 'left', 'split', 'tilt']; // verses rotate through these; choruses go 'giant'
  const TRANSITIONS = ['zoom', 'slide', 'zoom', 'cut'];
  const WORD = new Map();
  for (const [id, m] of Object.entries(MOTIFS)) for (const w of m.words.split(' ')) if (!WORD.has(w)) WORD.set(w, id);

  // A word's motif, also matching simple plurals and -ing forms ("stars", "burnin'").
  function motifOf(text) {
    const w = text.toLowerCase().replace(/[^\p{L}'-]/gu, '').replace(/in'$/, 'ing').replace(/^'+|'+$/g, '');
    for (const f of [w, w.replace(/s$/, ''), w.replace(/ing$/, ''), w.replace(/ed$/, '')]) if (WORD.has(f)) return WORD.get(f);
    return null;
  }
  const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

  // ---------- The quick, local plan ----------
  function plan(lines, albumHue = 268) {
    const count = new Map();
    for (const l of lines) count.set(norm(l.text), (count.get(norm(l.text)) || 0) + 1);
    // The song's main motif: used for lines that don't name one, so the video keeps a look.
    const tally = {};
    for (const l of lines) for (const w of l.words) { const m = motifOf(w.text); if (m) tally[m] = (tally[m] || 0) + 1; }
    const main = Object.entries(tally).sort((a, b) => b[1] - a[1])[0]?.[0] || 'city';

    const board = [];
    lines.forEach((l, i) => {
      const seed = lineSeed(l.text, i);
      const chorus = count.get(norm(l.text)) > 1 && l.text.length > 8;
      const prev = board[i - 1];
      const hits = l.words.map((w, j) => [j, motifOf(w.text)]).filter(([, m]) => m);
      const own = hits.length ? hits[0][1] : null;
      const motif = own || (prev && i > 0 && l.start - lines[i - 1].end < 4 ? prev.motif : main);
      const wps = l.words.length / Math.max(0.5, l.end - l.start);
      const energy = Math.min(1, Math.max(0, (wps - 1.2) / 2.5) + (chorus ? 0.3 : 0));
      // Words to blow up: the ones naming the motif first, then other strong words; more in a chorus.
      const emphasis = [...new Set([...hits.map(([j]) => j), ...l.words.map((w, j) => (isKeyword(w) ? j : -1)).filter((j) => j >= 0)])].slice(0, chorus ? 3 : 2);
      let layout = chorus ? 'giant' : LAYOUTS[seed % LAYOUTS.length];
      if (prev && layout === prev.layout && layout !== 'giant') layout = LAYOUTS[(LAYOUTS.indexOf(layout) + 1) % LAYOUTS.length];
      const transition = chorus && !(prev && prev.chorus) ? 'flash' : energy > 0.75 ? 'glitch' : TRANSITIONS[(seed >> 3) % TRANSITIONS.length];
      const M = MOTIFS[motif];
      board.push({
        motif, chorus, energy, emphasis, layout, transition,
        hue: own ? M.hue : prev ? prev.hue : Math.round((M.hue * 0.6 + albumHue * 0.4) % 360),
        emoji: own ? M.emoji[seed % M.emoji.length] : null, // a hero emoji only when the line itself names the thing
      });
    });
    return { board, main };
  }

  // ---------- Claude's plan, checked and turned into the same shape ----------
  // scenes: [{ line, motif, emoji, hue, layout, transition, emphasis: [words], energy }]
  function fromAI(scenes, lines, local) {
    const board = local.board.map((s) => ({ ...s }));
    for (const sc of Array.isArray(scenes) ? scenes : []) {
      const i = sc && Number.isInteger(sc.line) ? sc.line : -1;
      if (!board[i]) continue;
      const l = lines[i], s = board[i];
      if (sc.motif in MOTIFS) s.motif = sc.motif;
      if (typeof sc.emoji === 'string' && sc.emoji.length <= 8) s.emoji = sc.emoji || null;
      if (Number.isFinite(sc.hue)) s.hue = ((Math.round(sc.hue) % 360) + 360) % 360;
      if ([...LAYOUTS, 'giant'].includes(sc.layout)) s.layout = sc.layout;
      if (['zoom', 'slide', 'cut', 'flash', 'glitch'].includes(sc.transition)) s.transition = sc.transition;
      if (Number.isFinite(sc.energy)) s.energy = Math.min(1, Math.max(0, sc.energy));
      if (Array.isArray(sc.emphasis)) {
        const want = sc.emphasis.map((w) => norm(String(w)));
        const idx = l.words.map((w, j) => (want.includes(norm(w.text)) ? j : -1)).filter((j) => j >= 0).slice(0, 3);
        if (idx.length) s.emphasis = idx;
      }
      s.ai = true;
    }
    return { board, main: local.main };
  }

  return { plan, fromAI, motifOf, MOTIFS, LAYOUTS: [...LAYOUTS, 'giant'], TRANSITIONS: ['zoom', 'slide', 'cut', 'flash', 'glitch'] };
})();

if (typeof module !== 'undefined') module.exports = { Director };
