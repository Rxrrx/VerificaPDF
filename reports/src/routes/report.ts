import { Router } from 'express';

const router = Router();

// POST /report { verificationId, data }
router.post('/report', (req, res) => {
  const { verificationId, data } = req.body || {};
  if (!verificationId) {
    return res.status(400).json({ error: 'verificationId_required' });
  }
  const now = new Date().toISOString();
  const summary = {
    ok: data?.ok ?? undefined,
    signatures: data?.signatures ?? undefined,
  };
  return res.json({
    verificationId,
    export: 'json',
    generatedAt: now,
    summary,
  });
});

export default router;

