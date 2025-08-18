// src/routes/maichart.js
import express from 'express';
import fs from 'fs';
import path from 'path';
import { noteMirrorHandle, HandleType } from '../services/mirror.js';

const router = express.Router();

const RESOURCES_DIR = path.resolve(
  process.env.RESOURCES_DIR || path.join(process.env.HOME || process.env.USERPROFILE || '.', 'resources')
);

function mapMirrorQuery(m) {
  if (!m) return null;
  m = String(m).toLowerCase();
  switch (m) {
    case 'lr': case 'lrmirror': return HandleType.LRMirror;
    case 'ud': case 'udmirror': return HandleType.UDMirror;
    case 'half': return HandleType.HalfRotation;
    case 'rot45': return HandleType.Rotation45;
    case 'ccw45': case 'crot45': return HandleType.CcwRotation45;
    default: return null;
  }
}

function normalizeLevelString(raw) {
  if (!raw && raw !== '') return raw;
  const s = String(raw).trim();
  if (s === '') return s;
  if (s.includes('+')) return s;
  const m = s.match(/^(\d+)(?:\.(\d+))?/);
  if (!m) return s;
  const base = parseInt(m[1], 10);
  const frac = m[2] ? Number('0.' + m[2]) : 0;
  return frac >= 0.6 ? `${base}+` : `${base}`;
}

// Parse maidata: capture meta lines, and maps for lv/des/inote (inote is multiline)
function parseMaidata(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const metaLines = [];
  const lvMap = {};
  const desMap = {};
  const inoteMap = {};

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (!line || !line.startsWith('&')) {
      if (line && line.trim() !== '') metaLines.push(line);
      continue;
    }
    const m = line.match(/^&([^=]+)=(.*)$/);
    if (!m) { metaLines.push(line); continue; }

    const key = m[1].trim();
    const val = m[2] ?? '';

    if (/^inote[_-]?\d+$/i.test(key)) {
      const idx = (key.match(/\d+/) || [])[0];
      let block = val + '\n';
      let j = i + 1;
      while (j < lines.length && !/^&[^=]+=/.test(lines[j])) {
        block += (lines[j] || '') + '\n';
        j++;
      }
      inoteMap[idx] = block.replace(/\n$/, '');
      i = j - 1;
      continue;
    } else if (/^lv[_-]?\d+$/i.test(key)) {
      const idx = (key.match(/\d+/) || [])[0];
      lvMap[idx] = val;
      continue;
    } else if (/^des[_-]?\d+$/i.test(key)) {
      const idx = (key.match(/\d+/) || [])[0];
      desMap[idx] = val;
      continue;
    } else {
      metaLines.push(line);
      continue;
    }
  }

  return { metaLines, lvMap, desMap, inoteMap };
}

// Build ONLY one selected level (plus meta)
function buildSingleLevelMaidata(parsed, levelNum, mirrorHandle, normalizeLevels = true) {
  let out = parsed.metaLines.map(l => l.trim()).filter(Boolean).join('\n');
  if (out) out += '\n';

  const lvRaw = parsed.lvMap[levelNum] ?? '';
  const desRaw = parsed.desMap[levelNum] ?? '';
  const inoteRaw = parsed.inoteMap[levelNum] ?? '';

  const lvOut = normalizeLevels ? normalizeLevelString(lvRaw) : lvRaw;
  const inoteOut = (mirrorHandle && inoteRaw && inoteRaw.trim() !== '')
    ? noteMirrorHandle(inoteRaw, mirrorHandle)
    : inoteRaw;

  out += `&lv_${levelNum}=${lvOut}\n`;
  out += `&des_${levelNum}=${desRaw}\n`;
  out += `&inote_${levelNum}=${inoteOut}\n`;

  return out;
}

/**
 * ONE smart route:
 * GET /maichart/:songId/maidata.txt
 *   - no query  -> original file
 *   - ?level=lv5|5[&mirror=lr|ud|half|rot45|ccw45] -> single-level transformed maidata
 */
router.get('/:songId/maidata.txt', (req, res) => {
  const songDir = path.join(RESOURCES_DIR, req.params.songId);
  const maidataPath = path.join(songDir, 'maidata.txt');
  if (!fs.existsSync(maidataPath)) return res.status(404).send('maidata not found');

  const levelQ = req.query.level ? String(req.query.level).trim() : null;
  const mirrorQ = req.query.mirror ? String(req.query.mirror).trim() : null;
  // If no level and no mirror: serve original file as-is
  if (!levelQ && !mirrorQ) {
    return res.type('text/plain; charset=utf-8').send(fs.readFileSync(maidataPath, 'utf8'));
  }

  // Determine level number (slot)
  let levelNum = null;
  if (levelQ) {
    const mm = levelQ.toLowerCase().replace(/^lv/, '').match(/^(\d+)/);
    if (mm) levelNum = mm[1];
  }

  if (!levelNum) {
    // If mirror is present but level is missing, we can either 400 or just return original.
    // Returning original keeps behavior predictable:
    return res.type('text/plain; charset=utf-8').send(fs.readFileSync(maidataPath, 'utf8'));
  }

  const raw = fs.readFileSync(maidataPath, 'utf8');
  const parsed = parseMaidata(raw);
  const mirrorHandle = mapMirrorQuery(mirrorQ);
  const out = buildSingleLevelMaidata(parsed, String(parseInt(levelNum)+1), mirrorHandle, true);
  return res.type('text/plain; charset=utf-8').send(out);
});

// Keep media helpers
router.get('/:songId/track', (req, res) => {
  const p = path.join(RESOURCES_DIR, req.params.songId, 'track.mp3');
  if (!fs.existsSync(p)) return res.status(404).end();
  res.sendFile(p);
});

router.get('/:songId/image', (req, res) => {
  const p1 = path.join(RESOURCES_DIR, req.params.songId, 'bg.png');
  const p2 = path.join(RESOURCES_DIR, req.params.songId, 'bg.jpg');
  if (fs.existsSync(p1)) return res.sendFile(p1);
  if (fs.existsSync(p2)) return res.sendFile(p2);
  res.status(404).end();
});

router.get('/:songId/video', (req, res) => {
  const p = path.join(RESOURCES_DIR, req.params.songId, 'pv.mp4');
  if (fs.existsSync(p)) return res.sendFile(p);
  res.status(404).end();
});

export default router;
