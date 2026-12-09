import fs from 'fs';
import path from 'path';
import { api, auth, closeDb, createProduct, resetDb, userWithToken } from './helpers';
import config from '../src/config/env';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da6364f8ffbf1e000502027fbd3a3e6b0000000049454e44ae426082', 'hex');

let token: string;
beforeAll(async () => {
  await resetDb();
  token = (await userWithToken('manager')).token;
  fs.mkdirSync(config.uploads.path, { recursive: true });
});
afterAll(closeDb);

describe('uploads (SEC-07, SEC-14)', () => {
  it('blocks the path traversal used in the audit and keeps the outside file', async () => {
    const outside = path.join(path.dirname(path.resolve(config.uploads.path)), `canary-${process.pid}.txt`);
    fs.writeFileSync(outside, 'canary');
    for (const name of [`..%2F${path.basename(outside)}`, '..%2F..%2Fetc%2Fpasswd', '%2E%2E%2Fx.png']) {
      const del = await api().delete(`/api/upload/${name}`).set(auth(token));
      expect([400, 404]).toContain(del.status);
      expect((await api().get(`/api/upload/${name}/info`).set(auth(token))).status).not.toBe(200);
    }
    expect(fs.existsSync(outside)).toBe(true);
    fs.rmSync(outside);
  });

  it('accepts a real PNG and stores it under a generated name', async () => {
    const res = await api().post('/api/upload/single').set(auth(token)).attach('file', PNG, { filename: '../../evil name.png', contentType: 'image/png' });
    expect(res.status).toBe(201);
    expect(res.body.data.filename).toMatch(/^[0-9a-f-]{36}\.png$/);
    expect(fs.existsSync(path.join(config.uploads.path, res.body.data.filename))).toBe(true);
  });

  it('rejects HTML disguised as an image, whatever the declared MIME type', async () => {
    const res = await api().post('/api/upload/single').set(auth(token)).attach('file', Buffer.from('<script>alert(1)</script>'), { filename: 'x.png', contentType: 'image/png' });
    expect(res.status).toBe(415);
  });

  it('rejects non-image types that were accepted before (zip, docx, txt)', async () => {
    for (const filename of ['a.zip', 'a.docx', 'a.txt', 'a.svg', 'a.html']) {
      const res = await api().post('/api/upload/single').set(auth(token)).attach('file', Buffer.from('data'), { filename });
      expect(res.status).toBe(415);
    }
  });

  it('attaches images to a product; the first becomes primary', async () => {
    const p = await createProduct();
    const res = await api().post(`/api/products/${p}/images`).set(auth(token)).attach('images', PNG, 'a.png').attach('images', PNG, 'b.png');
    expect(res.status).toBe(201);
    expect(res.body.data.map((i: any) => i.isPrimary)).toEqual([true, false]);
  });

  it('answers 404 for a missing image and 403 for dotfiles (were 500)', async () => {
    expect((await api().get('/uploads/7c9e6679-7425-40de-944b-e07fc1f90ae7.png')).status).toBe(404);
    expect((await api().get('/uploads/.env')).status).toBe(403);
  });

  it('serves stored images with protective headers', async () => {
    const up = await api().post('/api/upload/single').set(auth(token)).attach('file', PNG, 'c.png');
    const res = await api().get(up.body.data.url);
    expect(res.status).toBe(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
  });
});
