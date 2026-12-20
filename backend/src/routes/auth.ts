import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { unauthorized } from '../lib/errors.js';
import { hashPassword, signToken, verifyPassword } from '../lib/ids.js';
import { createTenantWithOwner, getTenantById, getUserByEmail, getUserById } from '../services/store.js';
import { requireAuth, getAuth, type AuthedRequest } from '../middleware/auth.js';

export const authRouter = Router();
const asyncHandler = (fn: any) => (req: any, res: any, next: any) => Promise.resolve(fn(req, res, next)).catch(next);

authRouter.post('/register', asyncHandler(async (req: any, res: any) => {
  const input = z.object({ companyName: z.string().trim().min(2).max(80), name: z.string().trim().min(2).max(80), email: z.string().trim().email().max(200), password: z.string().min(8).max(200) }).parse(req.body);
  const out = await createTenantWithOwner({ companyName: input.companyName, name: input.name, email: input.email, passwordHash: hashPassword(input.password) });
  const token = signToken({ sub: out.userId, tid: out.tenantId, role: 'owner' }, config.jwtSecret);
  const user = await getUserById(out.userId);
  const tenant = await getTenantById(out.tenantId);
  res.status(201).json({ token, user, tenant });
}));

authRouter.post('/login', asyncHandler(async (req: any, res: any) => {
  const input = z.object({ email: z.string().trim().email(), password: z.string().min(1) }).parse(req.body);
  const user = await getUserByEmail(input.email);
  if (!user || !user.passwordHash || !verifyPassword(input.password, user.passwordHash)) throw unauthorized('Invalid email or password');
  const token = signToken({ sub: user.id, tid: user.tenantId, role: user.role }, config.jwtSecret);
  const tenant = await getTenantById(user.tenantId);
  const { passwordHash: _pw, ...safe } = user as any;
  res.json({ token, user: safe, tenant });
}));

authRouter.get('/me', requireAuth, asyncHandler(async (req: AuthedRequest, res: any) => {
  const auth = getAuth(req);
  const user = await getUserById(auth.userId);
  if (!user) throw unauthorized();
  const tenant = await getTenantById(auth.tenantId);
  res.json({ user, tenant });
}));
