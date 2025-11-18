import { Pool } from 'pg';

const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://app:app@db:5432/appdb';

export const pool = new Pool({ connectionString: DATABASE_URL });

const sqlUsers = `
CREATE TABLE IF NOT EXISTS users(
  id UUID PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user'
);`;

const sqlVerifications = `
CREATE TABLE IF NOT EXISTS verifications(
  id UUID PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  file_sha256 TEXT NOT NULL,
  ok BOOLEAN NOT NULL,
  result_summary JSONB NOT NULL
);`;

const sqlAddUserId = `ALTER TABLE verifications ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES users(id);`;
const sqlIdx = `CREATE INDEX IF NOT EXISTS verifications_user_idx ON verifications(user_id);`;

const sqlTrustedSigners = `
CREATE TABLE IF NOT EXISTS trusted_signers(
  fingerprint_sha256 TEXT PRIMARY KEY,
  subject TEXT,
  issuer TEXT,
  serial TEXT,
  added_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`;
const sqlTrustedSignerIdx = `CREATE INDEX IF NOT EXISTS trusted_signers_added_by_idx ON trusted_signers(added_by);`;

export async function initDb() {
  const maxMs = 30000;
  const start = Date.now();
  let lastErr: any;
  while (Date.now() - start < maxMs) {
    try {
      await pool.query(sqlUsers);
      await pool.query(sqlVerifications);
      await pool.query(sqlAddUserId);
      await pool.query(sqlIdx);
      await pool.query(sqlTrustedSigners);
      await pool.query(sqlTrustedSignerIdx);
      // Ensure role column exists for older DBs
      try {
        await pool.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'user'");
      } catch {}

      // Seed superadmin if env vars are present
      const superEmail = (process.env.SUPERADMIN_EMAIL || '').trim().toLowerCase();
      const superPwd = process.env.SUPERADMIN_PASSWORD || '';
      if (superEmail && superPwd) {
        const existing = await pool.query('SELECT id FROM users WHERE email = $1', [superEmail]);
        if (existing.rowCount === 0) {
          // lightweight hash here to avoid import cycle
          const bcrypt = require('bcryptjs');
          const { v4: uuidv4 } = require('uuid');
          const salt = bcrypt.genSaltSync(10);
          const pwdHash = bcrypt.hashSync(superPwd, salt);
          const id = uuidv4();
          await pool.query('INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, $3, $4)', [id, superEmail, pwdHash, 'admin']);
          // eslint-disable-next-line no-console
          console.log(`[DB] Seeded superadmin ${superEmail}`);
        }
      }
      return;
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  throw lastErr || new Error('DB init timeout');
}
