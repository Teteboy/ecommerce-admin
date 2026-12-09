/**
 * User management (admin+). Role hierarchy enforced by policies/userPolicy.ts (SEC-06).
 * BUG-03 (invalid UPDATE SQL) fixed; BUG-12 (FK errors on delete) fixed by migration 0002.
 */
import express, { Response } from 'express';
import { body, param, query as q } from 'express-validator';
import { query, withTransaction } from '../config/database';
import { AuthRequest, requireAdmin, Role } from '../middleware/auth';
import { AppError, asyncHandler, sendError, validate } from '../lib/http';
import { checkPasswordPolicy, hashPassword } from '../lib/password';
import { userActor, writeAudit } from '../lib/audit';
import { assertCanAssignRole, assertCanManageUser, assertKeepsASuperAdmin, assertNotSelf } from '../policies/userPolicy';
import { disconnectUser } from '../realtime';

const router = express.Router();
router.use(requireAdmin);

const ROLES: Role[] = ['super_admin', 'admin', 'manager'];
const USER_COLUMNS = 'id, email, first_name, last_name, role, is_active, must_change_password, last_login, created_at, updated_at';
const normaliseEmail = (v: string) => v.trim().toLowerCase();

async function loadUser(db: { query: typeof query } | any, id: string, lock = false) {
  const res = await db.query(`SELECT id, email, role, is_active FROM users WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [id]);
  if (!res.rowCount) throw new AppError('NOT_FOUND', 'User not found');
  return res.rows[0] as { id: string; email: string; role: Role; is_active: boolean };
}

router.get(
  '/',
  q('page').optional().isInt({ min: 1, max: 100000 }).toInt(),
  q('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  q('role').optional().isIn(ROLES),
  q('status').optional().isIn(['active', 'inactive']),
  q('search').optional().isString().isLength({ min: 1, max: 100 }),
  validate,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const page = (req.query.page as unknown as number) || 1;
    const limit = (req.query.limit as unknown as number) || 20;
    const { role, status, search } = req.query as Record<string, string | undefined>;

    const where: string[] = [];
    const params: unknown[] = [];
    if (role) where.push(`role = $${params.push(role)}`);
    if (status) where.push(`is_active = $${params.push(status === 'active')}`);
    if (search) {
      const p = params.push(`%${search}%`);
      where.push(`(email ILIKE $${p} OR first_name ILIKE $${p} OR last_name ILIKE $${p})`);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const total = (await query(`SELECT COUNT(*)::int AS n FROM users ${whereSql}`, params)).rows[0].n;
    const rows = (
      await query(
        `SELECT ${USER_COLUMNS} FROM users ${whereSql} ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, (page - 1) * limit],
      )
    ).rows;

    res.json({ success: true, data: { users: rows, pagination: { page, limit, total, pages: Math.ceil(total / limit) } } });
  }),
);

router.get(
  '/:id',
  param('id').isUUID(),
  validate,
  asyncHandler(async (req, res) => {
    const result = await query(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [req.params.id]);
    if (!result.rowCount) return sendError(res, 'NOT_FOUND', 'User not found');
    res.json({ success: true, data: result.rows[0] });
  }),
);

router.post(
  '/',
  body('email').isEmail().isLength({ max: 255 }),
  body('password').isString(),
  body('first_name').isString().trim().isLength({ min: 1, max: 100 }),
  body('last_name').isString().trim().isLength({ min: 1, max: 100 }),
  body('role').isIn(ROLES),
  body('status').optional().isBoolean().toBoolean(),
  validate,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const email = normaliseEmail(req.body.email);
    const { password, first_name, last_name, role, status } = req.body;
    assertCanAssignRole(req.user!, role);

    const policy = checkPasswordPolicy(password, { email });
    if (!policy.ok) return sendError(res, 'VALIDATION_FAILED', policy.reasons.join(' '), { field: 'password', reasons: policy.reasons });

    const exists = await query('SELECT 1 FROM users WHERE lower(email) = $1', [email]);
    if (exists.rowCount) return sendError(res, 'CONFLICT', 'Email already exists');

    const hash = await hashPassword(password);
    const created = await withTransaction(async (db) => {
      const r = await db.query(
        `INSERT INTO users (email, password_hash, first_name, last_name, role, is_active, password_changed_at)
         VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP)
         RETURNING id, email, first_name, last_name, role, is_active, created_at`,
        [email, hash, first_name, last_name, role, status ?? true],
      );
      await writeAudit(
        { actor: userActor(req), action: 'user.created', targetType: 'user', targetId: r.rows[0].id, details: { role }, req },
        db,
      );
      return r.rows[0];
    });
    res.status(201).json({ success: true, message: 'User created successfully', data: created });
  }),
);

