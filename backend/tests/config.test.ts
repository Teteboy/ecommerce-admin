import { buildConfig } from '../src/config/env';

const base = { DB_HOST: 'h', DB_NAME: 'd', DB_USER: 'u', JWT_SECRET: 'x'.repeat(48) } as NodeJS.ProcessEnv;

describe('configuration (BUG-01, SEC-04, SEC-05)', () => {
  it('accepts a complete configuration and defaults to production', () => {
    const c = buildConfig(base);
    expect(c.env).toBe('production');
    expect(c.jwt.expiresIn).toBe('8h');
    expect(c.http.corsOrigins).toEqual([]); // no development origin in production
  });
  it('refuses to start without JWT_SECRET', () => {
    expect(() => buildConfig({ ...base, JWT_SECRET: undefined })).toThrow(/JWT_SECRET is required/);
  });
  it('refuses short secrets and the old placeholder', () => {
    expect(() => buildConfig({ ...base, JWT_SECRET: 'short' })).toThrow(/at least 32 bytes/);
    expect(() => buildConfig({ ...base, JWT_SECRET: 'your_super_secret_jwt_key_here' })).toThrow(/JWT_SECRET/);
  });
  it('refuses to start without database settings (no credential fallbacks)', () => {
    expect(() => buildConfig({ JWT_SECRET: 'x'.repeat(48) })).toThrow(/DATABASE_URL/);
  });
  it('accepts DATABASE_URL instead of DB_* values', () => {
    expect(buildConfig({ DATABASE_URL: 'postgresql://a@b/c', JWT_SECRET: 'x'.repeat(48) }).db.connectionString).toBe('postgresql://a@b/c');
  });
  it('only allows the dev origin outside production', () => {
    expect(buildConfig({ ...base, NODE_ENV: 'development' }).http.corsOrigins).toEqual(['http://localhost:3002']);
    expect(buildConfig({ ...base, CORS_ORIGINS: 'https://a.example, https://b.example' }).http.corsOrigins).toEqual([
      'https://a.example',
      'https://b.example',
    ]);
  });
});
