/**
 * Test environment. Tests only ever run against TEST_DATABASE_URL, and only when the database
 * name ends in `_test`, so they can never touch a real installation.
 */
const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error('Set TEST_DATABASE_URL (database name must end in _test). See tests/README.md.');
const dbName = new URL(url).pathname.replace(/^\//, '');
if (!/_test$/.test(dbName)) throw new Error(`Refusing to run tests against "${dbName}": name must end in _test.`);

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = url;
process.env.JWT_SECRET = 'test-only-secret-that-is-long-enough-0123456789';
process.env.JWT_EXPIRES_IN = '1h';
process.env.UPLOAD_PATH = process.env.TEST_UPLOAD_PATH || require('path').join(require('os').tmpdir(), `skz-test-uploads-${process.pid}`);
process.env.CORS_ORIGINS = 'http://localhost:3002';
process.env.LOGIN_RATE_LIMIT_MAX = '1000';
process.env.RATE_LIMIT_MAX = '100000';
delete process.env.DB_HOST;
