/**
 * Dashboard authentication (JWT) and role authorisation.
 *
 * SEC-05: tokens are signed with the validated secret only, expire, are pinned to HS256 and to
 *         an issuer/audience, and carry a token version (`tv`).
 * SEC-22: the token version is compared with `users.token_version` on every request, so a password
 *         change, admin reset, deactivation or "log out everywhere" revokes existing tokens.
 * SEC-09: nothing about the token or the user is logged.
 */
import { NextFunction, Request, Response } from 'express';
import jwt, { JwtPayload, SignOptions } from 'jsonwebtoken';
import config from '../config/env';
import { query } from '../config/database';
import { sendError } from '../lib/http';

export type Role = 'super_admin' | 'admin' | 'manager';

export const ROLE_RANK: Record<Role, number> = { manager: 1, admin: 2, super_admin: 3 };

export interface AuthUser {
  id: string;
  email: string;
  role: Role;
  firstName: string;
  lastName: string;
  tokenVersion: number;
  mustChangePassword: boolean;
}

export interface AuthRequest extends Request {
  user?: AuthUser;
}

interface TokenClaims extends JwtPayload {
  sub: string;
  role: Role;
  tv: number;
}

export function signToken(user: { id: string; role: Role; token_version: number }): string {
  return jwt.sign({ role: user.role, tv: user.token_version }, config.jwt.secret, {
    subject: user.id,
    algorithm: 'HS256',
    expiresIn: config.jwt.expiresIn as SignOptions['expiresIn'],
    issuer: config.jwt.issuer,
    audience: config.jwt.audience,
  });
}

export function verifyToken(token: string): TokenClaims {
  const decoded = jwt.verify(token, config.jwt.secret, {
    algorithms: ['HS256'],
    issuer: config.jwt.issuer,
    audience: config.jwt.audience,
  });
  if (typeof decoded === 'string' || !decoded.sub || typeof (decoded as TokenClaims).tv !== 'number') {
    throw new jwt.JsonWebTokenError('Malformed token');
  }
  return decoded as TokenClaims;
}

/** Loads the user behind a token and checks that it is still valid. Returns null when it is not. */
export async function resolveTokenUser(token: string): Promise<AuthUser | null> {
  let claims: TokenClaims;
  try {
    claims = verifyToken(token);
  } catch {
    return null;
  }
  const result = await query(
    'SELECT id, email, first_name, last_name, role, is_active, token_version, must_change_password FROM users WHERE id = $1',
    [claims.sub],
  );
  const user = result.rows[0];
  if (!user || !user.is_active || user.token_version !== claims.tv) return null;
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    firstName: user.first_name,
    lastName: user.last_name,
    tokenVersion: user.token_version,
    mustChangePassword: user.must_change_password,
  };
}

export const extractBearer = (header: string | undefined): string | null => {
  if (!header) return null;
  const [scheme, value] = header.split(' ');
  return scheme?.toLowerCase() === 'bearer' && value ? value : null;
};

export const authenticateToken = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const token = extractBearer(req.headers.authorization);
    if (!token) return sendError(res, 'UNAUTHENTICATED', 'Authentication required');
    const user = await resolveTokenUser(token);
    if (!user) return sendError(res, 'UNAUTHENTICATED', 'Session is invalid or has expired. Please sign in again.');
    req.user = user;
    // SEC-03: until the password is changed, only the routes needed to change it are allowed.
    if (user.mustChangePassword && !PASSWORD_CHANGE_ALLOWED.has(`${req.method} ${req.baseUrl}${req.path}`)) {
      return sendError(res, 'INSUFFICIENT_PERMISSION', 'You must change your password before continuing.', { reason: 'PASSWORD_CHANGE_REQUIRED' });
    }
    next();
  } catch (err) {
    next(err);
  }
};

const PASSWORD_CHANGE_ALLOWED = new Set(['GET /api/auth/profile', 'PUT /api/auth/change-password', 'POST /api/auth/logout']);

export const requireRole = (roles: Role[]) => (req: AuthRequest, res: Response, next: NextFunction) => {
  if (!req.user) return sendError(res, 'UNAUTHENTICATED', 'Authentication required');
  if (!roles.includes(req.user.role)) return sendError(res, 'INSUFFICIENT_PERMISSION', 'Insufficient permissions');
  next();
};

export const requireSuperAdmin = requireRole(['super_admin']);
export const requireAdmin = requireRole(['super_admin', 'admin']);
export const requireManager = requireRole(['super_admin', 'admin', 'manager']);
