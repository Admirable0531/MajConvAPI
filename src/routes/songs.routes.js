// src/routes/songs.routes.js
import { Router } from 'express';
import { getDb } from '../config/db.js';

const router = Router();

// GET /api/songs?title=&version=&difficulty=&level=
router.get('/songs', (req, res) => {
  const db = getDb();
  const { title, version, difficulty, level } = req.query;

  const where = [];
  const params = {};

  if (title) {
    where.push('LOWER(s.title) LIKE LOWER(@title)');
    params.title = `%${title}%`;
  }
  if (version) {
    if (/^\d+$/.test(version)) {
      where.push('s.version_index = @vindex');
      params.vindex = parseInt(version, 10);
    } else {
      where.push('LOWER(s.version_name) = LOWER(@version)');
      params.version = version;
    }
  }
  // For difficulty/level, use EXISTS so we still group by song
  if (difficulty) {
    where.push(`EXISTS (
      SELECT 1 FROM charts c2 WHERE c2.song_id = s.id AND LOWER(c2.difficulty) = LOWER(@difficulty)
    )`);
    params.difficulty = difficulty.toString();
  }
  if (level) {
    where.push(`EXISTS (
      SELECT 1 FROM charts c2 WHERE c2.song_id = s.id AND LOWER(c2.level) = LOWER(@level)
    )`);
    params.level = level.toString();
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const sql = `
    SELECT
      s.id AS song_id,
      s.title,
      s.artist,
      s.version_name,
      s.version_index,
      s.folder_name,
      GROUP_CONCAT(c.difficulty || '::' || c.level, '||') AS charts_raw
    FROM songs s
    LEFT JOIN charts c ON c.song_id = s.id
    ${whereSql}
    GROUP BY s.id
    ORDER BY s.version_index, s.title COLLATE NOCASE ASC
  `;

  const rows = db.prepare(sql).all(params);

  // Parse charts_raw into array of { difficulty, level }
  const out = rows.map(r => {
    const charts = [];
    if (r.charts_raw) {
      for (const chunk of r.charts_raw.split('||')) {
        const [difficultyVal, levelVal] = chunk.split('::');
        charts.push({
          difficulty: difficultyVal ?? null,
          level: levelVal ?? null
        });
      }
    }
    // keep backward-compatible top-level difficulty/level: first chart if any
    const first = charts[0] || {};
    return {
      song_id: r.song_id,
      title: r.title,
      artist: r.artist,
      version_name: r.version_name,
      version_index: r.version_index,
      folder_name: r.folder_name,
      charts,
      difficulty: first.difficulty || null,
      level: first.level || null
    };
  });

  res.json(out);
});

export default router;
