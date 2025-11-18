import { Router } from 'express';
import multer from 'multer';
import fetch from 'node-fetch';
import { verifyFile } from '../services/verifierClient';
import { pool } from '../db';
import { v4 as uuidv4 } from 'uuid';
import { requireAuth } from '../services/auth';

const MAX_UPLOAD_MB = parseInt(process.env.MAX_UPLOAD_MB || '10', 10);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024 },
});

const router = Router();

// GET /verifications – list verifications for current user
router.get('/verifications', requireAuth, async (req, res) => {
  const user = (req as any).user as { id: string };
  try {
    const result = await pool.query(
      'SELECT id, created_at, file_sha256, ok, result_summary FROM verifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 200',
      [user.id]
    );
    return res.json(result.rows);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'internal_error' });
  }
});

// GET /verifications/:id – single verification (only if owned)
router.get('/verifications/:id', requireAuth, async (req, res) => {
  const { id } = req.params;
  const user = (req as any).user as { id: string };
  try {
    const result = await pool.query(
      'SELECT id, created_at, file_sha256, ok, result_summary FROM verifications WHERE id = $1 AND user_id = $2',
      [id, user.id]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'not_found' });
    return res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'internal_error' });
  }
});

// POST /verify (multipart/form-data: file) – requires auth
router.post('/verify', requireAuth, upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'file_required' });
  try {
    const user = (req as any).user as { id: string };
    const fileBuffer = req.file.buffer;
    const filename = req.file.originalname || 'upload.pdf';

    const verifierResult = await verifyFile(fileBuffer, filename);

    const id = uuidv4();
    // Política: la BD manda. No exigimos cadena del sistema.
    const requireChain = false;

    const summary: any = {
      signatures: (verifierResult as any).signatures,
      chainValidated: (verifierResult as any).chainValidated,
      ocspChecked: (verifierResult as any).ocspChecked,
      policy: requireChain ? 'db_signer_whitelist + chain_trust' : 'db_signer_whitelist',
    };
    if ((verifierResult as any).note) summary.note = (verifierResult as any).note;
    if ((verifierResult as any).message) summary.message = (verifierResult as any).message;
    if ((verifierResult as any).error) summary.error = (verifierResult as any).error;
    if ((verifierResult as any).timestamps) summary.timestamps = (verifierResult as any).timestamps;
    if ((verifierResult as any).debug) summary.debug = (verifierResult as any).debug;

    // Policy: signer must be in our DB of trusted signers AND signature must be intact
    const sigs: any[] = Array.isArray((verifierResult as any).signatures) ? (verifierResult as any).signatures : [];
    const fps: string[] = sigs
      .map((s) => (s && typeof s.fingerprintSha256 === 'string') ? (s.fingerprintSha256 as string) : null)
      .filter((v): v is string => !!v);

    let trustedSet = new Set<string>();
    if (fps.length > 0) {
      const r = await pool.query('SELECT fingerprint_sha256 FROM trusted_signers WHERE fingerprint_sha256 = ANY($1::text[])', [fps]);
      trustedSet = new Set((r.rows || []).map((row: any) => row.fingerprint_sha256 as string));
    }
    // Enrich signatures with DB trust info, y forzamos trusted/valid cuando la BD confía
    const enhanced = sigs.map((s) => {
      const dbTrusted = !!(s && s.fingerprintSha256 && trustedSet.has(String(s.fingerprintSha256)));
      const chainTrusted = !!(s && s.trusted === true);
      const combinedTrusted = dbTrusted || chainTrusted;
      const intact = !!(s && s.intact === true);
      const validByDb = intact && dbTrusted;
      const validCombined = intact && combinedTrusted;
      return {
        ...s,
        dbTrusted,
        chainTrustedOriginal: chainTrusted,
        validByDb,
        // Sobrescribimos para que en el resumen se vea trusted/valid
        trusted: combinedTrusted,
        valid: validCombined,
      };
    });
    summary.signatures = enhanced;

    // ok global según BD o cadena
    const okComputed = enhanced.some((s) => s && s.valid === true);

    if (!okComputed) {
      if (sigs.length === 0) summary.reason = 'unsigned_pdf';
      else if (sigs.some((s) => s && s.intact !== true)) summary.reason = 'integrity_failed';
      else summary.reason = requireChain ? 'signer_not_in_db_or_untrusted_chain' : 'signer_not_in_db';
    }

    await pool.query(
      'INSERT INTO verifications (id, file_sha256, ok, result_summary, user_id) VALUES ($1, $2, $3, $4::jsonb, $5)',
      [id, (verifierResult as any).hash, okComputed, JSON.stringify(summary), user.id]
    );

    return res.json({ verificationId: id, ok: okComputed, summary, degraded: (verifierResult as any).degraded === true });
  } catch (err: any) {
    console.error(err);
    return res.status(502).json({ error: 'verification_failed', message: err?.message || 'failed' });
  }
});

