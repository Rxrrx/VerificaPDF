import { Router } from 'express';
import multer from 'multer';
import { verifyFile } from '../services/verifierClient';
import { pool } from '../db';
import { v4 as uuidv4 } from 'uuid';

const MAX_UPLOAD_MB = parseInt(process.env.MAX_UPLOAD_MB || '10', 10);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024 },
});

const router = Router();

// GET /verifications/:id → registro
router.get('/verifications/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const result = await pool.query('SELECT id, created_at, file_sha256, ok, result_summary FROM verifications WHERE id = $1', [id]);
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'not_found' });
    }
    return res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'internal_error' });
  }
});

// POST /verify (multipart/form-data: file)
router.post('/verify', upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'file_required' });
  }
  try {
    const fileBuffer = req.file.buffer;
    const filename = req.file.originalname || 'upload.pdf';

    const verifierResult = await verifyFile(fileBuffer, filename);

    const id = uuidv4();
    const summary: any = {
      signatures: verifierResult.signatures,
      chainValidated: verifierResult.chainValidated,
      ocspChecked: verifierResult.ocspChecked,
    };
    if ((verifierResult as any).note) summary.note = (verifierResult as any).note;
    if ((verifierResult as any).message) summary.message = (verifierResult as any).message;
    if ((verifierResult as any).error) summary.error = (verifierResult as any).error;
    if ((verifierResult as any).timestamps) summary.timestamps = (verifierResult as any).timestamps;
    if ((verifierResult as any).debug) summary.debug = (verifierResult as any).debug;

    // MVP policy: ok=true si hay al menos una firma íntegra (intact=true),
    // a menos que REQUIRE_TRUST=true (entonces exige intact && trusted)
    const requireTrust = (process.env.REQUIRE_TRUST || 'false').toLowerCase() === 'true';
    const sigs: any[] = Array.isArray((verifierResult as any).signatures) ? (verifierResult as any).signatures : [];
    const okComputed = requireTrust
      ? sigs.some((s) => s && s.intact === true && s.trusted === true)
      : sigs.some((s) => s && s.intact === true);

    await pool.query(
      'INSERT INTO verifications (id, file_sha256, ok, result_summary) VALUES ($1, $2, $3, $4::jsonb)',
      [id, verifierResult.hash, okComputed, JSON.stringify(summary)]
    );

    return res.json({ verificationId: id, ok: okComputed, summary, degraded: verifierResult.degraded === true });
  } catch (err: any) {
    console.error(err);
    return res.status(502).json({ error: 'verification_failed', message: err?.message || 'failed' });
  }
});

export default router;
