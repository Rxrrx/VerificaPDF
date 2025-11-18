import { Router } from 'express';
import multer from 'multer';
import fetch from 'node-fetch';
import { requireAdmin } from '../services/auth';
import { pool } from '../db';
import { verifyFile } from '../services/verifierClient';
import { pool } from '../db';

const router = Router();

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: (parseInt(process.env.MAX_UPLOAD_MB || '10', 10)) * 1024 * 1024 } });
const VERIFIER_URL = process.env.VERIFIER_URL || 'http://verifier:8000';

router.post('/sign', requireAdmin, upload.single('file'), async (req, res) => {
  const profile = (req.query.profile as string) || 'trusted_basic';
  if (!req.file) return res.status(400).json({ error: 'file_required' });
  try {
    const filename = req.file.originalname || 'document.pdf';
    const outName = filename.replace(/\.pdf$/i, '') + `-signed-${profile}.pdf`;
    const r = await fetch(`${VERIFIER_URL}/sign?profile=${encodeURIComponent(profile)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/pdf' },
      body: req.file.buffer,
    });
    if (!r.ok) {
      const text = await r.text().catch(() => '');
      return res.status(502).json({ error: 'sign_failed', message: text || r.statusText });
    }

    // Buffer the signed PDF to:
    // 1) persist signer certificate fingerprint in DB (for trusted_* profiles)
    // 2) then return the file to the client
    const buf = await (r as any).buffer();

    try {
      if (profile.startsWith('trusted_')) {
        const vr: any = await verifyFile(buf, outName);
        const sigs: any[] = Array.isArray(vr?.signatures) ? vr.signatures : [];
        const first = sigs.find((s) => s && typeof s.fingerprintSha256 === 'string');
        if (first && first.fingerprintSha256) {
          const fp = String(first.fingerprintSha256);
          const subject = String(first.subject || 'Desconocido');
          await pool.query(
            `INSERT INTO trusted_signers (fingerprint_sha256, subject, added_by)
             VALUES ($1, $2, $3)
             ON CONFLICT (fingerprint_sha256) DO UPDATE SET subject = EXCLUDED.subject`,
            [fp, subject, (req as any).user?.id || null]
          );
        }
      }
    } catch (e) {
      // best-effort; do not block file delivery
      console.error('Failed to persist signer fingerprint', e);
    }

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${outName}"`);
    return res.end(buf);
  } catch (e: any) {
    console.error(e);
    return res.status(500).json({ error: 'internal_error', message: e?.message || 'error' });
  }
});

// --- Admin: trusted signers management ---
router.get('/trusted-signers', requireAdmin, async (_req, res) => {
  try {
    const r = await pool.query(
      `SELECT ts.fingerprint_sha256, ts.subject, ts.issuer, ts.serial, ts.created_at,
              ts.added_by, u.email AS added_by_email
       FROM trusted_signers ts
       LEFT JOIN users u ON u.id = ts.added_by
       ORDER BY ts.created_at DESC LIMIT 1000`
    );
    res.json(r.rows);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'internal_error' });
  }
});

router.post('/trusted-signers', requireAdmin, async (req, res) => {
  try {
    const { fingerprint, subject } = req.body || {};
    const fp = String(fingerprint || '').trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(fp)) return res.status(400).json({ error: 'invalid_fingerprint' });
    const subj = subject ? String(subject).trim() : null;
    const userId = (req as any).user?.id || null;
    await pool.query(
      `INSERT INTO trusted_signers (fingerprint_sha256, subject, added_by)
       VALUES ($1, $2, $3)
       ON CONFLICT (fingerprint_sha256) DO UPDATE SET subject = COALESCE(EXCLUDED.subject, trusted_signers.subject)`,
      [fp, subj, userId]
    );
    res.json({ ok: true, fingerprint: fp });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'internal_error' });
  }
});

router.delete('/trusted-signers/:fp', requireAdmin, async (req, res) => {
  try {
    const fp = String(req.params.fp || '').trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(fp)) return res.status(400).json({ error: 'invalid_fingerprint' });
    await pool.query('DELETE FROM trusted_signers WHERE fingerprint_sha256 = $1', [fp]);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'internal_error' });
  }
});

export default router;
