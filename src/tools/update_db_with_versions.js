// src/tools/update_db_with_versions.js
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import 'dotenv/config';
import { getDb } from '../config/db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const VERSIONS_PATH = path.join(__dirname, 'versions.json');

function ensureExists(p) {
  if (!fs.existsSync(p)) {
    console.error('Required file not found:', p);
    process.exit(1);
  }
}

async function main() {
  ensureExists(VERSIONS_PATH);
  const raw = fs.readFileSync(VERSIONS_PATH, 'utf-8');
  const parsed = JSON.parse(raw);
  const mapping = parsed.mapping || parsed; // support both {mapping:{}} or direct object

  const db = getDb();

  // Prepare the update statement. We'll update only rows matching folder_name OR title.
  const updateStmt = db.prepare(`
    UPDATE songs
    SET version_name = @version_name,
        version_index = @version_index
    WHERE folder_name = @folder_key OR title = @folder_key
  `);

  const selectSong = db.prepare(`SELECT id, title, folder_name, version_name FROM songs WHERE folder_name = @k OR title = @k`);

  const keys = Object.keys(mapping);
  let updated = 0;
  let notFound = 0;
  const ambiguous = [];

  const tx = db.transaction(() => {
    for (const folderName of keys) {
      const v = mapping[folderName];
      // try update
      const info = { version_name: v.version_name, version_index: v.version_index, folder_key: folderName };
      const result = updateStmt.run(info);
      if (result.changes === 0) {
        // nothing updated - record
        notFound++;
      } else {
        updated += result.changes;
      }

      // detect ambiguous (multiple songs matched)
      const matchedRows = selectSong.all({ k: folderName });
      if (matchedRows.length > 1) ambiguous.push({ folderName, matchedRows });
    }
  });

  tx();

  console.log(`✅ Version update complete. keys=${keys.length}, updated_total_rows=${updated}, notFound_keys=${notFound}`);
  if (ambiguous.length) {
    const out = path.join(__dirname, 'versions-ambiguous.json');
    fs.writeFileSync(out, JSON.stringify(ambiguous, null, 2), 'utf-8');
    console.warn(`⚠️ Found ${ambiguous.length} ambiguous matches (folderName matching multiple DB rows). See ${out}`);
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
