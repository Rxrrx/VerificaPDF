import { Router } from 'express';
import { pool } from '../db';
import { v4 as uuidv4 } from 'uuid';
import { authMiddleware, clearAuthCookie, hashPassword, setAuthCookie, signToken, verifyPassword } from '../services/auth';

const router = Router();

// Attach auth middleware locally (ensures req.user when cookie exists)
router.use(authMiddleware);

router.get('/me', async (req, res) => {
  const user = (req as any).user as { id: string; email: string } | undefined;
  if (!user) return res.status(401).json({ error: 'unauthorized' });
  // fetch email in case token stale for email changes (unlikely here)
  try {
    const dbres = await pool.query('SELECT id, email, role FROM users WHERE id = $1', [user.id]);
    if (dbres.rowCount === 0) return res.status(401).json({ error: 'unauthorized' });
    return res.json(dbres.rows[0]);
  } catch (e) {
    return res.status(500).json({ error: 'internal_error' });
  }
});

router.post('/register', async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'email_and_password_required' });
  const normEmail = String(email).trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(normEmail)) return res.status(400).json({ error: 'invalid_email' });
  if (String(password).length < 6) return res.status(400).json({ error: 'weak_password' });
  try {
    const id = uuidv4();
    const pwd = hashPassword(String(password));
    await pool.query('INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, $3, $4)', [id, normEmail, pwd, 'user']);
    const token = signToken({ id, email: normEmail, role: 'user' as any });
    setAuthCookie(res, token);
    return res.json({ id, email: normEmail, role: 'user' });
  } catch (e: any) {
    // duplicate email
    if ((e?.code === '23505') || (e?.message && e.message.includes('users_email_key'))) {
      return res.status(409).json({ error: 'email_exists' });
    }
    console.error(e);
    return res.status(500).json({ error: 'internal_error' });
  }
});

router.post('/login', async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'email_and_password_required' });
  const normEmail = String(email).trim().toLowerCase();
  try {
    const dbres = await pool.query('SELECT id, email, password_hash, role FROM users WHERE email = $1', [normEmail]);
    if (dbres.rowCount === 0) return res.status(401).json({ error: 'invalid_credentials' });
    const row = dbres.rows[0];
    if (!verifyPassword(String(password), row.password_hash)) return res.status(401).json({ error: 'invalid_credentials' });
    const token = signToken({ id: row.id, email: row.email, role: row.role });
    setAuthCookie(res, token);
    return res.json({ id: row.id, email: row.email, role: row.role });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'internal_error' });
  }
});

router.post('/logout', async (_req, res) => {
  clearAuthCookie(res);
  return res.json({ ok: true });
});

export default router;
