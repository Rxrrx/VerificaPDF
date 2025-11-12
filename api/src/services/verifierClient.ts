import fetch from 'node-fetch';
import { createHash } from 'crypto';
const VERIFIER_URL = process.env.VERIFIER_URL || 'http://verifier:8000';

export interface VerifierResult {
  ok: boolean;
  signatures: Array<{ subject: string; valid: boolean }>;
  chainValidated: boolean;
  ocspChecked: boolean;
  hash: string;
  degraded?: boolean;
  note?: string;
}

export async function verifyFile(buffer: Buffer, _filename: string): Promise<VerifierResult> {
  try {
    const res = await fetch(`${VERIFIER_URL}/verify`, {
      method: 'POST',
      body: buffer,
      headers: { 'Content-Type': 'application/pdf' },
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Verifier error: ${res.status} ${text}`);
    }
    const data = (await res.json()) as VerifierResult;
    return data;
  } catch (e: any) {
    const hash = createHash('sha256').update(buffer).digest('hex');
    return {
      ok: false,
      signatures: [],
      chainValidated: false,
      ocspChecked: false,
      hash,
      degraded: true,
    };
  }
}
