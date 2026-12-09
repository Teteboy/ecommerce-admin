import fs from 'fs';
import path from 'path';
import pino from 'pino';
import { Writable } from 'stream';
import { REDACT_PATHS } from '../src/lib/logger';
import logger from '../src/lib/logger';
import { api, auth, closeDb, createUser, login, PASSWORD, resetDb, newPassword } from './helpers';

const WRONG = newPassword(); // a well-formed password that is not the user's

beforeAll(resetDb);
afterAll(closeDb);

function listFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? listFiles(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}

describe('sensitive logging (SEC-09)', () => {
  it('backend source contains no console.* calls', () => {
    const offenders = listFiles(path.resolve(__dirname, '../src'))
      .filter((f) => f.endsWith('.ts'))
      .filter((f) => /console\.(log|info|warn|error|debug)\(/.test(fs.readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('redacts credentials passed to the logger by mistake', () => {
    let out = '';
    const sink = new Writable({ write(chunk, _e, cb) { out += chunk.toString(); cb(); } });
    const l = pino({ redact: { paths: REDACT_PATHS, censor: '[REDACTED]' } }, sink);
    l.info({ password: 'p1', body: { newPassword: 'p2' }, headers: { authorization: 'Bearer abc.def.ghi' }, token: 'tkn' }, 'test');
    expect(out).not.toMatch(/p1|p2|abc\.def\.ghi|tkn/);
  });

  it('a login and an authenticated request log no password, token or query string', async () => {
    const calls: string[] = [];
    const levels = ['info', 'warn', 'error', 'debug'] as const;
    const spies = levels.map((lvl) => jest.spyOn(logger, lvl).mockImplementation(((...args: unknown[]) => { calls.push(JSON.stringify(args)); }) as any));
    const u = await createUser('manager');
    const token = await login(u.email);
    await api().get('/api/customers?search=secret.customer%40example.test').set(auth(token));
    await api().post('/api/auth/login').send({ email: u.email, password: WRONG });
    spies.forEach((s) => s.mockRestore());
    const all = calls.join('\n');
    expect(calls.length).toBeGreaterThan(0);
    expect(all).not.toContain(PASSWORD);
    expect(all).not.toContain(WRONG);
    expect(all).not.toContain(token);
    expect(all).not.toContain('secret.customer');
  });
});
