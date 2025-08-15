import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import 'dotenv/config';

import { getDb, initSchema } from '../config/db.js';
import { parseMaidataTXT } from '../services/maidata.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Resolve RESOURCES_DIR (works on Windows/macOS/Linux)
function resolveResourcesDir() {
  if (process.env.RESOURCES_DIR) return path.resolve(process.env.RESOURCES_DIR);
  const home = process.env.HOME || process.env.USERPROFILE || '.';
  return path.resolve(path.join(home, 'resources'));
}

const RESOURCES_DIR = resolveResourcesDir();

function isDir(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function readTextSafe(p) {
  try {
    return fs.readFileSync(p, 'utf-8');
  } catch {
    return null;
  }
}

function detectBgName(dir) {
  // Prefer png, then jpg/jpeg
  const candidates = ['bg.png', 'bg.jpg', 'bg.jpeg'];
  for (const name of candidates) {
    if (fs.existsSync(path.join(dir, name))) return name;
  }
  return null;
}

function hasTrack(dir) {
  return fs.existsSync(path.join(dir, 'track.mp3'));
}

async function main() {
  console.log(`🧹 Rebuilding database from local resources: ${RESOURCES_DIR}`);

  if (!isDir(RESOURCES_DIR)) {
    console.error(`❌ RESOURCES_DIR not found: ${RESOURCES_DIR}`);
    process.exit(1);
  }

  // Ensure schema exists
  initSchema();
  const db = getDb();

  // Start with a clean slate
  const wipe = db.transaction(() => {
    db.exec('DELETE FROM charts;');
    db.exec('DELETE FROM songs;');
  });
  wipe();
  console.log('🗑️  Cleared tables: songs, charts');

  const entries = fs.readdirSync(RESOURCES_DIR, { withFileTypes: true })
    .filter(d => d.isDirectory());

  let countSongs = 0;
  let countCharts = 0;

  // Prepared statements
  const insertSong = db.prepare(`
    INSERT INTO songs (id, title, artist, version_name, version_index, folder_name)
    VALUES (@id, @title, @artist, @version_name, @version_index, @folder_name)
  `);
  const insertChart = db.prepare(`
    INSERT INTO charts (song_id, difficulty, level)
    VALUES (?, ?, ?)
  `);

  // If you previously stored version info only in DB (from Drive),
  // you may not have it on disk. We'll keep version fields null.
  // If you saved version info in folder structure or a meta file,
  // you can parse and populate them here instead.
  const txSong = db.transaction((songId, displayName, parsed, bgFile, trackExists) => {
    insertSong.run({
      id: songId,
      title: parsed.title,
      artist: parsed.artist,
      version_name: null,
      version_index: null,
      folder_name: displayName
    });

    for (const c of parsed.charts) {
      insertChart.run(songId, c.difficulty, c.level);
    }
  });

  for (const dirent of entries) {
    const songId = dirent.name;           // use folder name as id (matches /assets/:songId)
    const songDir = path.join(RESOURCES_DIR, songId);

    const maidataPath = path.join(songDir, 'maidata.txt');
    if (!fs.existsSync(maidataPath)) {
      console.warn(`⏭️  Skipping ${songId}: no maidata.txt`);
      continue;
    }

    const maidataText = readTextSafe(maidataPath);
    if (!maidataText) {
      console.warn(`⏭️  Skipping ${songId}: maidata.txt unreadable`);
      continue;
    }

    const parsed = parseMaidataTXT(maidataText);
    if (!parsed.title && parsed.charts.length === 0) {
      console.warn(`⏭️  Skipping ${songId}: parsed empty`);
      continue;
    }

    const bgName = detectBgName(songDir);
    const hasMp3 = hasTrack(songDir);

    txSong(songId, songId, parsed, bgName, hasMp3);
    countSongs += 1;
    countCharts += parsed.charts.length;

    console.log(`✅ Indexed: ${songId} — ${parsed.title || '(no title)'} [${parsed.charts.map(c => c.level).join(', ')}]`);
  }

  console.log(`\n🎉 Done. Songs: ${countSongs}, Charts: ${countCharts}`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
