// src/services/downloader.js
import fs from 'fs';
import path from 'path';
import { getDrive } from '../config/drive.js';
import { parseVersionFolder } from './version.js';
import { parseMaidataTXT } from './maidata.js';
import { hashFolderName } from './hash.js';
import { getDb } from '../config/db.js';
import 'dotenv/config';

const RESOURCES_DIR = path.resolve(
  process.env.RESOURCES_DIR || path.join(process.env.HOME || '.', 'resources')
);

// filenames allowed (compare in lowercase)
const ALLOWED = new Set(['maidata.txt', 'bg.png', 'bg.jpg', 'track.mp3']);

function ensureDir(p) {
  fs.mkdirSync(p, { recursive: true });
}

/**
 * List all children (handles pagination). If foldersOnly true, returns only folders.
 * Returns an array of file objects with id,name,mimeType,modifiedTime,md5Checksum
 */
async function listChildren(drive, parentId, foldersOnly = false) {
  const qParts = [`'${parentId}' in parents`, 'trashed=false'];
  if (foldersOnly) qParts.push(`mimeType='application/vnd.google-apps.folder'`);

  const out = [];
  let pageToken = undefined;
  do {
    const res = await drive.files.list({
      q: qParts.join(' and '),
      fields: 'nextPageToken, files(id, name, mimeType, modifiedTime, md5Checksum)',
      pageSize: 1000,
      pageToken
    });
    if (res && res.data && Array.isArray(res.data.files)) out.push(...res.data.files);
    pageToken = res.data.nextPageToken;
  } while (pageToken);
  return out;
}

async function downloadFile(drive, fileId, destPath) {
  await new Promise((resolve, reject) => {
    const dest = fs.createWriteStream(destPath);
    drive.files
      .get({ fileId, alt: 'media' }, { responseType: 'stream' })
      .then(res => {
        res.data.on('end', resolve).on('error', reject).pipe(dest);
      })
      .catch(reject);
  });
}

