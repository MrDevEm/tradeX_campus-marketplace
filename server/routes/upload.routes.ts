import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { authenticateToken } from '../middleware/auth.ts';
import { AppError } from '../middleware/errorHandler.ts';
import { sendSuccess } from '../middleware/envelope.ts';
import { storageService } from '../services/storage.service.ts';
import { parseCropParam } from '../services/image.service.ts';

export const uploadRouter = Router();

uploadRouter.use(authenticateToken);

function requestOriginFor(req: Request): string | undefined {
  const host = req.get('host');
  return host ? `${req.protocol}://${host}` : undefined;
}

/**
 * POST /api/upload/presigned-url
 * Generates an S3 presigned PUT URL for direct browser-to-bucket uploads.
 * The object stays private until POST /api/upload/finalize validates it.
 */
uploadRouter.post('/presigned-url', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { filename, contentType, folder } = req.body;

    if (!filename || !contentType) {
      throw new AppError('Filename and contentType are required.', 400, 'VALIDATION_ERROR');
    }

    const payload = await storageService.getPresignedUploadUrl({
      filename,
      contentType,
      folder: folder || 'listings',
      requestOrigin: requestOriginFor(req),
    });

    return sendSuccess(res, payload, 200);
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/upload/finalize
 * Completes a presigned S3 upload: validates the real bytes, generates the
 * optimized variants, and removes the unprocessed original.
 */
uploadRouter.post('/finalize', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { key } = req.body ?? {};
    if (!key) {
      throw new AppError('Upload key is required.', 400, 'VALIDATION_ERROR');
    }

    const fileUrl = await storageService.finalizePresignedUpload(String(key), {
      requestOrigin: requestOriginFor(req),
      crop: parseCropParam(req.body?.crop ?? req.query.crop),
    });

    return sendSuccess(res, { fileUrl }, 200);
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/upload/direct
 * Accepts either a raw image body (preferred: no base64 inflation) or a
 * legacy base64 JSON payload, validates it server-side, and stores the
 * optimized variants.
 */
uploadRouter.post('/direct', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const folder = String(req.query.folder || req.body?.folder || 'listings');
    const crop = parseCropParam(req.query.crop ?? req.body?.crop);
    const requestOrigin = requestOriginFor(req);

    if (Buffer.isBuffer(req.body)) {
      const fileUrl = await storageService.storeImageBuffer(req.body, {
        folder,
        requestOrigin,
        crop,
      });
      return sendSuccess(res, { fileUrl }, 200);
    }

    const { image } = req.body ?? {};
    if (!image) {
      throw new AppError('Image payload is required.', 400, 'VALIDATION_ERROR');
    }

    const fileUrl = await storageService.uploadBase64Image(
      String(image),
      folder,
      requestOrigin,
      crop
    );
    return sendSuccess(res, { fileUrl }, 200);
  } catch (err) {
    next(err);
  }
});
