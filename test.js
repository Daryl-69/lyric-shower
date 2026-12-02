// node test.js — checks the lyric parsing and title cleanup (uses the live LRCLIB API for one lookup).
const assert = require('assert');
const { cleanMeta, bestMatch, findLyrics, parseLyricsfile, parseLrc, toLines } = require('./lyrics.js');

// The Reel's chorus finder picks the stretch with the most repeated lines, the earliest one on a tie.
const { Reel } = require('./reel.js');
const line = (text, start) => ({ text, start, end: start + 3, words: text.split(' ').map((w, i) => ({ text: w, start: start + i * 0.3, end: start + i * 0.3 + 0.3 })) });
const song = [
  line('first verse line one here', 10), line('first verse line two here', 14), line('first verse line three now', 18),
  line('this is the chorus we sing', 30), line('every night we sing it loud', 34),
  line('second verse goes here now', 50), line('another different verse line', 54),
  line('this is the chorus we sing', 70), line('every night we sing it loud', 74),
];
assert.strictEqual(Reel.chorusStart(song, 12), 29.6);

// The director reads what a line is about, hits choruses harder, and only trusts valid AI plans.
Object.assign(global, require('./shared.js'));
const { Director } = require('./director.js');
assert.strictEqual(Director.motifOf("Burnin'"), 'fire');
assert.strictEqual(Director.motifOf('dreams,'), null);
assert.strictEqual(Director.motifOf('Lights'), 'city');
const sheet = [
  line('walking in the rain tonight', 10), line('nothing else to say now', 14),
  line('this is the chorus we sing', 30), line('every night we sing it loud', 34),
  line('this is the chorus we sing', 70),
];
const { board, main } = Director.plan(sheet, 200);
assert.strictEqual(board[0].motif, 'rain');
assert.ok(board[0].emoji, 'a line naming its motif gets a hero emoji');
assert.strictEqual(board[1].emoji, null, 'a line naming nothing gets none');
assert.strictEqual(board[1].motif, 'rain', 'and keeps the scene going');
assert.strictEqual(board[2].layout, 'giant');
assert.strictEqual(board[2].transition, 'flash');
assert.ok(main);
const ai = Director.fromAI([
  { line: 1, motif: 'ocean', emoji: '🌊', hue: 400, layout: 'left', transition: 'glitch', emphasis: ['SAY', 'missing'], energy: 3 },
  { line: 9, motif: 'fire' }, { line: 0, motif: 'not-a-motif', layout: 'sideways' },
], sheet, { board, main }).board;
assert.deepStrictEqual([ai[1].motif, ai[1].hue, ai[1].layout, ai[1].energy, ai[1].emphasis], ['ocean', 40, 'left', 1, [3]]);
assert.strictEqual(ai[0].motif, 'rain', 'invalid values keep the local plan');
assert.strictEqual(ai.length, sheet.length);

// Title cleanup for each player.
assert.deepStrictEqual(cleanMeta({ title: 'Slow Down', artist: 'Chase Atlantic — Paradise - EP' }),
  { title: 'Slow Down', artist: 'Chase Atlantic', album: 'Paradise - EP' }); // Apple Music for Windows
assert.deepStrictEqual(cleanMeta({ title: 'The Weeknd - Blinding Lights (Official Video)', artist: 'TheWeekndVEVO' }),
  { title: 'Blinding Lights', artist: 'The Weeknd', album: '' }); // YouTube video
assert.deepStrictEqual(cleanMeta({ title: 'Trance', artist: 'Metro Boomin - Topic', album: 'Heroes & Villains' }),
  { title: 'Trance', artist: 'Metro Boomin', album: 'Heroes & Villains' });
assert.strictEqual(cleanMeta({ title: 'Self-Control - Live', artist: 'Frank Ocean' }).title, 'Self-Control - Live');

// Per-word YAML, including quoting styles.
const yaml = `version: '1.0'
lines:
- text: I've been tryna call
  start_ms: 27880
  end_ms: 28978
  words:
  - text: 'I''ve '
    start_ms: 27919
  - text: "been "
    start_ms: 28308
  - text: tryna
    start_ms: 28599
  - text: ' call'
    start_ms: 28910
- text: ''
  start_ms: 30000
  end_ms: 30100
  words: []
`;
const yl = parseLyricsfile(yaml);
assert.strictEqual(yl.length, 2);
assert.deepStrictEqual(yl[0].words.map((w) => w.text), ["I've ", 'been ', 'tryna', ' call']);
assert.strictEqual(yl[0].words[2].start, 28.599);
const tl = toLines({ hasWordSync: true, lyricsfile: yaml });
assert.strictEqual(tl.length, 1, 'empty lines dropped');
assert.deepStrictEqual(tl[0].words.map((w) => [w.text, w.space]), [["I've", true], ['been', true], ['tryna', false], ['call', true]]);
assert.strictEqual(tl[0].words[3].end, 28.978, 'last word ends with the line');

// Line-only LRC, including repeated timestamps.
const lrc = '[00:26.23] Tell me what it is you wanna know\n[00:29.90] Finish up\n[00:40.00][01:10.50] Chorus line\n[00:45.00]';
assert.deepStrictEqual(parseLrc(lrc).map((l) => l.start), [26.23, 29.9, 40, 45, 70.5]);
const ll = toLines({ syncedLyrics: lrc });
assert.strictEqual(ll.length, 4);
assert.strictEqual(ll[0].words.length, 8);
assert.ok(ll[0].words.every((w, i, a) => w.start >= ll[0].start && w.end > w.start && (!a[i + 1] || w.end === a[i + 1].start)));
assert.ok(ll[0].words.at(-1).end <= 29.9, 'spread words finish before the next line');

