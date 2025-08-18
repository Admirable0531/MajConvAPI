// src/app.js
import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { initSchema } from './config/db.js';
import syncRoutes from './routes/sync.routes.js';
import songsRoutes from './routes/songs.routes.js';
import metaRoutes from './routes/meta.routes.js';
import maichartRoutes from './routes/maichart.js';
import path from 'path';
import fs from 'fs';   // ✅ needed
import { fileURLToPath } from 'url';

const app = express();
app.use(cors());
app.use(express.json());
app.use(function (req, res, next) {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Headers", "Origin, X-Requested-With, Content-Type, Accept");
  next();
});

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Ensure DB tables exist
initSchema();

// Routes
// app.use('/api', syncRoutes);
app.use('/', songsRoutes);
app.use('/', metaRoutes);
app.use('/maichart', maichartRoutes);

//
// === Asset Fallbacks ===
//

// 🎵 track.mp3 → fallback to track.ogg
app.get('/:id/track.mp3', (req, res) => {
  const dir = path.join(__dirname, '../../resources', req.params.id);
  const mp3Path = path.join(dir, 'track.mp3');
  const oggPath = path.join(dir, 'track.ogg');

  if (fs.existsSync(mp3Path)) return res.sendFile(mp3Path);
  if (fs.existsSync(oggPath)) return res.sendFile(oggPath);

  res.status(404).send('Not found');
});

app.get('/:id/bg.png', (req, res) => {
  const dir = path.join(__dirname, '../../resources', req.params.id);
  const pngPath = path.join(dir, 'bg.png');
  const jpgPath = path.join(dir, 'bg.jpg');
  const placeholder = path.join(__dirname, '../../resources/placeholder.png');

  if (fs.existsSync(pngPath)) return res.sendFile(pngPath);
  if (fs.existsSync(jpgPath)) return res.sendFile(jpgPath);
  return res.sendFile(placeholder);
});

//
// Static fallback (must be LAST so custom routes win)
//
app.use('/', express.static(path.join(__dirname, '../../resources')));

const PORT = process.env.PORT || 5000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 API listening on http://0.0.0.0:${PORT}`);
});
