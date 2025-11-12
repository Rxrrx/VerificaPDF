import { Router } from 'express';
import fetch from 'node-fetch';

const router = Router();

router.get('/', (_req, res) => {
  res.json({ status: 'ok' });
});

// Helper endpoint so the proxy can check verifier health without 502s
router.get('/verifier-health', async (_req, res) => {
  const url = process.env.VERIFIER_URL || 'http://verifier:8000';
  try {
    const r = await fetch(`${url}/health`);
    if (!r.ok) throw new Error(`status ${r.status}`);
    const j = await r.json();
    res.json({ status: 'ok', upstream: j });
  } catch (e: any) {
    res.json({ status: 'degraded', error: e?.message || 'unreachable' });
  }
});

export default router;
