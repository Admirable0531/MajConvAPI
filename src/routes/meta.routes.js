// src/routes/meta.routes.js
import { Router } from 'express';
import { getDb } from '../config/db.js';

const router = Router();

// GET /api/meta
// Returns { versions: [..], difficulties: [..] }
router.get('/meta', (req, res) => {
  const db = getDb();

  // versions ordered by version_index
  const versionsRows = db.prepare(`
    SELECT version_index, version_name
    FROM songs
    WHERE version_name IS NOT NULL
    GROUP BY version_index, version_name
    ORDER BY version_index ASC
  `).all();

  const versions = versionsRows.map(r => r.version_name);

  // unique difficulties from charts (string values)
  const difficultiesRows = db.prepare(`
    SELECT DISTINCT difficulty FROM charts WHERE difficulty IS NOT NULL
  `).all();

  // try numeric sort if possible
  const difficulties = difficultiesRows
    .map(r => String(r.difficulty))
    .filter(Boolean)
    .sort((a, b) => {
      const na = parseInt(a) || 0;
      const nb = parseInt(b) || 0;
      if (na !== nb) return na - nb;
      return a.localeCompare(b);
    });

  res.json({ versions, difficulties });
});

export default router;
