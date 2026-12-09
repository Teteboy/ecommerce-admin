/**
 * API keys for the AI integration API (master prompt §6.1).
 *
 * Format:  skz_<prefix>_<secret>
 *   prefix: 12 random hex characters, stored in clear, used to find the key and shown in the dashboard
 *   secret: 32 random bytes, base64url
 * Only SHA-256(full key) is stored. The full key is returned once, at creation or rotation.
 *
 * A key is valid when: not revoked, not expired, its creator still exists and is an active
 * administrator, and the caller's IP matches the optional allow-list.
 */
import crypto from 'crypto';
import { query, Queryable, withTransaction } from '../config/database';
import { AppError } from '../lib/http';
import { ipAllowed, normaliseIpEntry } from '../lib/ipAllowList';
import { isScope, Scope } from '../ai/scopes';

export const KEY_PATTERN = /^skz_([0-9a-f]{12})_([A-Za-z0-9_-]{43})$/;
const MAX_ACTIVE_KEYS = 50;
const MAX_ROTATION_GRACE_HOURS = 168;

export const hashKey = (key: string) => crypto.createHash('sha256').update(key, 'utf8').digest('hex');

export function generateKey(): { key: string; prefix: string; hash: string } {
  const prefix = crypto.randomBytes(6).toString('hex');
  const secret = crypto.randomBytes(32).toString('base64url');
  const key = `skz_${prefix}_${secret}`;
  return { key, prefix, hash: hashKey(key) };
}

export interface ApiKeyRecord {
  id: string;
  name: string;
  prefix: string;
  scopes: Scope[];
  allowedIps: string[] | null;
  expiresAt: string | null;
  revokedAt: string | null;
  revokedReason: string | null;
  lastUsedAt: string | null;
  lastUsedIp: string | null;
  createdAt: string;
  createdBy: { id: string; email: string } | null;
  rotatedFrom: string | null;
  status: 'active' | 'expired' | 'revoked';
}

const SELECT = `
  SELECT k.id, k.name, k.prefix, k.scopes, k.allowed_ips, k.expires_at, k.revoked_at, k.revoked_reason,
         k.last_used_at, host(k.last_used_ip) AS last_used_ip, k.created_at, k.rotated_from,
         CASE WHEN u.id IS NULL THEN NULL ELSE json_build_object('id', u.id, 'email', u.email) END AS created_by,
         CASE WHEN k.revoked_at IS NOT NULL THEN 'revoked'
              WHEN k.expires_at IS NOT NULL AND k.expires_at <= CURRENT_TIMESTAMP THEN 'expired'
              ELSE 'active' END AS status
  FROM api_keys k LEFT JOIN users u ON u.id = k.created_by`;

const toRecord = (r: any): ApiKeyRecord => ({
  id: r.id,
  name: r.name,
  prefix: r.prefix,
  scopes: r.scopes,
  allowedIps: r.allowed_ips,
  expiresAt: r.expires_at,
  revokedAt: r.revoked_at,
  revokedReason: r.revoked_reason,
  lastUsedAt: r.last_used_at,
  lastUsedIp: r.last_used_ip,
  createdAt: r.created_at,
  createdBy: r.created_by,
  rotatedFrom: r.rotated_from,
  status: r.status,
});

export async function listKeys(): Promise<ApiKeyRecord[]> {
  return (await query(`${SELECT} ORDER BY (k.revoked_at IS NULL) DESC, k.created_at DESC`)).rows.map(toRecord);
}

export async function getKey(id: string, db: Queryable = { query }): Promise<ApiKeyRecord> {
  const r = await db.query(`${SELECT} WHERE k.id = $1`, [id]);
  if (!r.rowCount) throw new AppError('NOT_FOUND', 'API key not found');
  return toRecord(r.rows[0]);
}

export interface CreateKeyInput {
  name: string;
  scopes: string[];
  expiresAt?: string | null;
  allowedIps?: string[] | null;
}

export function validateKeyInput(input: CreateKeyInput) {
  const name = String(input.name ?? '').trim();
  if (!name || name.length > 100) throw new AppError('VALIDATION_FAILED', 'Name is required (at most 100 characters).');
  const scopes = Array.from(new Set(input.scopes ?? []));
  if (!scopes.length) throw new AppError('VALIDATION_FAILED', 'Select at least one permission scope.');
  const unknown = scopes.filter((s) => !isScope(s));
  if (unknown.length) throw new AppError('VALIDATION_FAILED', `Unknown scopes: ${unknown.join(', ')}`);
  let expiresAt: string | null = null;
  if (input.expiresAt) {
    const t = Date.parse(input.expiresAt);
    if (!Number.isFinite(t)) throw new AppError('VALIDATION_FAILED', 'expiresAt must be an ISO 8601 date.');
    if (t <= Date.now()) throw new AppError('VALIDATION_FAILED', 'expiresAt must be in the future.');
    expiresAt = new Date(t).toISOString();
  }
  let allowedIps: string[] | null = null;
  if (input.allowedIps && input.allowedIps.length) {
    if (input.allowedIps.length > 50) throw new AppError('VALIDATION_FAILED', 'At most 50 IP entries.');
    const normalised = input.allowedIps.map((e) => normaliseIpEntry(String(e)));
    const bad = input.allowedIps.filter((_, i) => !normalised[i]);
    if (bad.length) throw new AppError('VALIDATION_FAILED', `Invalid IP or CIDR: ${bad.join(', ')}`);
    allowedIps = Array.from(new Set(normalised as string[]));
  }
  return { name, scopes: scopes as Scope[], expiresAt, allowedIps };
}

