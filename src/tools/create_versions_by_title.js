// src/tools/create_versions_by_title.js
//
// Usage:
//   node src/tools/create_versions_by_title.js
//
// Requirements:
//   - .env must contain DRIVE_ROOT_FOLDER_ID and your existing Drive auth (same as getDrive()).
//   - Uses your project's getDrive() and parseVersionFolder() and parseMaidataTXT() helpers.
// Output:
//   - src/tools/versions_by_title.json         (mapping: maidata title -> {version_name,version_index,folder_name})
//   - src/tools/versions_by_title-duplicates.json  (list of duplicate title entries found in multiple versions)

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import 'dotenv/config';

import { getDrive } from '../config/drive.js';
import { parseVersionFolder } from '../services/version.js';
import { parseMaidataTXT } from '../services/maidata.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const OUT_PATH = path.join(__dirname, 'versions_by_title.json');
const OUT_DUP = path.join(__dirname, 'versions_by_title-duplicates.json');

if (!process.env.DRIVE_ROOT_FOLDER_ID) {
  console.error('DRIVE_ROOT_FOLDER_ID must be set in .env');
  process.exit(1);
}

// list children with pagination
async function listChildren(drive, parentId, foldersOnly = false) {
  const q = [`'${parentId}' in parents`, 'trashed=false'];
  if (foldersOnly) q.push(`mimeType='application/vnd.google-apps.folder'`);
  const files = [];
  let pageToken = undefined;
  do {
    const res = await drive.files.list({
      q: q.join(' and '),
      fields: 'nextPageToken, files(id, name, mimeType)',
      pageSize: 1000,
      pageToken
    });
    if (res && res.data && Array.isArray(res.data.files)) files.push(...res.data.files);
    pageToken = res.data.nextPageToken;
  } while (pageToken);
  return files;
}

// download text small file
async function downloadFileText(drive, fileId) {
  const res = await drive.files.get({ fileId, alt: 'media' }, { responseType: 'stream' });
  return await new Promise((resolve, reject) => {
    const bufs = [];
    res.data.on('data', chunk => bufs.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    res.data.on('end', () => resolve(Buffer.concat(bufs).toString('utf8')));
    res.data.on('error', err => reject(err));
  });
}

// tolerant filename match for maidata
function looksLikeMaidata(name = '') {
  if (!name) return false;
  const n = name.trim().toLowerCase();
  // accept "maidata.txt", "maidata", maybe "maidata.TXT" etc.
  return /^maidata(\.txt)?$/i.test(n);
}

async function main() {
  const ROOT = process.env.DRIVE_ROOT_FOLDER_ID;
  const drive = await getDrive();

  console.log('Listing top-level version folders...');
  const versions = await listChildren(drive, ROOT, true);

  const mapping = Object.create(null);      // title -> { version_name, version_index, folder_name }
  const duplicates = [];                    // { title, existing, extra }

  let totalVersions = 0;
  let totalSongs = 0;
  let foundMaidata = 0;
  let failedDownloads = 0;

  for (const v of versions) {
    const parsed = parseVersionFolder(v.name);
    if (!parsed) {
      console.log(`⏭️  Skip non-canonical version folder: "${v.name}"`);
      continue;
    }
    totalVersions++;
    const versionName = parsed.name;
    const versionIndex = parsed.index;
    console.log(`\n🔎 Scanning version [${versionIndex}] ${versionName}`);

    // list song subfolders
    const songFolders = await listChildren(drive, v.id, true);
    console.log(`  Found ${songFolders.length} child folders in ${v.name}`);

    for (const s of songFolders) {
      totalSongs++;
      const songFolderName = s.name;
      try {
        const files = await listChildren(drive, s.id, false);
        // try find maidata file (case-insensitive)
        const maidataFile = files.find(f => looksLikeMaidata(f.name));
        if (!maidataFile) {
          // no maidata found — skip
          // console.warn(`    ⏭️  ${songFolderName} has no maidata file`);
          continue;
        }

        // download maidata.txt (small)
        let maidataText = null;
        try {
          maidataText = await downloadFileText(drive, maidataFile.id);
          foundMaidata++;
        } catch (err) {
          failedDownloads++;
          console.warn(`    ⚠️ failed to download maidata for ${songFolderName}: ${err.message || err}`);
          continue;
        }

        // parse maidata title using your parser (robust)
        const parsedM = parseMaidataTXT(maidataText || '');
        const title = parsedM.title || null;

        if (!title || title.trim() === '') {
          // if &title absent, fallback to folder name (less ideal)
          // We'll skip such cases because DB titles are from &title; but keep note.
          console.warn(`    ⚠️ maidata has no &title for ${songFolderName} (skipping)`);
          continue;
        }

        const existing = mapping[title];
        if (existing) {
          // duplicate title found in two (or more) versions
          duplicates.push({
            title,
            existing,
            extra: { version_name: versionName, version_index: versionIndex, folder_name: songFolderName }
          });
          // keep first mapping, but still record duplicate
        } else {
          mapping[title] = { version_name: versionName, version_index: versionIndex, folder_name: songFolderName };
        }
      } catch (err) {
        console.error(`    ❌ Error scanning ${songFolderName}:`, err.message || err);
      }
    } // for each song
  } // for each version

  // write outputs
  fs.writeFileSync(OUT_PATH, JSON.stringify({ generated_at: (new Date()).toISOString(), mapping }, null, 2), 'utf-8');
  console.log(`\n✅ Wrote mapping for ${Object.keys(mapping).length} titles -> ${OUT_PATH}`);

  if (duplicates.length) {
    fs.writeFileSync(OUT_DUP, JSON.stringify(duplicates, null, 2), 'utf-8');
    console.warn(`⚠️ Found ${duplicates.length} duplicate title(s) across versions. See ${OUT_DUP}`);
  } else {
    console.log('No duplicates found across versions (by &title).');
  }

  console.log(`\nSummary: versions=${totalVersions}, songFoldersScanned=${totalSongs}, maidataDownloaded=${foundMaidata}, failedDownloads=${failedDownloads}`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
