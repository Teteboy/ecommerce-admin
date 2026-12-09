/**
 * Upload handling (SEC-07, SEC-14, BUG-24).
 *
 * - One absolute upload root, used by every route and by the static file handler.
 * - Product media only: JPEG, PNG, GIF, WebP. The file signature (magic bytes) must match
 *   the extension; the client-supplied MIME type is not trusted.
 * - Stored names are generated (`<uuid>.<ext>`). Any name received from a client must match
 *   that pattern and must resolve inside the upload root.
 * - Files are written to memory first and only saved to disk after validation.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import config from '../config/env';
import { AppError } from './http';

export const uploadRoot = () => path.resolve(config.uploads.path);

export function ensureUploadRoot() {
  fs.mkdirSync(uploadRoot(), { recursive: true });
}

type ImageType = { ext: 'jpg' | 'png' | 'gif' | 'webp'; mime: string };

const EXTENSIONS: Record<string, ImageType['ext']> = { '.jpg': 'jpg', '.jpeg': 'jpg', '.png': 'png', '.gif': 'gif', '.webp': 'webp' };

/** Detects the image type from file content. Returns null for anything else. */
export function detectImageType(buf: Buffer): ImageType | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' };
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return { ext: 'png', mime: 'image/png' };
  if (buf.length >= 6 && (buf.subarray(0, 6).toString('ascii') === 'GIF87a' || buf.subarray(0, 6).toString('ascii') === 'GIF89a'))
    return { ext: 'gif', mime: 'image/gif' };
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP')
    return { ext: 'webp', mime: 'image/webp' };
  return null;
}

export const STORED_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|gif|webp)$/;

/** Resolves a stored file name safely. Throws for anything that is not a generated name inside the root. */
export function resolveStoredFile(name: string): string {
  if (typeof name !== 'string' || !STORED_NAME.test(name)) throw new AppError('VALIDATION_FAILED', 'Invalid file name.');
  const root = uploadRoot();
  const full = path.resolve(root, name);
  if (path.dirname(full) !== root) throw new AppError('VALIDATION_FAILED', 'Invalid file name.');
  return full;
}

export const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.uploads.maxFileSize, files: 10, fields: 10, parts: 20 },
  fileFilter: (_req, file, cb) => {
    const ext = EXTENSIONS[path.extname(file.originalname).toLowerCase()];
    if (!ext) return cb(new AppError('UNSUPPORTED_MEDIA_TYPE', 'Only JPEG, PNG, GIF and WebP images are allowed.'));
    cb(null, true);
  },
});

export interface StoredImage {
  filename: string;
  url: string;
  size: number;
  mimetype: string;
}

/** Validates content and writes the files. Either all files are stored or none. */
export function storeImages(files: Express.Multer.File[]): StoredImage[] {
  const prepared = files.map((file) => {
    const detected = detectImageType(file.buffer);
    const declared = EXTENSIONS[path.extname(file.originalname).toLowerCase()];
    if (!detected || detected.ext !== declared) {
      throw new AppError('UNSUPPORTED_MEDIA_TYPE', 'File content is not a valid image of the declared type.');
    }
    const filename = `${crypto.randomUUID()}.${detected.ext}`;
    return { file, filename, mime: detected.mime };
  });

  ensureUploadRoot();
  const written: string[] = [];
  try {
    for (const p of prepared) {
      const full = resolveStoredFile(p.filename);
      fs.writeFileSync(full, p.file.buffer, { flag: 'wx', mode: 0o640 });
      written.push(full);
    }
  } catch (err) {
    for (const w of written) fs.rmSync(w, { force: true });
    throw err;
  }
  return prepared.map((p) => ({ filename: p.filename, url: `/uploads/${p.filename}`, size: p.file.size, mimetype: p.mime }));
}

export function removeStoredFile(name: string) {
  fs.rmSync(resolveStoredFile(name), { force: true });
}
