// tools/sync-drive-ogg.js
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { pipeline } from "stream/promises";
import Database from "better-sqlite3";
import crypto from "crypto";

/** Resolve project paths */
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, "..");
const RESOURCES_DIR = path.join(PROJECT_ROOT, "resources");
const SQLITE_PATH = path.join("data.sqlite");

/** Load modules that may live in either /config or /src/config and /services or /src/services */
let getDrive, parseVersionFolder, parseMaidataTXT;
try {
  ({ getDrive } = await import("../config/drive.js"));
} catch {
  ({ getDrive } = await import("../src/config/drive.js"));
}
try {
  ({ parseVersionFolder } = await import("../services/version.js"));
} catch {
  ({ parseVersionFolder } = await import("../src/services/version.js"));
}
try {
  ({ parseMaidataTXT } = await import("../services/maidata.js"));
} catch {
  ({ parseMaidataTXT } = await import("../src/services/maidata.js"));
}

/** --- CONFIG --- **/
const ROOT_DRIVE_FOLDER = process.env.DRIVE_ROOT_ID || "1NiZ9rL19qKLqt0uNcP5tIqc0fUrksAPs";
const DRY_RUN = process.argv.includes("--dry-run");         // no file writes / no DB updates
const VERBOSE = process.argv.includes("--verbose") || process.argv.includes("-v");

/** --- HELPERS --- **/
const log = (...a) => console.log(...a);
const vlog = (...a) => VERBOSE && console.log(...a);

function ensureDir(p) {
  if (!fs.existsSync(p)) fs.mkdirSync(p, { recursive: true });
}

const sha1 = (s) => crypto.createHash("sha1").update(s, "utf8").digest("hex");

/**
 * Compute ID from &title exactly as in your original hash function (raw UTF-8, no normalization).
 * If a local folder already exists under a different normalization (NFC/NFD), prefer that to avoid dupes.
 */
function idFromTitleWithLocalFallback(title) {
  // 1) strict/raw (matches your original hashFolderName)
  const raw = title;
  const rawHash = sha1(raw);
  const rawDir = path.join(RESOURCES_DIR, rawHash);
  if (fs.existsSync(rawDir)) return rawHash;

  // 2) if a local dir already exists for other normalization, use it (no *new* IDs get changed)
  const nfcHash = sha1(title.normalize("NFC"));
  const nfdHash = sha1(title.normalize("NFD"));
  if (fs.existsSync(path.join(RESOURCES_DIR, nfcHash))) return nfcHash;
  if (fs.existsSync(path.join(RESOURCES_DIR, nfdHash))) return nfdHash;

  // 3) default to raw (strict) for creating new IDs
  return rawHash;
}

async function listChildren(drive, parentId) {
  const files = [];
  let pageToken = undefined;
  do {
    const { data } = await drive.files.list({
      q: `'${parentId}' in parents and trashed=false`,
      fields: "nextPageToken, files(id, name, mimeType)",
      pageSize: 1000,
      pageToken,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
      corpora: "allDrives",
    });
    files.push(...(data.files || []));
    pageToken = data.nextPageToken;
  } while (pageToken);
  return files;
}

async function downloadFileToString(drive, fileId) {
  const { data } = await drive.files.get(
    { fileId, alt: "media" },
    { responseType: "arraybuffer" }
  );
  return Buffer.from(data).toString("utf8");
}

async function downloadFileToPath(drive, fileId, outPath) {
  const res = await drive.files.get(
    { fileId, alt: "media" },
    { responseType: "stream" }
  );
  await pipeline(res.data, fs.createWriteStream(outPath));
}

function openDb() {
  if (!fs.existsSync(SQLITE_PATH)) {
    log(`⚠️ SQLite not found at ${SQLITE_PATH}. Running without DB updates.`);
    return null;
  }
  return new Database(SQLITE_PATH);
}

function getDbMissingMap(db) {
  // songs missing version_name or version_index
  const rows = db.prepare(
    `SELECT id, version_name, version_index, folder_name
     FROM songs
     WHERE (version_name IS NULL OR version_name = '')
        OR (version_index IS NULL OR version_index = '')`
  ).all();

  const missing = new Map();
  for (const r of rows) missing.set(r.id, r);
  return missing;
}

