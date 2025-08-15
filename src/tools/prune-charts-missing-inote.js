// src/tools/prune-charts-missing-inote.js
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import 'dotenv/config';
import { getDb } from '../config/db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveResourcesDir() {
  if (process.env.RESOURCES_DIR) return path.resolve(process.env.RESOURCES_DIR);
  const home = process.env.HOME || process.env.USERPROFILE || '.';
  return path.resolve(path.join(home, 'resources'));
}
const RESOURCES_DIR = resolveResourcesDir();

function findMaidataPath(songId) {
  // try flat location
  const flat = path.join(RESOURCES_DIR, songId, 'maidata.txt');
  if (fs.existsSync(flat)) return flat;
  // try search inside subfolders (versioned)
  const versions = fs.readdirSync(RESOURCES_DIR, { withFileTypes: true }).filter(d => d.isDirectory());
  for (const v of versions) {
    const candidate = path.join(RESOURCES_DIR, v.name, songId, 'maidata.txt');
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function hasInoteForDifficulty(maidataText, diff) {
  if (!maidataText) return false;
  // We consider presence of "&inote_X=" or subsequent multiline content after &inote_X=
  const re = new RegExp(`^&+inote[_\\-]?${diff}=`, 'im');
  if (re.test(maidataText)) {
    // there is an inote key; also ensure not empty AFTER the '='
    const m = maidataText.match(new RegExp(`^&+inote[_\\-]?${diff}=(.*)$`, 'im'));
    if (m && m[1] && m[1].trim() !== '') return true;
    // else check following lines for non-empty note content (lines not starting with &)
    const after = maidataText.split(new RegExp(`^&+inote[_\\-]?${diff}=`, 'im'))[1];
    if (!after) return false;
    const nextLines = after.split(/\r?\n/);
    // if the immediate following line is not a &, treat as body
    for (const line of nextLines) {
      if (!line.trim()) continue;
      if (/^&/.test(line)) break;
      // if line contains note tokens like '{' or digits, consider present
      if (/[{]|[0-9]/.test(line)) return true;
    }
    return false;
  }
  return false;
}

async function main() {
  const db = getDb();
  const charts = db.prepare('SELECT id, song_id, difficulty, level FROM charts').all();
  const del = db.prepare('DELETE FROM charts WHERE id = ?');

  let removed = 0;
  for (const c of charts) {
    const maidataPath = findMaidataPath(c.song_id);
    if (!maidataPath) {
      // cannot find maidata -> skip (or optionally delete)
      continue;
    }
    const text = fs.readFileSync(maidataPath, 'utf-8');
    if (!hasInoteForDifficulty(text, c.difficulty)) {
      del.run(c.id);
      removed++;
    }
  }
  console.log(`✅ Removed ${removed} chart(s) missing inote.`);
}

main().catch(e => { console.error(e); process.exit(1); });
