// routes/maichart.js
import express from 'express';
import path from 'path';
const router = express.Router();
const RESOURCES_DIR = path.resolve(
  process.env.RESOURCES_DIR || path.join(process.env.HOME || '.', 'resources')
);

router.get('/:songId/maidata.txt', (req, res) => {
  const p = path.join(RESOURCES_DIR, req.params.songId, 'maidata.txt');
  res.sendFile(p);
});
router.get('/:songId/track', (req, res) => {
  const p = path.join(RESOURCES_DIR, req.params.songId, 'track.mp3');
  res.sendFile(p);
});
router.get('/:songId/image', (req, res) => {
  const p1 = path.join(RESOURCES_DIR, req.params.songId, 'bg.png');
  const p2 = path.join(RESOURCES_DIR, req.params.songId, 'bg.jpg');
  if (fs.existsSync(p1)) return res.sendFile(p1);
  if (fs.existsSync(p2)) return res.sendFile(p2);
  res.status(404).end();
});
router.get('/:songId/video', (req, res) => {
  const p = path.join(RESOURCES_DIR, req.params.songId, 'pv.mp4');
  if (fs.existsSync(p)) return res.sendFile(p);
  res.status(404).end();
});
export default router;
