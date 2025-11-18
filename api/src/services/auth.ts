import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { Request, Response, NextFunction } from 'express';

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
const TOKEN_COOKIE = 'auth_token';
const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export type AuthUser = { id: string; email: string; role?: 'user' | 'admin' };

export function signToken(payload: AuthUser): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: TOKEN_TTL_SECONDS });
}

export function verifyToken(token: string): AuthUser | null {
  try {
    return jwt.verify(token, JWT_SECRET) as AuthUser;
  } catch {
    return null;
  }
}

export function setAuthCookie(res: Response, token: string) {
  const isProd = (process.env.NODE_ENV || '').toLowerCase() === 'production';
  res.cookie(TOKEN_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    maxAge: TOKEN_TTL_SECONDS * 1000,
    path: '/',
  });
}

export function clearAuthCookie(res: Response) {
  res.clearCookie(TOKEN_COOKIE, { path: '/' });
}

export function getTokenFromRequest(req: Request): string | null {
  // cookie-parser populates req.cookies
  const token = (req as any).cookies?.[TOKEN_COOKIE];
  return token || null;
}

export function hashPassword(password: string): string {
  const salt = bcrypt.genSaltSync(10);
  return bcrypt.hashSync(password, salt);
}

export function verifyPassword(password: string, hash: string): boolean {
  try {
    return bcrypt.compareSync(password, hash);
  } catch {
    return false;
  }
}

export function authMiddleware(req: Request, _res: Response, next: NextFunction) {
  const token = getTokenFromRequest(req);
  if (token) {
    const u = verifyToken(token);
    if (u) (req as any).user = u;
  }
  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  let user = (req as any).user as AuthUser | undefined;
  if (!user) {
    const token = getTokenFromRequest(req);
    if (token) {
      const u = verifyToken(token);
      if (u) {
        (req as any).user = u;
        user = u;
      }
    }
  }
  if (!user) return res.status(401).json({ error: 'unauthorized' });
  next();
}

export async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  // ensure authenticated first
  requireAuth(req, res, async () => {
    try {
      const user = (req as any).user as AuthUser | undefined;
      if (!user) return res.status(401).json({ error: 'unauthorized' });
      // if token asserts admin, accept; otherwise, check DB
      if (user.role === 'admin') return next();
      const { pool } = await import('../db');
      const r = await pool.query('SELECT role FROM users WHERE id = $1', [user.id]);
      const role = r.rows?.[0]?.role || 'user';
      if (role !== 'admin') return res.status(403).json({ error: 'forbidden' });
      // attach role in req for downstream
      (req as any).user = { ...user, role };
      next();
    } catch (e) {
      return res.status(500).json({ error: 'internal_error' });
    }
  });
}
