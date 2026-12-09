/**
 * Authentication routes.
 *  - POST /login is public and rate-limited by IP and by e-mail (SEC-13).
 *  - The same generic error is returned for unknown e-mail, wrong password and
 *    deactivated account, and a bcrypt comparison always runs (SEC-12).
 *  - Changing the password revokes every existing session (SEC-22).
 */
import express, { Response } from 'express';
import rateLimit from 'express-rate-limit';
import { body } from 'express-validator';
import config from '../config/env';
import { query, withTransaction } from '../config/database';
import { authenticateToken, AuthRequest, signToken } from '../middleware/auth';
import { asyncHandler, sendError, validate } from '../lib/http';
import { checkPasswordPolicy, DUMMY_HASH, hashPassword, verifyPassword } from '../lib/password';
import { userActor, writeAudit } from '../lib/audit';
import { disconnectUser } from '../realtime';

const router = express.Router();

const normaliseEmail = (v: unknown) => (typeof v === 'string' ? v.trim().toLowerCase() : '');

const loginLimiterByIp = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.http.loginRateLimitMax * 3,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req, res) => sendError(res, 'RATE_LIMITED', 'Too many sign-in attempts. Please wait and try again.'),
});

const loginLimiterByAccount = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.http.loginRateLimitMax,
  standardHeaders: false,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `acct:${normaliseEmail(req.body?.email)}`,
  handler: (_req, res) => sendError(res, 'RATE_LIMITED', 'Too many sign-in attempts. Please wait and try again.'),
});

const INVALID_CREDENTIALS = 'Invalid e-mail or password.';

router.post(
  '/login',
  loginLimiterByIp,
  loginLimiterByAccount,
  body('email').isString().trim().isLength({ min: 3, max: 255 }),
  body('password').isString().isLength({ min: 1, max: 200 }),
  validate,
  asyncHandler(async (req, res) => {
    const email = normaliseEmail(req.body.email);
    const password: string = req.body.password;

    const result = await query(
      'SELECT id, email, password_hash, first_name, last_name, role, is_active, token_version, must_change_password FROM users WHERE lower(email) = $1',
      [email],
    );
    const user = result.rows[0];
    const passwordOk = await verifyPassword(password, user?.password_hash ?? DUMMY_HASH);

    if (!user || !passwordOk || !user.is_active) {
      await writeAudit({
        actor: { type: 'anonymous', label: email.slice(0, 255) },
        action: 'auth.login',
        outcome: 'failure',
        targetType: 'user',
        targetId: user?.id ?? null,
        details: { reason: !user ? 'unknown_email' : !passwordOk ? 'bad_password' : 'inactive' },
        req,
      });
      return sendError(res, 'UNAUTHENTICATED', INVALID_CREDENTIALS);
    }

    await query('UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE id = $1', [user.id]);
    await writeAudit({ actor: { type: 'user', id: user.id, label: user.email }, action: 'auth.login', req });

    const token = signToken(user);
    res.json({
      success: true,
      message: 'Login successful',
      data: {
        token,
        expiresIn: config.jwt.expiresIn,
        mustChangePassword: user.must_change_password,
        user: { id: user.id, email: user.email, firstName: user.first_name, lastName: user.last_name, role: user.role },
      },
    });
  }),
);

router.get(
  '/profile',
  authenticateToken,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const result = await query(
      'SELECT id, email, first_name, last_name, role, is_active, last_login, created_at FROM users WHERE id = $1',
      [req.user!.id],
    );
    const u = result.rows[0];
    if (!u) return sendError(res, 'NOT_FOUND', 'User not found');
    res.json({
      success: true,
      data: {
        id: u.id,
        email: u.email,
        firstName: u.first_name,
        lastName: u.last_name,
        role: u.role,
        isActive: u.is_active,
        mustChangePassword: req.user!.mustChangePassword,
        lastLogin: u.last_login,
        createdAt: u.created_at,
      },
    });
  }),
);

router.put(
  '/profile',
  authenticateToken,
  body('firstName').optional().isString().trim().isLength({ min: 1, max: 100 }),
  body('lastName').optional().isString().trim().isLength({ min: 1, max: 100 }),
  body('email').optional().isEmail().isLength({ max: 255 }),
  validate,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { firstName, lastName } = req.body;
    const email = req.body.email !== undefined ? normaliseEmail(req.body.email) : undefined;

    if (email !== undefined) {
      const taken = await query('SELECT 1 FROM users WHERE lower(email) = $1 AND id <> $2', [email, req.user!.id]);
      if (taken.rowCount) return sendError(res, 'CONFLICT', 'Email is already in use');
    }
    const result = await query(
      `UPDATE users SET
         first_name = COALESCE($1, first_name),
         last_name  = COALESCE($2, last_name),
         email      = COALESCE($3, email)
       WHERE id = $4
       RETURNING id, email, first_name, last_name, role`,
      [firstName ?? null, lastName ?? null, email ?? null, req.user!.id],
    );
    const u = result.rows[0];
    await writeAudit({ actor: userActor(req), action: 'user.profile.updated', targetType: 'user', targetId: u.id, req });
    res.json({
      success: true,
      message: 'Profile updated successfully',
      data: { id: u.id, email: u.email, firstName: u.first_name, lastName: u.last_name, role: u.role },
    });
  }),
);

router.put(
  '/change-password',
  authenticateToken,
  body('currentPassword').isString().isLength({ min: 1, max: 200 }),
  body('newPassword').isString(),
  validate,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { currentPassword, newPassword } = req.body;
    const policy = checkPasswordPolicy(newPassword, { email: req.user!.email });
    if (!policy.ok) return sendError(res, 'VALIDATION_FAILED', policy.reasons.join(' '), { field: 'newPassword', reasons: policy.reasons });

    const result = await query('SELECT password_hash FROM users WHERE id = $1', [req.user!.id]);
    if (!result.rowCount || !(await verifyPassword(currentPassword, result.rows[0].password_hash))) {
      await writeAudit({ actor: userActor(req), action: 'auth.password.change', outcome: 'failure', req });
      return sendError(res, 'VALIDATION_FAILED', 'Current password is incorrect');
    }

    if (await verifyPassword(newPassword, result.rows[0].password_hash)) {
      return sendError(res, 'VALIDATION_FAILED', 'The new password must be different from the current one.');
    }
    const hash = await hashPassword(newPassword);
    const updated = await withTransaction(async (db) => {
      const r = await db.query(
        `UPDATE users SET password_hash = $1, password_changed_at = CURRENT_TIMESTAMP, token_version = token_version + 1,
           must_change_password = false
         WHERE id = $2 RETURNING id, role, token_version`,
        [hash, req.user!.id],
      );
      await writeAudit({ actor: userActor(req), action: 'auth.password.change', targetType: 'user', targetId: req.user!.id, req }, db);
      return r.rows[0];
    });
    disconnectUser(req.user!.id);

    // The caller receives a fresh token; every other session is revoked.
    res.json({ success: true, message: 'Password changed successfully', data: { token: signToken(updated) } });
  }),
);

/** Ends every session of the current user (tokens are stateless, so this bumps the token version). */
router.post(
  '/logout',
  authenticateToken,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    await query('UPDATE users SET token_version = token_version + 1 WHERE id = $1', [req.user!.id]);
    disconnectUser(req.user!.id);
    await writeAudit({ actor: userActor(req), action: 'auth.logout', req });
    res.json({ success: true, message: 'Logged out successfully' });
  }),
);

export default router;
