PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS songs (
  id            TEXT PRIMARY KEY,           -- sha1(folder name)
  title         TEXT,
  artist        TEXT,
  version_name  TEXT,
  version_index INTEGER,
  folder_name   TEXT,                       -- original folder name (display)
  created_at    DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS charts (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  song_id       TEXT NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
  difficulty    TEXT,                        -- e.g. "5" (you can map later)
  level         TEXT
);

-- NEW: Track each downloaded file for incremental sync
CREATE TABLE IF NOT EXISTS files (
  file_id       TEXT PRIMARY KEY,           -- Google Drive file ID
  song_id       TEXT NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
  name          TEXT,                       -- original file name
  modified_time TEXT,                       -- RFC3339 from Drive
  md5           TEXT,                       -- Drive md5Checksum (null for folders)
  local_path    TEXT,                       -- absolute path on disk
  created_at    DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_charts_song ON charts(song_id);
CREATE INDEX IF NOT EXISTS idx_songs_version ON songs(version_index);
CREATE INDEX IF NOT EXISTS idx_songs_title ON songs(title);
CREATE INDEX IF NOT EXISTS idx_files_song ON files(song_id);
