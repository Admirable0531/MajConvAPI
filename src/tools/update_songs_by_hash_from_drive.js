// src/tools/update_songs_by_hash_from_drive.js
// Usage:
//   node src/tools/update_songs_by_hash_from_drive.js [--insert-missing] [--replace-charts]
//   (make sure .env has DRIVE_ROOT_FOLDER_ID and Drive auth; same getDrive() as your downloader)
//
// What it does:
//  - scans Drive version folders (parseVersionFolder)
//  - for each song folder, computes SHA1(folderName) and SHA1(normalized-folderName) to match songs.id
//  - downloads maidata.txt only, parses with parseMaidataTXT
//  - updates songs row where id matches, setting folder_name, title (folderName), artist, version_name/index, created_at
//  - optionally replaces charts (if --replace-charts)
//  - optionally inserts missing song rows (if --insert-missing) — use with caution
//
// Always backup DB before running (script will create a timestamped backup automatically)
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import 'dotenv/config';

import { getDrive } from '../config/drive.js';
import { parseVersionFolder } from '../services/version.js';
import { parseMaidataTXT } from '../services/maidata.js';
import { getDb } from '../config/db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// CLI flags
const ARGS = process.argv.slice(2);
const INSERT_MISSING = ARGS.includes('--insert-missing');
const REPLACE_CHARTS = ARGS.includes('--replace-charts');

function sha1Hex(s) {
  return crypto.createHash('sha1').update(s, 'utf8').digest('hex');
}
function normalizeNFKC(s) {
  try { return String(s || '').normalize('NFKC'); } catch { return String(s || ''); }
}

// small helper to list children (foldersOnly optional)
async function listChildren(drive, parentId, foldersOnly = false) {
  const qParts = [`'${parentId}' in parents`, 'trashed=false'];
  if (foldersOnly) qParts.push(`mimeType='application/vnd.google-apps.folder'`);
  const out = [];
  let pageToken = undefined;
  do {
    const res = await drive.files.list({
      q: qParts.join(' and '),
      fields: 'nextPageToken, files(id, name, mimeType, modifiedTime, createdTime)',
      pageSize: 1000,
      pageToken
    });
    if (res && res.data && Array.isArray(res.data.files)) out.push(...res.data.files);
    pageToken = res.data.nextPageToken;
  } while (pageToken);
  return out;
}

async function downloadFileText(drive, fileId) {
  const res = await drive.files.get({ fileId, alt: 'media' }, { responseType: 'stream' });
  return await new Promise((resolve, reject) => {
    const bufs = [];
    res.data.on('data', ch => bufs.push(Buffer.isBuffer(ch) ? ch : Buffer.from(ch)));
    res.data.on('end', () => resolve(Buffer.concat(bufs).toString('utf8')));
    res.data.on('error', err => reject(err));
  });
}

function looksLikeMaidata(name = '') {
  if (!name) return false;
  return /^maidata(\.txt)?$/i.test(name.trim());
}

function isoFromDriveTime(s) {
  if (!s) return null;
  // Drive times are ISO already; return as-is
  return s;
}

