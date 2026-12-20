import type { Request, Response, NextFunction } from 'express';
import { config } from '../config.js';
import { verifyToken } from '../lib/ids.js';
import { unauthorized } from '../lib/errors.js';
import { getUserById } from '../services/store.js';

export type AuthedRequest = Request & { auth?: { userId: string; tenantId: string; role: string; email: string } };

export async function requireAuth(req: AuthedRequest, _res: Response, next: NextFunction) {
  try {
    const header = req.header('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
    if (!token) return next(unauthorized());
    const payload = verifyToken(token, config.jwtSecret);
    if (!payload || typeof payload.sub !== 'string') return next(unauthorized('Invalid or expired session'));
    const user = await getUserById(payload.sub);
    if (!user) return next(unauthorized('Account not found'));
    req.auth = { userId: user.id, tenantId: user.tenantId, role: user.role, email: user.email };
    next();
  } catch (err) {
    next(err);
  }
}

export function getAuth(req: AuthedRequest) {
  if (!req.auth) throw unauthorized();
  return req.auth;
}
