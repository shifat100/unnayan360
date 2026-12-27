import { Router, Request, Response, NextFunction, RequestHandler } from 'express';
import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import multer from 'multer';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { authenticate, requireActiveAccount } from '../../middlewares/auth';
import { AppError } from '../../middlewares/errorHandler';
import { env } from '../../config/env';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

function detectSafeFileType(buffer: Buffer): { mime: string; ext: string } | null {
  if (buffer.length < 12) return null;

  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return { mime: 'image/png', ext: 'png' };
  }
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: 'webp' };
  }
  if (buffer.subarray(0, 4).toString('ascii') === '%PDF') {
    return { mime: 'application/pdf', ext: 'pdf' };
  }

  return null;
}

const r2Client =
  env.R2_ENDPOINT && env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY
    ? new S3Client({
        region: 'auto',
        endpoint: env.R2_ENDPOINT,
        credentials: {
          accessKeyId: env.R2_ACCESS_KEY_ID,
          secretAccessKey: env.R2_SECRET_ACCESS_KEY,
        },
      })
    : null;

const handleSingleUpload = upload.single('file') as unknown as RequestHandler;

router.post(
  '/',
  authenticate,
  requireActiveAccount,
  handleSingleUpload,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.file) {
        throw new AppError('কোনো ফাইল নির্বাচন করা হয়নি।', 400);
      }

      const detected = detectSafeFileType(req.file.buffer);
      if (!detected) {
        throw new AppError(
          'অনিরাপদ বা অসমর্থিত ফাইল ফরম্যাট! শুধুমাত্র আসল JPG, PNG, WebP বা PDF আপলোড করা যাবে।',
          400
        );
      }

      const safeFileName = `${crypto.randomUUID()}.${detected.ext}`;

      if (r2Client && env.R2_BUCKET_NAME && env.R2_PUBLIC_URL) {
        await r2Client.send(
          new PutObjectCommand({
            Bucket: env.R2_BUCKET_NAME,
            Key: `uploads/${safeFileName}`,
            Body: req.file.buffer,
            ContentType: detected.mime,
          })
        );

        res.status(201).json({
          success: true,
          url: `${env.R2_PUBLIC_URL.replace(/\/$/, '')}/uploads/${safeFileName}`,
          mimeType: detected.mime,
        });
        return;
      }

      const uploadDir = path.join(process.cwd(), 'uploads');
      await fs.mkdir(uploadDir, { recursive: true });
      await fs.writeFile(path.join(uploadDir, safeFileName), req.file.buffer);

      res.status(201).json({
        success: true,
        url: `http://localhost:${env.PORT}/uploads/${safeFileName}`,
        mimeType: detected.mime,
      });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
