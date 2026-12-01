// Shared by the overlay (renderer.js) and the video studio (studio.js, reel.js).

// ---------- Letters ----------
// Letters as a reader sees them: Hindi and Bengali vowel signs and joined consonants stay with their letter,
// and emoji stay whole. Splitting by code point instead leaves vowel signs on their own, drawn on dotted circles.
const GRAPHEMES = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
const graphemes = (s) => (GRAPHEMES ? [...GRAPHEMES.segment(s)].map((g) => g.segment) : [...s]);

// ---------- Colourful keywords ----------
// Longer words and held notes are "keywords": they get their own vivid colour.
const SMALL = new Set('about after again their there these those where which while would could should because before through never always being every other still just like what when your with from have this that them they were been will into only over some than then very'.split(' '));
const VIVID = [330, 285, 200, 170, 45, 15, 260, 140];

function isKeyword(w) {
  const bare = w.text.toLowerCase().replace(/[^\p{L}]/gu, '');
  return w.end - w.start > 0.9 || (bare.length >= 5 && !SMALL.has(bare));
}

// A hue for keyword j of a line: the album's own colours first, then a spread of vivid ones.
function pickHue(albumHue, seed, j) {
  const choices = [albumHue, (albumHue + 40) % 360, ...VIVID];
  return Math.round(choices[(seed + j * 7) % choices.length]);
}

// A stable number per line, so the same line always gets the same colours and bubble side.
const lineSeed = (text, i) => [...text].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, i);

// ---------- Album colours ----------
// The two most vivid, distinct colours of a cover, as [hue, saturation] pairs.
function paletteOf(img) {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, 32, 32);
  const d = ctx.getImageData(0, 0, 32, 32).data;
  const px = [];
  for (let i = 0; i < d.length; i += 4) {
    const [h, s, l] = hsl(d[i], d[i + 1], d[i + 2]);
    px.push({ h, s, score: s * (1 - Math.min(1, Math.abs(l - 0.5) * 1.7)) });
  }
  px.sort((x, y) => y.score - x.score);
  const a = px[0];
  if (a.s < 0.15) return { a: [250, 0.25], b: [210, 0.2] }; // black-and-white covers get a cool silver glow
  const hueGap = (x) => Math.min(Math.abs(x.h - a.h), 360 - Math.abs(x.h - a.h));
  const b = px.find((x) => hueGap(x) > 35 && x.score > a.score * 0.35) || { h: (a.h + 40) % 360, s: a.s };
  return { a: [a.h, a.s], b: [b.h, b.s] };
}

function hsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, dd = max - min;
  if (!dd) return [0, 0, l];
  const s = dd / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / dd) % 6 : max === g ? (b - r) / dd + 2 : (r - g) / dd + 4;
  return [(h * 60 + 360) % 360, s, l];
}

if (typeof module !== 'undefined') module.exports = { isKeyword, pickHue, lineSeed, graphemes };
