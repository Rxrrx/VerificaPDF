import { Router } from 'express';

function escapePdfText(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function generateSimplePdf(title: string, lines: string[]): Buffer {
  const objs: string[] = [];
  const xref: number[] = [0]; // obj 0 is free
  let body = '%PDF-1.4\n';

  function addObject(s: string) {
    const offset = Buffer.byteLength(body, 'utf8');
    xref.push(offset);
    body += s + '\n';
  }

  // 1: Catalog
  addObject('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj');
  // 2: Pages
  addObject('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj');
  // 5: Font
  addObject('5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj');

  // 4: Contents (we will compute length)
  const contentLines: string[] = [];
  contentLines.push('BT');
  contentLines.push('/F1 12 Tf');
  // Title
  contentLines.push('1 0 0 1 72 780 Tm');
  contentLines.push('0 g');
  contentLines.push('14 TL');
  contentLines.push(`(${escapePdfText(title)}) Tj`);
  // Body lines
  contentLines.push('T*');
  for (const ln of lines) {
    contentLines.push(`(${escapePdfText(ln)}) Tj`);
    contentLines.push('T*');
  }
  contentLines.push('ET');
  const contentStream = contentLines.join('\n');
  const content = `4 0 obj\n<< /Length ${Buffer.byteLength(contentStream, 'utf8')} >>\nstream\n${contentStream}\nendstream\nendobj`;
  addObject(content);

  // 3: Page
  addObject('3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>\nendobj');

  // XRef
  const xrefStart = Buffer.byteLength(body, 'utf8');
  let xrefStr = 'xref\n0 ' + (xref.length) + '\n';
  xrefStr += '0000000000 65535 f \n';
  for (let i = 1; i < xref.length; i++) {
    const off = xref[i].toString().padStart(10, '0');
    xrefStr += `${off} 00000 n \n`;
  }
  body += xrefStr;
  body += `trailer\n<< /Size ${xref.length} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(body, 'utf8');
}

const router = Router();

// POST /report { verificationId, data }
router.post('/report', (req, res) => {
  const { verificationId, data } = req.body || {};
  if (!verificationId) {
    return res.status(400).json({ error: 'verificationId_required' });
  }
  try {
    const now = new Date();
    const sigs: any[] = Array.isArray(data?.signatures) ? data.signatures : [];
    const hash: string | undefined = data?.hash;
    const tsCount: number = (Array.isArray(data?.timestamps) ? data.timestamps.length : 0) || (data?.debug?.tsCount || 0);
    const globalOk = sigs.some((s) => {
      if (!s) return false;
      if (typeof s.validByDb === 'boolean') return s.validByDb;
      return !!s.valid;
    });

    const lines: string[] = [];
    lines.push(`Generado: ${now.toLocaleString()}`);
    lines.push(`ID de verificación: ${verificationId}`);
    if (hash) lines.push(`SHA-256: ${hash}`);
    lines.push(`Resultado global: ${globalOk ? 'VÁLIDO' : 'INVÁLIDO'}`);
    lines.push(`Firmas encontradas: ${sigs.length}`);
    lines.push(`Sellos de tiempo: ${tsCount}`);
    lines.push('');
    lines.push('Criterio: la firma debe ser íntegra y emitida por un firmante registrado en nuestra base de confianza.');
    lines.push('');
    sigs.forEach((s, idx) => {
      const sOk = (typeof s?.validByDb === 'boolean') ? (s.validByDb === true) : (s?.valid === true);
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

    const pdf = generateSimplePdf('Informe de Verificación de Firmas PDF', lines);
    const filename = `verificacion-${verificationId}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.end(pdf);
  } catch (e: any) {
    return res.status(500).json({ error: 'report_failed', message: e?.message || 'error' });
  }
});

export default router;