router.put(
  '/:id',
  param('id').isUUID(),
  body('email').optional().isEmail().isLength({ max: 255 }),
  body('firstName').optional().isString().trim().isLength({ min: 1, max: 100 }),
  body('lastName').optional().isString().trim().isLength({ min: 1, max: 100 }),
  body('role').optional().isIn(ROLES),
  body('isActive').optional().isBoolean().toBoolean(),
  validate,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const id = req.params.id;
    const actor = req.user!;
    const { firstName, lastName, role, isActive } = req.body as {
      firstName?: string;
      lastName?: string;
      role?: Role;
      isActive?: boolean;
    };
    const email = req.body.email !== undefined ? normaliseEmail(req.body.email) : undefined;

    if (firstName === undefined && lastName === undefined && role === undefined && isActive === undefined && email === undefined) {
      return sendError(res, 'VALIDATION_FAILED', 'No valid fields to update');
    }

    await withTransaction(async (db) => {
      const target = await loadUser(db, id, true);
      if (target.id !== actor.id) assertCanManageUser(actor, target);
      if (role !== undefined && role !== target.role) {
        assertNotSelf(actor, id, 'change the role of');
        assertCanAssignRole(actor, role);
      }
      if (isActive === false) assertNotSelf(actor, id, 'deactivate');
      const losesSuperAdmin =
        target.role === 'super_admin' && target.is_active && ((role !== undefined && role !== 'super_admin') || isActive === false);
      if (losesSuperAdmin) await assertKeepsASuperAdmin(db, [id]);

      if (email !== undefined) {
        const taken = await db.query('SELECT 1 FROM users WHERE lower(email) = $1 AND id <> $2', [email, id]);
        if (taken.rowCount) throw new AppError('CONFLICT', 'Email is already in use');
      }

      const revoke = (role !== undefined && role !== target.role) || isActive === false;
      await db.query(
        `UPDATE users SET
           email = COALESCE($1, email),
           first_name = COALESCE($2, first_name),
           last_name = COALESCE($3, last_name),
           role = COALESCE($4, role),
           is_active = COALESCE($5, is_active),
           token_version = token_version + $6
         WHERE id = $7`,
        [email ?? null, firstName ?? null, lastName ?? null, role ?? null, isActive ?? null, revoke ? 1 : 0, id],
      );
      await writeAudit(
        {
          actor: userActor(req),
          action: 'user.updated',
          targetType: 'user',
          targetId: id,
          details: {
            fields: Object.keys(req.body).filter((k) => ['email', 'firstName', 'lastName', 'role', 'isActive'].includes(k)),
            ...(role !== undefined && role !== target.role ? { fromRole: target.role, toRole: role } : {}),
          },
          req,
        },
        db,
      );
      if (revoke) disconnectUser(id);
    });

    res.json({ success: true, message: 'User updated successfully' });
  }),
);

router.delete(
  '/:id',
  param('id').isUUID(),
  validate,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const id = req.params.id;
    assertNotSelf(req.user!, id, 'delete');
    await withTransaction(async (db) => {
      const target = await loadUser(db, id, true);
      assertCanManageUser(req.user!, target);
      if (target.role === 'super_admin' && target.is_active) await assertKeepsASuperAdmin(db, [id]);
      await db.query('DELETE FROM users WHERE id = $1', [id]);
      await writeAudit(
        { actor: userActor(req), action: 'user.deleted', targetType: 'user', targetId: id, details: { email: target.email, role: target.role }, req },
        db,
      );
    });
    disconnectUser(id);
    res.json({ success: true, message: 'User deleted successfully' });
  }),
);

router.post(
  '/:id/reset-password',
  param('id').isUUID(),
  body('newPassword').isString(),
  validate,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const id = req.params.id;
    if (id === req.user!.id) return sendError(res, 'CONFLICT', 'Use "Change password" to change your own password.');

    await withTransaction(async (db) => {
      const target = await loadUser(db, id, true);
      assertCanManageUser(req.user!, target);
      const policy = checkPasswordPolicy(req.body.newPassword, { email: target.email });
      if (!policy.ok) throw new AppError('VALIDATION_FAILED', policy.reasons.join(' '), { field: 'newPassword', reasons: policy.reasons });
      const hash = await hashPassword(req.body.newPassword);
      await db.query(
        `UPDATE users SET password_hash = $1, password_changed_at = CURRENT_TIMESTAMP, token_version = token_version + 1,
           must_change_password = true WHERE id = $2`,
        [hash, id],
      );
      await writeAudit({ actor: userActor(req), action: 'user.password.reset', targetType: 'user', targetId: id, req }, db);
    });
    disconnectUser(id);
    res.json({ success: true, message: 'Password reset successfully' });
  }),
);

router.post(
  '/bulk',
  body('operation').isIn(['activate', 'deactivate', 'delete']),
  body('userIds').isArray({ min: 1, max: 100 }),
  body('userIds.*').isUUID(),
  validate,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { operation } = req.body as { operation: 'activate' | 'deactivate' | 'delete' };
    const userIds: string[] = Array.from(new Set(req.body.userIds as string[]));
    if (userIds.includes(req.user!.id)) return sendError(res, 'CONFLICT', 'Cannot perform operation on your own account');

    const affected = await withTransaction(async (db) => {
      const targets = (await db.query('SELECT id, email, role, is_active FROM users WHERE id = ANY($1::uuid[]) FOR UPDATE', [userIds])).rows;
      if (targets.length !== userIds.length) throw new AppError('NOT_FOUND', 'One or more users were not found');
      for (const t of targets) assertCanManageUser(req.user!, t);
      if (operation !== 'activate') {
        await assertKeepsASuperAdmin(
          db,
          targets.filter((t) => t.role === 'super_admin' && t.is_active).map((t) => t.id),
        );
      }
      const sql =
        operation === 'delete'
          ? 'DELETE FROM users WHERE id = ANY($1::uuid[])'
          : `UPDATE users SET is_active = ${operation === 'activate'}, token_version = token_version + ${operation === 'deactivate' ? 1 : 0} WHERE id = ANY($1::uuid[])`;
      const r = await db.query(sql, [userIds]);
      await writeAudit(
        { actor: userActor(req), action: `user.bulk.${operation}`, targetType: 'user', details: { userIds, affected: r.rowCount }, req },
        db,
      );
      return r.rowCount;
    });
    if (operation !== 'activate') userIds.forEach(disconnectUser);
    res.json({ success: true, message: `Bulk ${operation} completed successfully`, data: { affectedCount: affected } });
  }),
);

export default router;