export async function createKey(input: CreateKeyInput, userId: string, db?: Queryable) {
  const v = validateKeyInput(input);
  const run = async (tx: Queryable) => {
    const active = await tx.query(
      `SELECT COUNT(*)::int AS n FROM api_keys WHERE revoked_at IS NULL AND (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP)`,
    );
    if (active.rows[0].n >= MAX_ACTIVE_KEYS) throw new AppError('CONFLICT', `At most ${MAX_ACTIVE_KEYS} active keys. Revoke unused keys first.`);
    const g = generateKey();
    const r = await tx.query(
      `INSERT INTO api_keys (name, prefix, key_hash, scopes, allowed_ips, expires_at, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [v.name, g.prefix, g.hash, v.scopes, v.allowedIps, v.expiresAt, userId],
    );
    return { key: g.key, record: await getKey(r.rows[0].id, tx) };
  };
  return db ? run(db) : withTransaction(run);
}

export async function revokeKey(id: string, userId: string, reason: string | null, db: Queryable) {
  const r = await db.query(
    `UPDATE api_keys SET revoked_at = CURRENT_TIMESTAMP, revoked_by = $2, revoked_reason = $3
     WHERE id = $1 AND revoked_at IS NULL RETURNING id`,
    [id, userId, reason?.slice(0, 200) ?? null],
  );
  if (!r.rowCount) {
    await getKey(id, db); // 404 when it does not exist
    throw new AppError('CONFLICT', 'The key is already revoked.');
  }
  return getKey(id, db);
}

/**
 * Rotation: a new key with the same name, scopes, IP list and expiry is issued; the old key keeps
 * working for `graceHours` (0 = revoked immediately) so the agent configuration can be updated.
 */
export async function rotateKey(id: string, userId: string, graceHours: number) {
  if (!Number.isInteger(graceHours) || graceHours < 0 || graceHours > MAX_ROTATION_GRACE_HOURS) {
    throw new AppError('VALIDATION_FAILED', `graceHours must be a whole number from 0 to ${MAX_ROTATION_GRACE_HOURS}.`);
  }
  return withTransaction(async (db) => {
    const old = await db.query('SELECT * FROM api_keys WHERE id = $1 FOR UPDATE', [id]);
    if (!old.rowCount) throw new AppError('NOT_FOUND', 'API key not found');
    const k = old.rows[0];
    if (k.revoked_at) throw new AppError('CONFLICT', 'A revoked key cannot be rotated. Create a new key instead.');
    if (k.expires_at && new Date(k.expires_at) <= new Date()) throw new AppError('CONFLICT', 'An expired key cannot be rotated. Create a new key instead.');

    const g = generateKey();
    const created = await db.query(
      `INSERT INTO api_keys (name, prefix, key_hash, scopes, allowed_ips, expires_at, created_by, rotated_from)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [k.name, g.prefix, g.hash, k.scopes, k.allowed_ips, k.expires_at, userId, k.id],
    );
    if (graceHours === 0) {
      await db.query(`UPDATE api_keys SET revoked_at = CURRENT_TIMESTAMP, revoked_by = $2, revoked_reason = 'rotated' WHERE id = $1`, [k.id, userId]);
    } else {
      await db.query(
        `UPDATE api_keys SET expires_at = LEAST(COALESCE(expires_at, 'infinity'), CURRENT_TIMESTAMP + make_interval(hours => $2)) WHERE id = $1`,
        [k.id, graceHours],
      );
    }
    return { key: g.key, record: await getKey(created.rows[0].id, db), previous: await getKey(k.id, db) };
  });
}

export interface AuthenticatedKey {
  id: string;
  name: string;
  prefix: string;
  scopes: Scope[];
  expiresAt: string | null;
}

export type KeyRejection = 'malformed' | 'unknown' | 'revoked' | 'expired' | 'ip_not_allowed' | 'creator_inactive';

/** Verifies a presented key. Never throws for bad input; returns the reason instead (for audit). */
export async function authenticateKey(presented: string, ip: string | undefined): Promise<{ key?: AuthenticatedKey; reason?: KeyRejection; keyId?: string }> {
  const m = KEY_PATTERN.exec(presented);
  if (!m) return { reason: 'malformed' };
  const r = await query(
    `SELECT k.id, k.name, k.prefix, k.key_hash, k.scopes, k.allowed_ips, k.expires_at, k.revoked_at,
            u.is_active AS creator_active, u.role AS creator_role
     FROM api_keys k LEFT JOIN users u ON u.id = k.created_by WHERE k.prefix = $1`,
    [m[1]],
  );
  const row = r.rows[0];
  const expected = Buffer.from(row?.key_hash ?? '0'.repeat(64), 'hex');
  const actual = Buffer.from(hashKey(presented), 'hex');
  const match = crypto.timingSafeEqual(expected, actual);
  if (!row || !match) return { reason: 'unknown' };
  if (row.revoked_at) return { reason: 'revoked', keyId: row.id };
  if (row.expires_at && new Date(row.expires_at) <= new Date()) return { reason: 'expired', keyId: row.id };
  if (!row.creator_active || !['admin', 'super_admin'].includes(row.creator_role)) return { reason: 'creator_inactive', keyId: row.id };
  if (!ipAllowed(ip, row.allowed_ips)) return { reason: 'ip_not_allowed', keyId: row.id };

  // Throttled usage tracking: at most one write per key per minute.
  await query(
    `UPDATE api_keys SET last_used_at = CURRENT_TIMESTAMP, last_used_ip = $2::inet
     WHERE id = $1 AND (last_used_at IS NULL OR last_used_at < CURRENT_TIMESTAMP - INTERVAL '1 minute')`,
    [row.id, ip && /^[0-9a-fA-F:.]+$/.test(ip) ? ip : null],
  );
  return { key: { id: row.id, name: row.name, prefix: row.prefix, scopes: row.scopes, expiresAt: row.expires_at } };
}