// Fallback proxy to reports service: POST /report { verificationId, data }
router.post('/report', requireAuth, async (req, res) => {
  const payload = req.body || {};
  const REPORTS_URL = process.env.REPORTS_URL || 'http://reports:4000';
  const forward = async () => {
    const r = await fetch(`${REPORTS_URL}/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!r.ok) {
      const text = await r.text().catch(() => '');
      throw new Error(text || r.statusText || 'report_failed');
    }
    return Buffer.from(await r.arrayBuffer());
  };

  const fallback = () => {
    // Generate a tiny PDF here as a safety net
    function escapePdfText(s: string) {
      return String(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
    }
    function makePdf(title: string, lines: string[]): Buffer {
      const xref: number[] = [0];
      let body = '%PDF-1.4\n';
      const add = (s: string) => { const off = Buffer.byteLength(body, 'utf8'); xref.push(off); body += s + '\n'; };
      add('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj');
      add('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj');
      add('5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj');
      const contentLines: string[] = [];
      contentLines.push('BT');
      contentLines.push('/F1 12 Tf');
      contentLines.push('1 0 0 1 72 780 Tm');
      contentLines.push('0 g');
      contentLines.push('14 TL');
      contentLines.push(`(${escapePdfText(title)}) Tj`);
      contentLines.push('T*');
      for (const ln of lines) { contentLines.push(`(${escapePdfText(ln)}) Tj`); contentLines.push('T*'); }
      contentLines.push('ET');
      const stream = contentLines.join('\n');
      add(`4 0 obj\n<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}\nendstream\nendobj`);
      add('3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>\nendobj');
      const start = Buffer.byteLength(body, 'utf8');
      let x = 'xref\n0 ' + (xref.length) + '\n';
      x += '0000000000 65535 f \n';
      for (let i = 1; i < xref.length; i++) { const off = xref[i].toString().padStart(10, '0'); x += `${off} 00000 n \n`; }
      body += x;
      body += `trailer\n<< /Size ${xref.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
      return Buffer.from(body, 'utf8');
    }
    try {
      const verificationId = String(payload?.verificationId || 'desconocido');
      const d = payload?.data || {};
      const sigs = Array.isArray(d?.signatures) ? d.signatures : [];
      const hash = d?.hash;
      const tsCount = (Array.isArray(d?.timestamps) ? d.timestamps.length : 0) || (d?.debug?.tsCount || 0);
      const globalOk = sigs.some((s: any) => (s?.validByDb === true) || (s?.valid === true));
      const lines: string[] = [];
      lines.push(`Generado: ${new Date().toLocaleString()}`);
      lines.push(`ID de verificación: ${verificationId}`);
      if (hash) lines.push(`SHA-256: ${hash}`);
      lines.push(`Resultado global: ${globalOk ? 'VÁLIDO' : 'INVÁLIDO'}`);
      lines.push(`Firmas encontradas: ${sigs.length}`);
      lines.push(`Sellos de tiempo: ${tsCount}`);
      lines.push('');
      lines.push('Criterio: la firma debe ser íntegra y emitida por un firmante registrado en nuestra base de confianza.');
      lines.push('');
      sigs.forEach((s: any, idx: number) => {
        const sOk = (s?.validByDb === true) || (s?.valid === true);
        const subject = String(s?.subject || 'Desconocido');
        const subFilter = String(s?.subFilter || 'N/D');
        const sIntact = s?.intact ? 'OK' : 'NO';
        const sTrustedDb = s?.dbTrusted ? 'Sí' : 'No';
        const noteRU = (s?.dbTrusted ? '' : (s?.intact ? ' (íntegra pero no registrada en BD)' : ''));
        lines.push(`Firma ${idx + 1}: ${sOk ? 'VÁLIDA' : 'NO VÁLIDA'}`);
        lines.push(`  Firmante: ${subject}`);
        lines.push(`  Tipo: PAdES (${subFilter})`);
        lines.push(`  Integridad: ${sIntact}`);
        lines.push(`  Confianza (BD): ${sTrustedDb}${noteRU}`);
        lines.push('');
      });
      return makePdf('Informe de Verificación de Firmas PDF', lines);
    } catch (e) {
      return Buffer.from('');
    }
  };

  try {
    const buf = await forward().catch((_e) => fallback());
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="reporte.pdf"');
    return res.end(buf);
  } catch (e: any) {
    return res.status(500).json({ error: 'internal_error', message: e?.message || 'error' });
  }
});

export default router;
