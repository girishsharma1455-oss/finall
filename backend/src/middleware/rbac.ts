import type { Response, NextFunction } from 'express';
import type { AuthedRequest } from './auth.js';
import { forbidden, unauthorized } from '../lib/errors.js';

export type Role = 'owner' | 'admin' | 'manager' | 'agent' | 'member' | 'viewer';

export type Permission =
  | 'org:manage'
  | 'ticket:read'
  | 'ticket:write'
  | 'ticket:assign'
  | 'task:read'
  | 'task:write'
  | 'task:dependency_write'
  | 'audit:read';

export const ROLE_PERMISSIONS: Record<string, Permission[]> = {
  owner: [
    'org:manage',
    'ticket:read',
    'ticket:write',
    'ticket:assign',
    'task:read',
    'task:write',
    'task:dependency_write',
    'audit:read',
  ],
  admin: [
    'org:manage',
    'ticket:read',
    'ticket:write',
    'ticket:assign',
    'task:read',
    'task:write',
    'task:dependency_write',
    'audit:read',
  ],
  manager: [
    'ticket:read',
    'ticket:write',
    'ticket:assign',
    'task:read',
    'task:write',
    'task:dependency_write',
    'audit:read',
  ],
  agent: ['ticket:read', 'ticket:write', 'ticket:assign', 'task:read', 'task:write'],
  member: ['ticket:read', 'task:read', 'task:write'],
  viewer: ['ticket:read', 'task:read'],
};

export function hasPermission(role: string | undefined, permission: Permission): boolean {
  if (!role) return false;
  return (ROLE_PERMISSIONS[role] ?? []).includes(permission);
}

export function requirePermission(permission: Permission) {
  return (req: AuthedRequest, _res: Response, next: NextFunction) => {
    const auth = req.auth;
    if (!auth) return next(unauthorized());
    if (!hasPermission(auth.role, permission)) {
      return next(forbidden(`Missing permission: ${permission}`));
    }
    return next();
  };
}