// Matching prefers word-synced results with the right duration.
const pick = bestMatch([
  { id: 1, duration: 200, syncedLyrics: 'x' },
  { id: 2, duration: 203, syncedLyrics: 'x', hasWordSync: true },
  { id: 3, duration: 260, syncedLyrics: 'x', hasWordSync: true },
], 202);
assert.strictEqual(pick.id, 2);
assert.strictEqual(bestMatch([{ duration: 300, syncedLyrics: 'x' }], 200), null);

(async () => {
  const getJSON = async (u) => (await fetch(u)).json();
  const hit = await findLyrics({ title: 'Blinding Lights', artist: 'The Weeknd', duration: 200 }, getJSON);
  assert.ok(hit && hit.syncedLyrics, 'live LRCLIB lookup found synced lyrics');
  const lines = toLines(hit);
  console.log(`live: "${hit.trackName}" by ${hit.artistName}, wordSync=${hit.hasWordSync}, ${lines.length} lines, first: "${lines[0].text}"`);
  console.log('all tests passed');
})().catch((e) => { console.error(e); process.exit(1); });

// ---------- Languages ----------
const I18N = require('./i18n.js');
for (const [lang, table] of Object.entries(I18N.TABLES)) {
  const missing = Object.keys(I18N.TABLES.en).filter((k) => !table[k]);
  assert.deepStrictEqual(missing, [], `${lang} is missing ${missing}`);
}
assert.strictEqual(I18N.resolve('auto', 'pt-PT'), 'pt-BR');
assert.strictEqual(I18N.resolve('auto', 'bn-IN'), 'bn');
assert.strictEqual(I18N.resolve('auto', 'fr-FR'), 'en');
assert.strictEqual(I18N.resolve('hi', 'en-US'), 'hi');
assert.strictEqual(I18N.t('es', 'version', { v: '1.1' }), 'Versión 1.1');
// Hindi and Bengali letters keep their vowel signs (code points would split them off).
assert.deepStrictEqual(graphemes('किया'), ['कि', 'या']);
assert.deepStrictEqual(graphemes('ভালো'), ['ভা', 'লো']);
assert.deepStrictEqual(graphemes('día'), ['d', 'í', 'a']);
console.log('languages: ok');

// ---------- Keyword colours ----------
const near = (h, to) => Math.min(Math.abs(h - to), 360 - Math.abs(h - to));
assert.ok(keywordHues(null).length >= 8, 'no cover: the full spread of colours');
const red = keywordHues({ a: [350, 0.8], b: [20, 0.7] }); // a red-orange cover, across 0 degrees
assert.ok(red.every((h) => h >= 0 && h < 360 && (near(h, 350) <= 30 || near(h, 20) <= 30)), `stays near the cover: ${red}`);
assert.ok(red.includes(5), `halfway between, the short way round: ${red}`);
assert.strictEqual(pickHue(red, 12345, 3), pickHue(red, 12345, 3), 'the same line keeps its colours');
console.log('keyword colours: ok');

// ---------- Other devices ----------
// The sharing server only hands out files on its list; a script missing from it breaks the page on every other
// device (i18n.js was, in 1.1.0-1.1.3). Every script and stylesheet index.html loads must be on the list.
{
  const fs = require('fs');
  const list = eval(fs.readFileSync('main.js', 'utf8').match(/const SHARE_FILES = (\/.*\/);/)[1]);
  const page = fs.readFileSync('index.html', 'utf8');
  const files = [...page.matchAll(/<(?:script src|link rel="stylesheet" href)="([^"]+)"/g)].map((m) => `/${m[1]}`);
  assert.ok(files.length >= 7, files);
  assert.deepStrictEqual(files.filter((f) => !list.test(f)), [], 'files the shared page loads but the server refuses');
  console.log('shared page files: ok');
}


// ---------- Mac: the Now Playing stream ----------
{
  const { merge, position } = require('./now-mac.js');
  let np = merge(null, { type: 'data', diff: false, payload: { title: 'Blinding Lights', artist: 'The Weeknd', playing: true, elapsedTimeMicros: 10e6, timestampEpochMicros: 1000e6, durationMicros: 200e6, playbackRate: 1, artworkData: 'AAA' } });
  assert.strictEqual(position(np, 1002.5e3), 12.5, 'moves on from the reported moment');
  np = merge(np, { type: 'data', diff: true, payload: { playing: false, elapsedTimeMicros: 15e6, artworkData: null } });
  assert.strictEqual(np.title, 'Blinding Lights', 'a diff keeps what it does not mention');
  assert.ok(!('artworkData' in np), 'null removes a key');
  assert.strictEqual(position(np, 5000e3), 15, 'paused: stays put');
  assert.strictEqual(position({ ...np, playing: true }, 9999e3), 200, 'never past the end');
  assert.strictEqual(merge(np, { type: 'data', diff: false, payload: {} }), null, 'nothing playing');
  console.log('mac now playing: ok');
}