export async function syncAll() {
  if (!process.env.DRIVE_ROOT_FOLDER_ID) {
    throw new Error('DRIVE_ROOT_FOLDER_ID missing in .env');
  }

  ensureDir(RESOURCES_DIR);
  const drive = await getDrive();
  const db = getDb();

  // --- prepared statements ---
  const upsertSong = db.prepare(`
    INSERT INTO songs (id, title, artist, version_name, version_index, folder_name)
    VALUES (@id, @title, @artist, @version_name, @version_index, @folder_name)
    ON CONFLICT(id) DO UPDATE SET
      title=COALESCE(excluded.title, songs.title),
      artist=COALESCE(excluded.artist, songs.artist),
      version_name=excluded.version_name,
      version_index=excluded.version_index,
      folder_name=excluded.folder_name
  `);

  const delChartsForSong = db.prepare(`DELETE FROM charts WHERE song_id = ?`);
  const insertChart = db.prepare(`INSERT INTO charts (song_id, difficulty, level) VALUES (?, ?, ?)`);

  const getFileMeta = db.prepare(`SELECT modified_time, md5, local_path FROM files WHERE file_id = ?`);
  const upsertFile = db.prepare(`
    INSERT INTO files (file_id, song_id, name, modified_time, md5, local_path)
    VALUES (@file_id, @song_id, @name, @modified_time, @md5, @local_path)
    ON CONFLICT(file_id) DO UPDATE SET
      modified_time = excluded.modified_time,
      md5           = excluded.md5,
      local_path    = excluded.local_path
  `);

  // Root version folders
  const ROOT = process.env.DRIVE_ROOT_FOLDER_ID;
  const versions = await listChildren(drive, ROOT, true);

  let versionsCount = 0, songsCount = 0, filesDownloaded = 0, filesSkipped = 0;

  for (const v of versions) {
    const parsedVersion = parseVersionFolder(v.name);
    if (!parsedVersion) {
      console.log(`⏭️  Skip folder (not a canonical version or explicitly ignored): ${v.name}`);
      continue;
    }
    const { name: versionName, index: versionIndex } = parsedVersion;
    versionsCount++;

    const songFolders = await listChildren(drive, v.id, true);

    for (const s of songFolders) {
      const songFolderName = s.name;
      const songFolderId = s.id;
      const songHash = hashFolderName(songFolderName);

      // Ensure song parent exists BEFORE inserting files (prevents FK errors)
      upsertSong.run({
        id: songHash,
        title: null,
        artist: null,
        version_name: versionName,
        version_index: versionIndex,
        folder_name: songFolderName
      });

      const localSongDir = path.join(RESOURCES_DIR, songHash);
      ensureDir(localSongDir);

      const files = await listChildren(drive, songFolderId, false);

      // We'll only re-parse charts when maidata.txt is downloaded/changed in this run
      let maidataText = null;
      let maidataWasDownloaded = false;

      for (const f of files) {
        const lower = (f.name || '').toLowerCase();
        if (!ALLOWED.has(lower)) continue;

        const destPath = path.join(localSongDir, lower);

        // DB row for this Drive file (if present)
        const fileMetaRow = getFileMeta.get(f.id);

        const unchanged =
          fileMetaRow &&
          fileMetaRow.modified_time === (f.modifiedTime || null) &&
          (f.md5Checksum ? fileMetaRow.md5 === f.md5Checksum : true) &&
          fileMetaRow.local_path &&
          fs.existsSync(fileMetaRow.local_path);

        if (unchanged) {
          filesSkipped++;
          if (lower === 'maidata.txt') {
            try {
              maidataText = fs.readFileSync(fileMetaRow.local_path, 'utf8');
            } catch (e) {
              // fallback: attempt to re-download
              console.warn(`⚠️ failed reading cached maidata at ${fileMetaRow.local_path}, will re-download`);
            }
          }
          continue;
        }

        // Download new or changed file
        try {
          await downloadFile(drive, f.id, destPath);
          filesDownloaded++;
          console.log(`⬇️  Downloaded: [${versionName}] ${songFolderName} / ${f.name}`);
        } catch (err) {
          console.error(`❌ Failed to download ${f.name} from ${songFolderName}:`, err.message || err);
          continue; // don't abort entire sync on single file failure
        }

        if (lower === 'maidata.txt') {
          try {
            maidataText = fs.readFileSync(destPath, 'utf8');
            maidataWasDownloaded = true;
          } catch (e) {
            console.warn(`⚠️ downloaded maidata but couldn't read it: ${destPath}`);
          }
        }

        // Upsert file record (parent song exists because we ensured it before)
        upsertFile.run({
          file_id: f.id,
          song_id: songHash,
          name: f.name,
          modified_time: f.modifiedTime || null,
          md5: f.md5Checksum || null,
          local_path: destPath
        });
      } // end files loop

      // If we have maidata text (downloaded or read from cache), parse and update DB
      let title = null, artist = null, charts = [];
      if (maidataText) {
        try {
          const parsed = parseMaidataTXT(maidataText);
          title = parsed.title;
          artist = parsed.artist;
          charts = parsed.charts || [];
        } catch (err) {
          console.warn(`⚠️ Failed to parse maidata for ${songFolderName}:`, err.message || err);
        }
      }

      // Update song record: if we didn't download maidata this run, we pass nulls so we don't overwrite valid existing title/artist
      upsertSong.run({
        id: songHash,
        title: maidataWasDownloaded ? title : null,
        artist: maidataWasDownloaded ? artist : null,
        version_name: versionName,
        version_index: versionIndex,
        folder_name: songFolderName
      });

      // Replace charts only if maidata was downloaded/updated this run
      if (maidataWasDownloaded) {
        delChartsForSong.run(songHash);
        for (const c of charts) {
          insertChart.run(songHash, c.difficulty, c.level);
        }
      }

      songsCount++;
    } // end song folder loop
  } // end version loop

  console.log(`✅ Sync finished. versions=${versionsCount}, songs=${songsCount}, filesDownloaded=${filesDownloaded}, filesSkipped=${filesSkipped}`);
  return { versions: versionsCount, songs: songsCount, downloaded: filesDownloaded, skipped: filesSkipped };
}
