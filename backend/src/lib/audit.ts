/**
 * Audit log writer (SEC-18). Pass a transaction client to record the entry atomically
 * with the change it describes. Never put passwords, tokens or API keys in `details`.
 */
import { Request } from 'express';
import { query, Queryable } from '../config/database';
import logger, { errorForLog } from './logger';

export interface AuditActor {
  type: 'user' | 'api_key' | 'system' | 'anonymous';
  id?: string | null;
  label?: string | null;
}

export interface AuditEntry {
  actor: AuditActor;
  action: string;
  targetType?: string;
  targetId?: string | null;
  outcome?: 'success' | 'failure' | 'denied';
  details?: Record<string, unknown>;
  req?: Request;
}

export async function writeAudit(entry: AuditEntry, db?: Queryable): Promise<void> {
  const req = entry.req;
  const params = [
    entry.actor.type,
    entry.actor.id ?? null,
    entry.actor.label ?? null,
    entry.action,
    entry.targetType ?? null,
    entry.targetId ?? null,
    entry.outcome ?? 'success',
    req?.res?.locals?.requestId ?? null,
    req?.ip ?? null,
    req?.get('user-agent')?.slice(0, 500) ?? null,
    JSON.stringify(entry.details ?? {}),
  ];
  const sql = `INSERT INTO audit_log
      (actor_type, actor_id, actor_label, action, target_type, target_id, outcome, request_id, ip_address, user_agent, details)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb)`;
  if (db) {
    await db.query(sql, params);
    return;
  }
  // Outside a transaction an audit failure must not break the user's request, but it is logged.
  try {
    await query(sql, params);
  } catch (err) {
    logger.error({ err: errorForLog(err), action: entry.action }, 'Failed to write audit log entry');
  }
}

export const userActor = (req: { user?: { id: string; email: string } }): AuditActor => ({
  type: 'user',
  id: req.user?.id ?? null,
  label: req.user?.email ?? null,
});
