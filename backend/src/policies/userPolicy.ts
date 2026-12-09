/**
 * Role hierarchy rules for user management (SEC-06).
 *
 * - An actor may only manage users whose role is strictly lower than their own,
 *   except that a super_admin may manage other super_admins.
 * - Only a super_admin may grant the super_admin role.
 * - An actor cannot change their own role or deactivate/delete themselves.
 * - The last active super_admin can never be demoted, deactivated or deleted.
 */
import { Queryable } from '../config/database';
import { AppError } from '../lib/http';
import { AuthUser, Role, ROLE_RANK } from '../middleware/auth';

export function canManageRole(actor: AuthUser, targetRole: Role): boolean {
  if (actor.role === 'super_admin') return true;
  return ROLE_RANK[actor.role] > ROLE_RANK[targetRole];
}

export function assertCanAssignRole(actor: AuthUser, newRole: Role) {
  if (!canManageRole(actor, newRole)) {
    throw new AppError('INSUFFICIENT_PERMISSION', `Your role cannot assign the role "${newRole}".`);
  }
}

export function assertCanManageUser(actor: AuthUser, target: { id: string; role: Role }) {
  if (!canManageRole(actor, target.role)) {
    throw new AppError('INSUFFICIENT_PERMISSION', 'You cannot manage a user whose role is equal to or higher than yours.');
  }
}

export function assertNotSelf(actor: AuthUser, targetId: string, action: string) {
  if (actor.id === targetId) throw new AppError('CONFLICT', `You cannot ${action} your own account.`);
}

/**
 * Throws when the change would leave no active super_admin.
 * `removing` = the target ids that would stop being active super_admins.
 */
export async function assertKeepsASuperAdmin(db: Queryable, removing: string[]) {
  if (removing.length === 0) return;
  const res = await db.query(
    `SELECT COUNT(*)::int AS n FROM users WHERE role = 'super_admin' AND is_active = true AND NOT (id = ANY($1::uuid[]))`,
    [removing],
  );
  if (res.rows[0].n < 1) throw new AppError('CONFLICT', 'At least one active super administrator must remain.');
}