function updateDbIfMissing(db, id, version_name, version_index, folder_name) {
  if (!db) return;
  const row = db.prepare(
    `SELECT id, version_name, version_index, folder_name FROM songs WHERE id = ?`
  ).get(id);
  if (!row) {
    vlog(`  ↳ DB row not found for ${id} (skipping update)`);
    return;
  }

  const needVersionName  = !row.version_name || row.version_name === "";
  const needVersionIndex = row.version_index === null || row.version_index === "" || Number.isNaN(+row.version_index);
  const needFolderName   = !row.folder_name || row.folder_name === "";

  if (!needVersionName && !needVersionIndex && !needFolderName) return;

  if (DRY_RUN) {
    log(`  [DRY] Would update DB for ${id}: vName="${version_name}", vIndex=${version_index}, folder="${folder_name}"`);
    return;
  }

  const tx = db.transaction(() => {
    if (needVersionName) {
      db.prepare(`UPDATE songs SET version_name = ? WHERE id = ?`).run(version_name, id);
    }
    if (needVersionIndex) {
      db.prepare(`UPDATE songs SET version_index = ? WHERE id = ?`).run(version_index, id);
    }
    if (needFolderName) {
      db.prepare(`UPDATE songs SET folder_name = ? WHERE id = ?`).run(folder_name, id);
    }
  });
  tx();
  vlog(`  ✅ DB updated for ${id}`);
}

/** --- MAIN --- **/
async function main() {
  const drive = await getDrive();
  ensureDir(RESOURCES_DIR);

  const db = openDb();
  const missingMap = db ? getDbMissingMap(db) : new Map();

  log("🔎 Listing top-level folders on Drive…");
  const top = await listChildren(drive, ROOT_DRIVE_FOLDER);

  // Skip the three special folders entirely
  const SKIP_REGEX = [
    /^\s*legacy_maidata\s*\(DO NOT DOWNLOAD\)\s*$/i,
    /^\s*\d+(?:\.\d+)?A?\.\s*KALEIDXSCOPE\s+Playlists\s*$/i,
    /^\s*02\.5\.\s*舞萌中国\s*$/i,
  ];

  // Version-level folders (only recognized versions)
  const versionFolders = top.filter(
    (f) =>
      f.mimeType === "application/vnd.google-apps.folder" &&
      !SKIP_REGEX.some((rx) => rx.test(f.name)) &&
      parseVersionFolder(f.name)
  );

  log(`📁 Found ${versionFolders.length} version folders to scan.`);

  for (const vf of versionFolders) {
    const vMeta = parseVersionFolder(vf.name);
    if (!vMeta) continue;

    log(`\n=== ▶ Version: ${vMeta.name} [${vMeta.index}] — "${vf.name}" ===`);
    const songFolders = (await listChildren(drive, vf.id)).filter(
      (f) => f.mimeType === "application/vnd.google-apps.folder"
    );
    vlog(`Found ${songFolders.length} song folders under "${vf.name}"`);

    for (const sf of songFolders) {
      try {
        const files = await listChildren(drive, sf.id);

        const maidata = files.find((f) => /^maidata\.txt$/i.test(f.name));
        if (!maidata) {
          vlog(`  • ${sf.name}: no maidata.txt (skip)`);
          continue;
        }

        // Parse &title (the ONLY source of truth for hashing)
        const maidataText = await downloadFileToString(drive, maidata.id);
        const meta = parseMaidataTXT(maidataText);
        const title = meta.title?.trim();
        if (!title) {
          vlog(`  • ${sf.name}: maidata has no &title (skip)`);
          continue;
        }

        const songId = idFromTitleWithLocalFallback(title);
        const localDir = path.join(RESOURCES_DIR, songId);
        if (!DRY_RUN) ensureDir(localDir);

        // Download track.ogg if present
        const ogg = files.find((f) => /^track\.ogg$/i.test(f.name));
        if (ogg) {
          const outPath = path.join(localDir, "track.ogg");
          if (!DRY_RUN) await downloadFileToPath(drive, ogg.id, outPath);
          log(`  🎧 track.ogg → ${path.relative(PROJECT_ROOT, outPath)}${DRY_RUN ? " [DRY]" : ""}`);
        } else {
          vlog(`  • ${sf.name}: no track.ogg`);
        }

        // Fill DB fields if missing
        if (missingMap.has(songId) || db) {
          updateDbIfMissing(db, songId, vMeta.name, vMeta.index, sf.name);
          missingMap.delete(songId);
        }
      } catch (err) {
        console.error(`  ⚠️ Error processing "${sf.name}":`, err.message);
      }
    }
  }

  log("\n✅ Done.");
  if (db) db.close();
}

main().catch((e) => {
  console.error("Fatal:", e);
  process.exit(1);
});
