/**
 * Single password policy for every place a password is set (SEC-15):
 * account creation, first-run setup, self-service change and admin reset.
 */
import bcrypt from 'bcryptjs';
import config from '../config/env';

export const PASSWORD_MIN_LENGTH = 12;
/** bcrypt ignores everything after 72 bytes; reject longer input instead of silently truncating. */
export const PASSWORD_MAX_BYTES = 72;

// Small embedded list of the most common passwords that satisfy the length rule.
const COMMON = new Set(
  [
    'password1234', 'password12345', 'password123456', '123456789012', '1234567890123', 'qwertyuiop12',
    'qwerty123456', 'administrator', 'admin1234567', 'adminadmin12', 'letmein12345', 'welcome12345',
    'iloveyou1234', 'changeme1234', 'passwordpassword', 'abcdefghijkl', 'aaaaaaaaaaaa', '111111111111',
    'motdepasse123', 'azertyuiop12', 'football1234', 'monkey123456', 'superadmin123', 'schemackozo123',
  ].map((p) => p.toLowerCase()),
);

export interface PasswordCheck {
  ok: boolean;
  reasons: string[];
}

export function checkPasswordPolicy(password: unknown, context: { email?: string } = {}): PasswordCheck {
  const reasons: string[] = [];
  if (typeof password !== 'string') return { ok: false, reasons: ['Password is required.'] };
  if (password.length < PASSWORD_MIN_LENGTH) reasons.push(`Password must be at least ${PASSWORD_MIN_LENGTH} characters.`);
  if (Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES) reasons.push(`Password must be at most ${PASSWORD_MAX_BYTES} bytes.`);
  if (COMMON.has(password.toLowerCase())) reasons.push('Password is too common.');
  if (/^(.)\1+$/.test(password)) reasons.push('Password must not be a single repeated character.');
  const local = context.email?.split('@')[0]?.toLowerCase();
  if (local && local.length >= 4 && password.toLowerCase().includes(local)) reasons.push('Password must not contain the e-mail address.');
  return { ok: reasons.length === 0, reasons };
}

export const hashPassword = (password: string) => bcrypt.hash(password, config.bcryptRounds);
export const verifyPassword = (password: string, hash: string) => bcrypt.compare(password, hash);

/**
 * A valid bcrypt hash of a random value. Compared against when the account does not exist,
 * so login takes the same time for unknown and known e-mails (SEC-12).
 */
export const DUMMY_HASH = bcrypt.hashSync(`dummy-${Date.now()}-${Math.random()}`, 10);
