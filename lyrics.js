// Finds and parses lyrics from LRCLIB (free, no key). Pure functions: loaded by the page and by test.js.

const LRCLIB = 'https://lrclib.net/api/search?';
const JUNK = /\s*[([][^)\]]*\b(official|video|lyrics?|audio|visuali[sz]er|remaster(ed)?|hd|4k|mv|explicit)\b[^)\]]*[)\]]/gi;
const FEAT = /\s*[([]?\b(feat|ft)\.?\s[^)\]]*[)\]]?/i;

// Normalise what different players report into a plain title/artist/album.
function cleanMeta({ title = '', artist = '', album = '' }) {
  // Apple Music for Windows reports "Artist — Album" in the artist field.
  if (!album && artist.includes(' — ')) [artist, album] = artist.split(' — ');
  artist = artist.replace(/\s*-\s*Topic$|VEVO$/i, '').trim();
  title = title.replace(JUNK, '').trim();
  // Plain YouTube videos: "Artist - Song" in the title, channel name as artist.
  const m = title.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (m && (!artist || norm(artist).includes(norm(m[1])) || norm(m[1]).includes(norm(artist)))) {
    [artist, title] = [m[1], m[2]];
  }
  return { title, artist, album };
}
const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

function bestMatch(list, duration) {
  const near = (r) => !duration || Math.abs(r.duration - duration) <= 4;
  const off = (r) => Math.abs(r.duration - (duration || r.duration));
  const synced = list.filter((r) => r.syncedLyrics && near(r));
  synced.sort((a, b) => (b.hasWordSync ? 1 : 0) - (a.hasWordSync ? 1 : 0) || off(a) - off(b));
  return synced[0] || list.find((r) => r.instrumental && near(r)) || null;
}

async function findLyrics(meta, fetchJSON) {
  const { title, artist } = cleanMeta(meta);
  const bare = title.replace(FEAT, '').trim() || title;
  let list = await fetchJSON(LRCLIB + new URLSearchParams({ track_name: bare, artist_name: artist }));
  let hit = bestMatch(list, meta.duration);
  if (!hit) {
    list = await fetchJSON(LRCLIB + new URLSearchParams({ q: `${artist} ${bare}` }));
    hit = bestMatch(list, meta.duration);
  }
  return hit;
}

// LRCLIB's "lyricsfile" is YAML with per-word timings. Only its fixed shape is read, so no YAML library.
function parseLyricsfile(yaml) {
  const str = (v) => {
    v = v.trim();
    if (v.startsWith("'")) return v.slice(1, -1).replace(/''/g, "'");
    if (v.startsWith('"')) try { return JSON.parse(v); } catch { return v.slice(1, -1); }
    return v;
  };
  const lines = [];
  let line = null, word = null, m;
  for (const raw of yaml.split(/\r?\n/)) {
    if ((m = raw.match(/^- text: ?(.*)$/))) lines.push((line = { text: str(m[1]), start: 0, end: 0, words: [] })), (word = null);
    else if (!line) continue;
    else if ((m = raw.match(/^ {2}(start|end)_ms: (\d+)/))) line[m[1]] = m[2] / 1000;
    else if ((m = raw.match(/^ {2}- text: ?(.*)$/))) line.words.push((word = { text: str(m[1]), start: line.start }));
    else if (word && (m = raw.match(/^ {4}(start|end)_ms: (\d+)/))) word[m[1]] = m[2] / 1000;
  }
  return lines;
}

function parseLrc(lrc) {
  const lines = [];
  for (const raw of lrc.split(/\r?\n/)) {
    const text = raw.replace(/^(\[\d+:\d+(?:\.\d+)?\])+/, '').trim();
    for (const [, mm, ss] of raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)) {
      lines.push({ text, start: +mm * 60 + +ss, end: 0, words: [] });
    }
  }
  return lines.sort((a, b) => a.start - b.start);
}

// shortcut: with line-only timings, words are spread by length over a guessed singing time; real per-word data replaces it when LRCLIB has it.
function spreadWords(line, until) {
  const parts = line.text.split(/\s+/).filter(Boolean);
  const span = Math.max(0.4, Math.min(until - line.start, 0.32 * parts.length + 0.8));
  const total = parts.reduce((n, p) => n + p.length + 1, 0);
  let at = 0;
  return parts.map((p) => {
    const w = { text: p + ' ', start: line.start + (span * at) / total };
    at += p.length + 1;
    return w;
  });
}

// One shape for the page: [{ text, start, end, words: [{ text, space, start, end }] }], seconds.
function toLines(rec) {
  if (!rec || rec.instrumental) return [];
  const raw = rec.hasWordSync && rec.lyricsfile ? parseLyricsfile(rec.lyricsfile) : parseLrc(rec.syncedLyrics || '');
  const lines = raw.filter((l) => l.text.trim());
  lines.forEach((l, i) => {
    const next = lines[i + 1] ? lines[i + 1].start : l.start + 8;
    if (!l.words.length) l.words = spreadWords(l, next);
    if (!(l.end > l.start)) l.end = Math.min(next, l.words[l.words.length - 1].start + 0.6);
    l.words = l.words
      .map((w, j) => ({
        text: w.text.trim(),
        space: /\s$/.test(w.text) || j === l.words.length - 1,
        start: w.start,
        end: w.end > w.start ? w.end : (l.words[j + 1] ? l.words[j + 1].start : l.end),
      }))
      .filter((w) => w.text);
  });
  return lines;
}

if (typeof module !== 'undefined') module.exports = { cleanMeta, bestMatch, findLyrics, parseLyricsfile, parseLrc, toLines };