async function main() {
  const ROOT = process.env.DRIVE_ROOT_FOLDER_ID;
  if (!ROOT) {
    console.error('DRIVE_ROOT_FOLDER_ID missing in .env');
    process.exit(1);
  }

  // Backup DB
  const DB_PATH = process.env.SQLITE_PATH || path.resolve(process.cwd(), 'data.sqlite');
  if (!fs.existsSync(DB_PATH)) {
    console.error('DB not found:', DB_PATH);
    process.exit(1);
  }
  const bakPath = DB_PATH + '.bak.' + Date.now();
  fs.copyFileSync(DB_PATH, bakPath);
  console.log(`Backup created: ${bakPath}`);

  const drive = await getDrive();
  const db = getDb();

  // Prepared statements
  const selectSongByIds = db.prepare(`SELECT id, title, folder_name FROM songs WHERE id IN (?, ?)`); // second param may be same as first
  const updateSong = db.prepare(`
    UPDATE songs
    SET title = @title,
        artist = @artist,
        version_name = @version_name,
        version_index = @version_index,
        folder_name = @folder_name,
        created_at = COALESCE(@created_at, created_at)
    WHERE id = @id
  `);
  const insertSong = db.prepare(`
    INSERT INTO songs (id, title, artist, version_name, version_index, folder_name, created_at)
    VALUES (@id, @title, @artist, @version_name, @version_index, @folder_name, @created_at)
  `);
  const delChartsForSong = db.prepare(`DELETE FROM charts WHERE song_id = ?`);
  const insertChart = db.prepare(`INSERT INTO charts (song_id, difficulty, level) VALUES (?, ?, ?)`);

  // list version folders
  const versions = await listChildren(drive, ROOT, true);
  console.log(`Found ${versions.length} top-level version folders (scanning canonical ones)`);
  let updated = 0, inserted = 0, skippedNoMatch = 0, processed = 0, chartsReplaced = 0, maidataMiss = 0;
  const seenHashes = new Set();

  for (const v of versions) {
    const pv = parseVersionFolder(v.name);
    if (!pv) {
      console.log(`⏭️  Skip version folder (non-canonical): ${v.name}`);
      continue;
    }
    const versionName = pv.name;
    const versionIndex = pv.index;
    console.log(`\n🔎 Processing version: [${versionIndex}] ${versionName}`);

    const songFolders = await listChildren(drive, v.id, true);
    for (const s of songFolders) {
      processed++;
      const folderName = s.name || '';
      // compute two hash variants: raw and NFKC-normalized
      const rawHash = sha1Hex(folderName);
      const normHash = sha1Hex(normalizeNFKC(folderName));
      // avoid processing same hash twice (due to duplicates across versions)
      if (seenHashes.has(rawHash) || seenHashes.has(normHash)) {
        console.warn(`⚠️  Duplicate folderName encountered (hash seen), skipping second occurrence: ${folderName}`);
        continue;
      }
      seenHashes.add(rawHash); seenHashes.add(normHash);

      // find maidata inside folder (metadata only)
      const files = await listChildren(drive, s.id, false);
      const maidataFile = files.find(f => looksLikeMaidata(f.name));
      if (!maidataFile) {
        maidataMiss++;
        console.warn(`  ⏭️  No maidata.txt in ${folderName} — skipping update (folder hash: ${rawHash})`);
        continue;
      }

      // get modifiedTime from file metadata (maidataFile.modifiedTime)
      const createdAt = isoFromDriveTime(maidataFile.modifiedTime || maidataFile.createdTime || null);

      // download maidata
      let maidataText = null;
      try {
        maidataText = await downloadFileText(drive, maidataFile.id);
      } catch (err) {
        console.warn(`  ❌ Failed to download maidata for ${folderName}: ${err.message || err}`);
        continue;
      }

      // parse maidata
      let parsed = null;
      try {
        parsed = parseMaidataTXT(maidataText || '');
      } catch (err) {
        console.warn(`  ⚠️  parseMaidataTXT failed for ${folderName}: ${err.message || err}`);
        parsed = { title: null, artist: null, charts: [] };
      }

      // find matching song row by id (rawHash or normHash)
      const row = selectSongByIds.get(rawHash, normHash);
      if (!row) {
        // no existing id matched
        if (INSERT_MISSING) {
          // insert new song row using folderName as title
          insertSong.run({
            id: rawHash,
            title: folderName,
            artist: parsed.artist || null,
            version_name: versionName,
            version_index: versionIndex,
            folder_name: folderName,
            created_at: createdAt
          });
          inserted++;
          console.log(`  ➕ Inserted new song (id=${rawHash}) ${folderName}`);
        } else {
          skippedNoMatch++;
          console.log(`  ⏭️  No DB row for id ${rawHash} (folder ${folderName}) — run with --insert-missing to add`);
        }
      } else {
        // update existing row
        const songId = row.id;
        updateSong.run({
          id: songId,
          title: folderName,            // user asked: use folder name as title
          artist: parsed.artist || null,
          version_name: versionName,
          version_index: versionIndex,
          folder_name: folderName,
          created_at: createdAt
        });
        updated++;
        console.log(`  ✅ Updated song id=${songId} => title="${folderName}" artist="${parsed.artist || ''}" version=[${versionIndex}] ${versionName}`);
        // replace charts if requested
        if (REPLACE_CHARTS) {
          try {
            delChartsForSong.run(songId);
            for (const c of (parsed.charts || [])) {
              insertChart.run(songId, c.difficulty, c.level);
            }
            chartsReplaced++;
            console.log(`     🔁 Replaced charts for ${songId} (${(parsed.charts||[]).length} entries)`);
          } catch (err) {
            console.warn(`     ⚠️ Failed to replace charts for ${songId}: ${err.message || err}`);
          }
        }
      }
    } // end songFolders
  } // end versions

  console.log('\n--- Done ---');
  console.log(`Processed folders: ${processed}`);
  console.log(`Updated rows: ${updated}`);
  console.log(`Inserted rows: ${inserted} (use --insert-missing)`);
  console.log(`Skipped (no maidata): ${maidataMiss}`);
  console.log(`Skipped (no matching id): ${skippedNoMatch}`);
  console.log(`Charts replaced: ${chartsReplaced}`);
  console.log(`DB backup at: ${bakPath}`);
}

main().catch(err => {
  console.error('Fatal error', err);
  process.exit(1);
});
