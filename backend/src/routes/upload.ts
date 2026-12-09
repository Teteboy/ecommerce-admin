/**
 * Upload routes (manager+). Images only, content-checked, safe file names (SEC-07, SEC-14).
 * Office documents, archives and text files are no longer accepted: they are not part of the
 * product's scope and were served publicly.
 */
import express, { Request, Response } from 'express';
import fs from 'fs';
import { param } from 'express-validator';
import { query } from '../config/database';
import { AuthRequest, requireManager } from '../middleware/auth';
import { asyncHandler, sendError, validate } from '../lib/http';
import { userActor, writeAudit } from '../lib/audit';
import { imageUpload, resolveStoredFile, storeImages, uploadRoot, STORED_NAME } from '../lib/uploads';

const router = express.Router();
router.use(requireManager);

const fileName = param('filename').matches(STORED_NAME);

router.post(
  '/single',
  imageUpload.single('file'),
  asyncHandler(async (req: Request, res: Response) => {
    if (!req.file) return sendError(res, 'VALIDATION_FAILED', 'No file uploaded');
    const [stored] = storeImages([req.file]);
    res.status(201).json({ success: true, message: 'File uploaded successfully', data: stored });
  }),
);

router.post(
  '/multiple',
  imageUpload.array('files', 10),
  asyncHandler(async (req: Request, res: Response) => {
    const files = (req.files as Express.Multer.File[]) ?? [];
    if (!files.length) return sendError(res, 'VALIDATION_FAILED', 'No files uploaded');
    res.status(201).json({ success: true, message: `${files.length} file(s) uploaded successfully`, data: storeImages(files) });
  }),
);

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const root = uploadRoot();
    const files = fs.existsSync(root)
      ? fs
          .readdirSync(root)
          .filter((f) => STORED_NAME.test(f))
          .map((filename) => {
            const st = fs.statSync(resolveStoredFile(filename));
            return { filename, url: `/uploads/${filename}`, size: st.size, modifiedAt: st.mtime };
          })
          .sort((x, y) => y.modifiedAt.getTime() - x.modifiedAt.getTime())
      : [];
    res.json({ success: true, data: files });
  }),
);

router.get(
  '/:filename/info',
  fileName,
  validate,
  asyncHandler(async (req, res) => {
    const full = resolveStoredFile(req.params.filename);
    if (!fs.existsSync(full)) return sendError(res, 'NOT_FOUND', 'File not found');
    const st = fs.statSync(full);
    res.json({ success: true, data: { filename: req.params.filename, url: `/uploads/${req.params.filename}`, size: st.size, modifiedAt: st.mtime } });
  }),
);

router.delete(
  '/:filename',
  fileName,
  validate,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const full = resolveStoredFile(req.params.filename);
    if (!fs.existsSync(full)) return sendError(res, 'NOT_FOUND', 'File not found');
    const inUse = await query('SELECT 1 FROM product_images WHERE image_url = $1 LIMIT 1', [`/uploads/${req.params.filename}`]);
    if (inUse.rowCount) return sendError(res, 'CONFLICT', 'The image is used by a product. Remove it from the product first.');
    fs.rmSync(full);
    await writeAudit({ actor: userActor(req), action: 'upload.deleted', targetType: 'file', targetId: req.params.filename, req });
    res.json({ success: true, message: 'File deleted successfully' });
  }),
);

export default router;
