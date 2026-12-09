/**
 * First-run administrator setup (replaces the seeded admin@…/admin123 account, SEC-03).
 *
 * Usage:
 *   npm run setup:admin -- --email owner@example.com --first-name Ada --last-name Owner
 *
 * The password is read, in this order, from:
 *   1. the ADMIN_PASSWORD environment variable (for unattended installs; unset it afterwards), or
 *   2. an interactive hidden prompt (asked twice).
 * It is never accepted as a command-line argument, because arguments are visible in process lists
 * and shell history.
 *
 * Refuses to run when an active super_admin already exists. Use the dashboard to add more users.
 */
import '../config/env';
import readline from 'readline';
import { query, closePool, withTransaction } from '../config/database';
import { checkPasswordPolicy, hashPassword } from '../lib/password';
import { writeAudit } from '../lib/audit';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 ? process.argv[i + 1] : undefined;
}

function promptHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const out = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream };
    let muted = false;
    out._writeToOutput = (s: string) => {
      if (!muted) process.stdout.write(s);
    };
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
    muted = true;
  });
}

async function main(): Promise<number> {
  const email = arg('email')?.trim().toLowerCase();
  const firstName = arg('first-name')?.trim();
  const lastName = arg('last-name')?.trim();

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !firstName || !lastName) {
    process.stderr.write('Usage: npm run setup:admin -- --email <email> --first-name <name> --last-name <name>\n');
    return 2;
  }

  const existing = await query(`SELECT 1 FROM users WHERE role = 'super_admin' AND is_active = true LIMIT 1`);
  if (existing.rowCount) {
    process.stderr.write('An active super administrator already exists. Add further users from the dashboard.\n');
    return 3;
  }

  let password = process.env.ADMIN_PASSWORD;
  if (!password) {
    if (!process.stdin.isTTY) {
      process.stderr.write('No terminal available: set ADMIN_PASSWORD for this single command instead.\n');
      return 2;
    }
    password = await promptHidden('Password for the administrator: ');
    const confirm = await promptHidden('Repeat the password: ');
    if (password !== confirm) {
      process.stderr.write('Passwords do not match.\n');
      return 2;
    }
  }

  const policy = checkPasswordPolicy(password, { email });
  if (!policy.ok) {
    process.stderr.write(`Password rejected:\n - ${policy.reasons.join('\n - ')}\n`);
    return 2;
  }

  const hash = await hashPassword(password);
  const id = await withTransaction(async (db) => {
    const res = await db.query(
      `INSERT INTO users (email, password_hash, first_name, last_name, role, is_active, password_changed_at)
       VALUES ($1, $2, $3, $4, 'super_admin', true, CURRENT_TIMESTAMP)
       ON CONFLICT (email) DO NOTHING
       RETURNING id`,
      [email, hash, firstName, lastName],
    );
    if (!res.rowCount) return null;
    await writeAudit(
      { actor: { type: 'system', label: 'setup:admin' }, action: 'user.created.first_admin', targetType: 'user', targetId: res.rows[0].id },
      db,
    );
    return res.rows[0].id as string;
  });

  if (!id) {
    process.stderr.write('A user with this e-mail already exists. Choose another e-mail or promote that user from the database.\n');
    return 3;
  }
  process.stdout.write(`Super administrator ${email} created.\n`);
  return 0;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((err) => {
    process.stderr.write(`Setup failed: ${(err as Error).message}\n`);
    process.exitCode = 1;
  })
  .finally(() => closePool());
