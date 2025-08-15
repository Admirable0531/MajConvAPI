// src/services/maidata.js
// Parse maidata.txt in "&key=value" style, supporting multiline values (for &inote_X blocks)
// and normalizing numeric level values (13.7 => 13+ when decimal >= 0.6).

export function parseMaidataTXT(text) {
  if (!text || typeof text !== 'string') return { title: null, artist: null, charts: [] };

  // Remove BOM and normalize newlines
  text = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');

  const meta = Object.create(null);
  let currentKey = null;

  for (const rawLine of text.split('\n')) {
    const line = rawLine.replace(/\u0000/g, '').replace(/\uFEFF/g, '').trimEnd();
    if (line.length === 0) {
      // preserve blank lines only as newline in currentKey, else skip
      if (currentKey) meta[currentKey] += '\n';
      continue;
    }

    // If the line starts with &, it's a new key
    const m = line.match(/^&+([^=]+)=(.*)$/);
    if (m) {
      currentKey = m[1].trim().toLowerCase();
      // store initial value (may be empty)
      meta[currentKey] = m[2] !== undefined ? m[2].trim() : '';
      continue;
    }

    // Not starting with '&' -> continuation of currentKey (multiline value, common for inote)
    if (currentKey) {
      // append with newline so original formatting preserved
      meta[currentKey] = (meta[currentKey] || '') + '\n' + line.trim();
    } else {
      // stray line (no current key), ignore
    }
  }

  const title = meta['title'] || null;
  const artist = meta['artist'] || null;

  // Helper: normalise level string using the >= .6 => '+' rule.
  function normalizeLevel(levelText) {
    if (!levelText || typeof levelText !== 'string') return null;
    const s = levelText.trim();

    // If already contains '+', keep canonical format (remove spaces)
    if (/\+/.test(s)) {
      return s.replace(/\s+/g, '');
    }

    // Try parse number
    const n = parseFloat(s);
    if (!Number.isFinite(n)) return s; // return original if not a number

    const base = Math.floor(n);
    const decimal = n - base;
    if (decimal >= 0.6) return `${base}+`;
    return `${base}`;
  }

  // Build charts: require presence of inote_X (non-empty) for that difficulty
  const charts = [];
  for (const [k, v] of Object.entries(meta)) {
    const mm = k.match(/^lv[_\-]?(\d{1,2})$/);
    if (!mm) continue;
    const diffNum = parseInt(mm[1], 10);

    const inoteKey = `inote_${diffNum}`;
    const inoteVal = meta[inoteKey];
    // require inote to be non-empty (some maidata use empty lv placeholders)
    if (!inoteVal || inoteVal.trim() === '') {
      // Skip charts that have no note body
      continue;
    }

    const levelStr = normalizeLevel(v);
    charts.push({ difficulty: diffNum, level: levelStr });
  }

  // Sort charts by difficulty number
  charts.sort((a, b) => a.difficulty - b.difficulty);

  return { title, artist, charts, rawMeta: meta };
}