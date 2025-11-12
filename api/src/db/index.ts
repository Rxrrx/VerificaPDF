import { Pool } from 'pg';

const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://app:app@db:5432/appdb';

export const pool = new Pool({ connectionString: DATABASE_URL });

const createTableSQL = `
CREATE TABLE IF NOT EXISTS verifications(
  id UUID PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  file_sha256 TEXT NOT NULL,
  ok BOOLEAN NOT NULL,
  result_summary JSONB NOT NULL
);
`;

export async function initDb() {
  const maxMs = 30000;
  const start = Date.now();
  let lastErr: any;
  while (Date.now() - start < maxMs) {
    try {
      await pool.query(createTableSQL);
      return;
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  throw lastErr || new Error('DB init timeout');
}
