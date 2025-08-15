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
app.use('/', express.static(path.join(__dirname, '../../resources')));

const PORT = process.env.PORT || 5000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 API listening on http://0.0.0.0:${PORT}`);
});
