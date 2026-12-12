import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { ENV } from '../config/env.ts';
import { AppError } from '../middleware/errorHandler.ts';
import { prisma } from '../db/prisma.ts';
import {
  buildProductVariants,
  inspectImage,
  ImageValidationError,
  type CropRect,
} from './image.service.ts';

const ALLOWED_UPLOAD_FOLDERS = new Set(['listings', 'id-cards', 'avatars', 'chat']);
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const ALLOWED_MIME_SUBTYPES = new Set(['jpeg', 'jpg', 'png', 'webp']);
const LEGACY_EXTENSIONS = ['.webp', '.png', '.jpg', '.jpeg'];

/** `listings/abc.webp` + `card` -> `listings/abc-card.webp` */
export function variantKey(baseKey: string, kind: 'card' | 'thumb'): string {
  return `${baseKey.replace(/\.[a-zA-Z0-9]+$/, '')}-${kind}.webp`;
}

function mimeForExtension(ext: string): string {
  switch (ext.toLowerCase()) {
    case '.png':
      return 'image/png';
    case '.webp':
      return 'image/webp';
    default:
      return 'image/jpeg';
  }
}

function extensionForFormat(format: string): string {
  return format === 'jpeg' ? '.jpg' : `.${format}`;
}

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

  private s3Endpoint(): string {
    return (
      process.env.AWS_ENDPOINT_URL_S3 ||
      `https://${this.bucket}.s3.${process.env.AWS_REGION || 'eu-central-1'}.amazonaws.com`
    ).replace(/\/$/, '');
  }

  private publicUrlFor(key: string, requestOrigin?: string): string {
    if (this.s3Client) return `${this.s3Endpoint()}/${this.bucket}/${key}`;
    return `${this.resolveLocalBaseUrl(requestOrigin)}/uploads/${key}`;
  }

  private assertFolder(folder: string): string {
    const normalized = (folder || 'listings').trim();
    if (!ALLOWED_UPLOAD_FOLDERS.has(normalized)) {
      throw new AppError('Invalid upload folder.', 400, 'VALIDATION_ERROR');
    }
    return normalized;
  }

  /**
   * Generates a presigned S3 PUT URL for direct browser-to-bucket upload.
   * The object is NOT public until `finalizePresignedUpload` validates and
   * rewrites it into optimized variants.
   */
  async getPresignedUploadUrl(options: {
    folder?: string;
    filename: string;
    contentType: string;
    requestOrigin?: string;
  }) {
    const folder = this.assertFolder(options.folder || 'listings');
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
      return {
        uploadUrl,
        fileUrl: this.publicUrlFor(key, options.requestOrigin),
        key,
        method: 'PUT' as const,
        storage: 'S3' as const,
        requiresFinalize: true,
      };
    }

    // Fallback for local/Render disk storage when S3 credentials are not set
    const baseUrl = this.resolveLocalBaseUrl(options.requestOrigin);
    return {
      uploadUrl: `${baseUrl}/api/upload/direct`,
      fileUrl: `${baseUrl}/uploads/${key}`,
      key,
      method: 'POST' as const,
      storage: 'LOCAL' as const,
      requiresFinalize: false,
    };
  }

  /** Writes bytes to S3, or to PostgreSQL + local disk when S3 is absent. */
  private async putObject(key: string, buffer: Buffer, contentType: string): Promise<void> {
    if (this.s3Client) {
      await this.s3Client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: buffer,
          ContentType: contentType,
          CacheControl: 'public, max-age=31536000, immutable',
        })
      );
      return;
    }

    // Persist binary in PostgreSQL so uploads survive ephemeral container restarts (e.g. Render free tier)
    await prisma.uploadedAsset.upsert({
      where: { key },
      create: { key, mimeType: contentType, data: buffer, sizeBytes: buffer.length },
      update: { mimeType: contentType, data: buffer, sizeBytes: buffer.length },
    });

    // Also warm local disk cache for fast static serving
    const filePath = path.resolve(this.uploadsDir, key);
    if (!filePath.startsWith(this.uploadsDir + path.sep)) {
      throw new AppError('Invalid upload file path.', 400, 'VALIDATION_ERROR');
    }
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, buffer);
  }

  /**
   * Validates and processes an uploaded image buffer, then stores the
   * optimized variants. Returns the public URL of the full-size (detail)
   * variant, which is what listings persist.
   */
  async storeImageBuffer(
    buffer: Buffer,
    options: { folder?: string; requestOrigin?: string; crop?: CropRect } = {}
  ): Promise<string> {
    const folder = this.assertFolder(options.folder || 'listings');

    try {
      // Private student ID documents are validated but never re-encoded or cropped.
      if (folder === 'id-cards') {
        const info = await inspectImage(buffer);
        const key = `${folder}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}${extensionForFormat(info.format)}`;
        await this.putObject(key, buffer, `image/${info.format}`);
        return this.publicUrlFor(key, options.requestOrigin);
      }

      const { detail, card, thumb } = await buildProductVariants(buffer, options.crop);
      const baseKey = `${folder}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.webp`;

      await Promise.all([
        this.putObject(baseKey, detail, 'image/webp'),
        this.putObject(variantKey(baseKey, 'card'), card, 'image/webp'),
        this.putObject(variantKey(baseKey, 'thumb'), thumb, 'image/webp'),
      ]);

      return this.publicUrlFor(baseKey, options.requestOrigin);
    } catch (error) {
      if (error instanceof ImageValidationError) {
        throw new AppError(error.message, 400, error.code);
      }
      if (error instanceof AppError) throw error;
      throw new AppError(
        'The image could not be processed. Please try a different photo.',
        400,
        'IMAGE_PROCESSING_FAILED'
      );
    }
  }

  /**
   * Offloads a Base64 encoded image string to storage, running it through the
   * same validation and variant pipeline as binary uploads.
   */
  async uploadBase64Image(
    base64Str: string,
    folder = 'listings',
    requestOrigin?: string,
    crop?: CropRect
  ): Promise<string> {
    const normalizedFolder = this.assertFolder(folder);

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

    const buffer = Buffer.from(matches[2], 'base64');
    return this.storeImageBuffer(buffer, { folder: normalizedFolder, requestOrigin, crop });
  }

  /**
   * Completes a presigned S3 upload: downloads the raw object, validates and
   * processes it, stores the variants, and deletes the unprocessed original so
   * nothing unvalidated stays publicly reachable.
   */
  async finalizePresignedUpload(
    key: string,
    options: { requestOrigin?: string; crop?: CropRect } = {}
  ): Promise<string> {
    if (!this.s3Client) {
      throw new AppError('Direct storage uploads are not configured.', 400, 'STORAGE_NOT_CONFIGURED');
    }

    const cleanKey = String(key || '').replace(/^\/+/, '');
    const folder = this.assertFolder(cleanKey.split('/')[0] || '');
    if (!cleanKey.startsWith(`${folder}/`)) {
      throw new AppError('Invalid upload key.', 400, 'VALIDATION_ERROR');
    }

    let buffer: Buffer;
    try {
      const object = await this.s3Client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: cleanKey })
      );
      const bytes = await object.Body?.transformToByteArray();
      buffer = Buffer.from(bytes ?? []);
    } catch {
      throw new AppError('The uploaded file could not be read back for validation.', 400, 'UPLOAD_NOT_FOUND');
    }

    const fileUrl = await this.storeImageBuffer(buffer, {
      folder,
      requestOrigin: options.requestOrigin,
      crop: options.crop,
    });

    try {
      await this.s3Client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: cleanKey }));
    } catch {
      // The processed variants are already stored; a leftover original is not fatal.
    }

    return fileUrl;
  }

  /** Reads an asset from PostgreSQL, falling back to the local disk cache. */
  async readAssetBuffer(key: string): Promise<{ mimeType: string; data: Buffer } | null> {
    const cleanKey = key.replace(/^\/+/, '');
    const [folder] = cleanKey.split('/');
    if (!folder || !ALLOWED_UPLOAD_FOLDERS.has(folder)) return null;

    const asset = await prisma.uploadedAsset.findUnique({
      where: { key: cleanKey },
      select: { mimeType: true, data: true },
    });
    if (asset) return { mimeType: asset.mimeType, data: Buffer.from(asset.data) };

    const filePath = path.resolve(this.uploadsDir, cleanKey);
    if (!filePath.startsWith(this.uploadsDir + path.sep)) return null;
    try {
      return { mimeType: mimeForExtension(path.extname(cleanKey)), data: fs.readFileSync(filePath) };
    } catch {
      return null;
    }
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

  /**
   * Backward compatibility: images uploaded before the pipeline existed have
   * no `-card`/`-thumb` variants. When such a variant is requested, generate
   * it from the original on first access and cache it. Nothing is deleted.
   */
  async getOrCreateVariant(
    key: string,
    requestOrigin?: string
  ): Promise<{ mimeType: string; data: Buffer } | null> {
    const cleanKey = key.replace(/^\/+/, '');
    const match = cleanKey.match(/^(.*)-(card|thumb)\.webp$/);
    if (!match) return null;

    const existing = await this.readAssetBuffer(cleanKey);
    if (existing) return existing;

    const stem = match[1];
    const folder = stem.split('/')[0];
    if (!ALLOWED_UPLOAD_FOLDERS.has(folder)) return null;

    let source: { mimeType: string; data: Buffer } | null = null;
    for (const ext of LEGACY_EXTENSIONS) {
      source = await this.readAssetBuffer(`${stem}${ext}`);
      if (source) break;
    }
    if (!source) return null;

    try {
      const { detail, card, thumb } = await buildProductVariants(source.data);
      const baseKey = `${stem}.webp`;
      await Promise.all([
        this.putObject(baseKey, detail, 'image/webp'),
        this.putObject(variantKey(baseKey, 'card'), card, 'image/webp'),
        this.putObject(variantKey(baseKey, 'thumb'), thumb, 'image/webp'),
      ]);
      void requestOrigin;
      const requested = match[2] === 'card' ? card : thumb;
      return { mimeType: 'image/webp', data: requested };
    } catch {
      return null;
    }
  }
}

export const storageService = new StorageService();
