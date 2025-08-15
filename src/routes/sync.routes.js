// src/routes/sync.routes.js
import { Router } from 'express';
import { syncAll } from '../services/downloader.js';

const router = Router();

router.post('/sync', async (_req, res) => {
  try {
    const result = await syncAll();
    res.json({ ok: true, ...result });
  } catch (e) {
    console.error(e);
    res.status(500).json({ ok: false, error: e.message });
  }
});

export default router;
