// src/tools/alter-chart-levels.js
import { getDb } from '../config/db.js';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Normalization rule: if level is numeric (e.g. "13.7"), decimal >= 0.6 => "13+" else "13"
// Skip existing "13+" values or non-numeric values.

function normalizeLevelValue(level) {
  if (!level || typeof level !== 'string') return level;
  const s = level.trim();
  if (/\+/.test(s)) return s.replace(/\s+/g, '');
  const n = parseFloat(s);
  if (!Number.isFinite(n)) return s;
  const base = Math.floor(n);
  const decimal = n - base;
  if (decimal >= 0.6) return `${base}+`;
  return `${base}`;
}

async function main() {
  const db = getDb();
  const rows = db.prepare('SELECT id, song_id, level FROM charts').all();
  const update = db.prepare('UPDATE charts SET level = ? WHERE id = ?');
  let changed = 0;
  for (const r of rows) {
    const newLevel = normalizeLevelValue(r.level);
    if (newLevel !== r.level) {
      update.run(newLevel, r.id);
      changed++;
    }
  }
  console.log(`✅ Updated ${changed} chart level(s).`);
}

main();
