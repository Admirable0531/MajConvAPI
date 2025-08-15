// src/tools/create_versions_json_from_drive.js
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import 'dotenv/config';

import { getDrive } from '../config/drive.js';
import { parseVersionFolder } from '../services/version.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// output path (can change)
const OUT_PATH = path.join(__dirname, 'versions.json');

// helper: list children with pagination (foldersOnly optional)
async function listChildren(drive, parentId, foldersOnly = false) {
  const q = [`'${parentId}' in parents`, 'trashed=false'];
  if (foldersOnly) q.push(`mimeType='application/vnd.google-apps.folder'`);
  const files = [];
  let pageToken = undefined;
  do {
    const res = await drive.files.list({
      q: q.join(' and '),
      fields: 'nextPageToken, files(id,name,mimeType)',
      pageSize: 1000,
      pageToken
    });
    if (res && res.data && Array.isArray(res.data.files)) files.push(...res.data.files);
    pageToken = res.data.nextPageToken;
  } while (pageToken);
  return files;
}

async function main() {
  const ROOT = process.env.DRIVE_ROOT_FOLDER_ID;
  if (!ROOT) {
    console.error('DRIVE_ROOT_FOLDER_ID missing in .env — set the root folder id for the drive tree.');
    process.exit(1);
  }

  console.log('Connecting to Google Drive (metadata only)...');
  const drive = await getDrive();

  console.log('Listing top-level version folders...');
  const versionFolders = await listChildren(drive, ROOT, true);

  const mapping = Object.create(null); // folderName -> { version_name, version_index }
  const duplicates = [];

  for (const v of versionFolders) {
    const parsed = parseVersionFolder(v.name);
    if (!parsed) {
      console.log(`⏭️  Skip non-canonical version folder: "${v.name}"`);
      continue;
    }
    const { name: versionName, index: versionIndex } = parsed;
    console.log(`Scanning version: [${versionIndex}] ${versionName} (id=${v.id})`);

    // list song folders under this version
    const songFolders = await listChildren(drive, v.id, true);
    for (const s of songFolders) {
      const songFolderName = s.name;
      if (!songFolderName) continue;

      if (mapping[songFolderName]) {
        // collision - same folder name appears in multiple versions
        duplicates.push({ folderName: songFolderName, existing: mapping[songFolderName], extra: { version_name: versionName, version_index: versionIndex } });
        // we will *not* overwrite the first one; we keep the first discovered mapping.
        continue;
      }

      mapping[songFolderName] = { version_name: versionName, version_index: versionIndex };
    }
  }

  // write file
  fs.writeFileSync(OUT_PATH, JSON.stringify({ generated_at: (new Date()).toISOString(), mapping }, null, 2), 'utf-8');
  console.log(`✅ Wrote ${Object.keys(mapping).length} mappings to ${OUT_PATH}`);
  if (duplicates.length) {
    const dupPath = path.join(__dirname, 'versions-duplicates.json');
    fs.writeFileSync(dupPath, JSON.stringify(duplicates, null, 2), 'utf-8');
    console.warn(`⚠️  Found ${duplicates.length} duplicate folder-names across versions. See ${dupPath}`);
  }
  console.log('Done.');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
