import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { ENV } from '../config/env.ts';
import { AppError } from '../middleware/errorHandler.ts';
import { prisma } from '../db/prisma.ts';

const ALLOWED_UPLOAD_FOLDERS = new Set(['listings', 'id-cards', 'avatars', 'chat']);
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const ALLOWED_MIME_SUBTYPES = new Set(['jpeg', 'jpg', 'png', 'webp']);

export class StorageService {
  private s3Client: S3Client | null = null;
  private bucket: string;
  private uploadsDir: string;

  constructor() {
    this.bucket = process.env.S3_BUCKET_NAME || 'tradex-campus-assets';
    this.uploadsDir = path.resolve(process.cwd(), 'uploads');

    if (process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY) {
      this.s3Client = new S3Client({
        region: process.env.AWS_REGION || 'eu-central-1',
        endpoint: process.env.AWS_ENDPOINT_URL_S3, // Supports Neon Object Storage, AWS S3, Cloudflare R2, MinIO
        credentials: {
          accessKeyId: process.env.AWS_ACCESS_KEY_ID,
          secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
        },
        forcePathStyle: true,
      });
    }

    // Ensure local uploads directory exists for offline / local mode
    if (!fs.existsSync(this.uploadsDir)) {
      fs.mkdirSync(this.uploadsDir, { recursive: true });
    }
  }

  isS3Configured(): boolean {
    return this.s3Client !== null;
  }

  private resolveLocalBaseUrl(requestOrigin?: string): string {
    const configured = (process.env.PUBLIC_API_URL || process.env.RENDER_EXTERNAL_URL || '').trim();
    if (configured) return configured.replace(/\/$/, '');
    if (requestOrigin) return requestOrigin.replace(/\/$/, '');
    if (process.env.NODE_ENV === 'production') return '';
    return `http://localhost:${ENV.PORT}`;
  }

  /**
   * Generates a presigned S3 PUT URL for direct browser-to-bucket upload.
   */
  async getPresignedUploadUrl(options: {
    folder?: string;
    filename: string;
    contentType: string;
    requestOrigin?: string;
  }) {
    const folder = (options.folder || 'listings').trim();
    if (!ALLOWED_UPLOAD_FOLDERS.has(folder)) {
      throw new AppError('Invalid upload folder.', 400, 'VALIDATION_ERROR');
    }
    if (!ALLOWED_IMAGE_MIMES.has(options.contentType.toLowerCase())) {
      throw new AppError('Unsupported image contentType. Only JPEG, PNG, and WebP are allowed.', 400, 'VALIDATION_ERROR');
    }
    const safeExt = path.extname(path.basename(options.filename)).toLowerCase();
    const ext = ['.jpg', '.jpeg', '.png', '.webp'].includes(safeExt) ? safeExt : '.jpg';
    const key = `${folder}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`;

    if (this.s3Client) {
      const command = new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ContentType: options.contentType,
      });

      const uploadUrl = await getSignedUrl(this.s3Client, command, { expiresIn: 900 });
      const endpoint = process.env.AWS_ENDPOINT_URL_S3 || `https://${this.bucket}.s3.${process.env.AWS_REGION || 'eu-central-1'}.amazonaws.com`;
      const fileUrl = `${endpoint.replace(/\/$/, '')}/${this.bucket}/${key}`;

      return {
        uploadUrl,
        fileUrl,
        key,
        method: 'PUT' as const,
        storage: 'S3' as const,
      };
    }

    // Fallback for local/Render disk storage when S3 credentials are not set
    const baseUrl = this.resolveLocalBaseUrl(options.requestOrigin);
    const fileUrl = `${baseUrl}/uploads/${key}`;
    const uploadUrl = `${baseUrl}/api/upload/direct`;

    return {
      uploadUrl,
      fileUrl,
      key,
      method: 'POST' as const,
      storage: 'LOCAL' as const,
    };
  }

  /**
   * Offloads a Base64 encoded image string to S3 or local disk storage,
   * returning a clean URL to store in PostgreSQL.
   */
  async uploadBase64Image(base64Str: string, folder = 'listings', requestOrigin?: string): Promise<string> {
    const normalizedFolder = folder.trim();
    if (!ALLOWED_UPLOAD_FOLDERS.has(normalizedFolder)) {
      throw new AppError('Invalid upload folder.', 400, 'VALIDATION_ERROR');
    }

    if (!base64Str.startsWith('data:image/')) {
      return base64Str; // Already a URL or static path
    }

    const matches = base64Str.match(/^data:image\/([a-zA-Z0-9+-]+);base64,(.+)$/);
    if (!matches) {
      throw new AppError('Malformed base64 image payload.', 400, 'VALIDATION_ERROR');
    }

    const mimeSubtype = matches[1].toLowerCase();
    if (!ALLOWED_MIME_SUBTYPES.has(mimeSubtype)) {
      throw new AppError('Unsupported image type. Only JPEG, PNG, and WebP are allowed.', 400, 'VALIDATION_ERROR');
    }
    const ext = mimeSubtype === 'jpeg' ? '.jpg' : `.${mimeSubtype}`;
    const base64Data = matches[2];
    const buffer = Buffer.from(base64Data, 'base64');
    const contentType = `image/${mimeSubtype === 'jpg' ? 'jpeg' : mimeSubtype}`;

    const key = `${normalizedFolder}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`;

    // Upload to S3 if configured
    if (this.s3Client) {
      await this.s3Client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: buffer,
          ContentType: contentType,
        })
      );

      const endpoint = process.env.AWS_ENDPOINT_URL_S3 || `https://${this.bucket}.s3.${process.env.AWS_REGION || 'eu-central-1'}.amazonaws.com`;
      return `${endpoint.replace(/\/$/, '')}/${this.bucket}/${key}`;
    }

    // Persist binary in PostgreSQL so uploads survive ephemeral container restarts (e.g. Render free tier)
    await prisma.uploadedAsset.upsert({
      where: { key },
      create: {
        key,
        mimeType: contentType,
        data: buffer,
        sizeBytes: buffer.length,
      },
      update: {
        mimeType: contentType,
        data: buffer,
        sizeBytes: buffer.length,
      },
    });

    // Also warm local disk cache for fast static serving
    const targetFolder = path.resolve(this.uploadsDir, normalizedFolder);
    if (!targetFolder.startsWith(this.uploadsDir + path.sep)) {
      throw new AppError('Invalid upload folder path.', 400, 'VALIDATION_ERROR');
    }
    if (!fs.existsSync(targetFolder)) {
      fs.mkdirSync(targetFolder, { recursive: true });
    }

    const filePath = path.resolve(this.uploadsDir, key);
    if (!filePath.startsWith(this.uploadsDir + path.sep)) {
      throw new AppError('Invalid upload file path.', 400, 'VALIDATION_ERROR');
    }
    fs.writeFileSync(filePath, buffer);

    const baseUrl = this.resolveLocalBaseUrl(requestOrigin);
    return `${baseUrl}/uploads/${key}`;
  }

  async getStoredAsset(key: string): Promise<{ mimeType: string; data: Buffer } | null> {
    const cleanKey = key.replace(/^\/+/, '');
    const [folder] = cleanKey.split('/');
    if (!folder || !ALLOWED_UPLOAD_FOLDERS.has(folder)) {
      return null;
    }

    const asset = await prisma.uploadedAsset.findUnique({
      where: { key: cleanKey },
      select: { mimeType: true, data: true },
    });
    if (!asset) return null;

    const buffer = Buffer.from(asset.data);
    try {
      const filePath = path.resolve(this.uploadsDir, cleanKey);
      if (filePath.startsWith(this.uploadsDir + path.sep)) {
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, buffer);
      }
    } catch {
      // Ignore ephemeral disk cache write failures
    }

    return { mimeType: asset.mimeType, data: buffer };
  }
}

export const storageService = new StorageService();
