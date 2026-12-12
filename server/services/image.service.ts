import sharp from 'sharp';

/**
 * Centralized product image pipeline.
 *
 * Every upload path (raw binary, base64 JSON, presigned S3 finalize) funnels
 * through here so that only validated, orientation-corrected, metadata-free
 * WebP variants ever become publicly reachable.
 */

export const IMAGE_LIMITS = {
  /** Hard per-file cap for a single uploaded image. */
  maxUploadBytes: 12 * 1024 * 1024,
  /** Smallest accepted edge; below this a product card cannot look sharp. */
  minDimension: 64,
  /** Largest accepted edge. */
  maxDimension: 12000,
  /** Guard against decompression bombs (50 MP). */
  maxPixels: 50_000_000,
} as const;

export const PRODUCT_VARIANTS = {
  thumb: { maxDimension: 320, quality: 78 },
  card: { width: 640, height: 480, quality: 80 },
  detail: { maxDimension: 1280, quality: 82 },
} as const;

export type ProductVariantName = keyof typeof PRODUCT_VARIANTS;

/** Normalized crop rectangle (0..1) relative to the oriented image. */
export interface CropRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface ImageInfo {
  format: 'jpeg' | 'png' | 'webp';
  width: number;
  height: number;
  bytes: number;
}

export class ImageValidationError extends Error {
  readonly code: string;

  constructor(message: string, code = 'INVALID_IMAGE') {
    super(message);
    this.name = 'ImageValidationError';
    this.code = code;
  }
}

const SUPPORTED_FORMATS = new Set(['jpeg', 'png', 'webp']);

function assertBuffer(buffer: Buffer): void {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new ImageValidationError('The uploaded file is empty.', 'EMPTY_IMAGE');
  }
  if (buffer.length > IMAGE_LIMITS.maxUploadBytes) {
    throw new ImageValidationError(
      `Images must be ${Math.round(IMAGE_LIMITS.maxUploadBytes / (1024 * 1024))} MB or smaller.`,
      'IMAGE_TOO_LARGE'
    );
  }
}

/**
 * Validates real image content (not just the declared MIME type) and returns
 * its dimensions. Throws ImageValidationError for anything unusable.
 */
export async function inspectImage(buffer: Buffer): Promise<ImageInfo> {
  assertBuffer(buffer);

  let metadata: sharp.Metadata;
  try {
    metadata = await sharp(buffer, {
      failOn: 'warning',
      limitInputPixels: IMAGE_LIMITS.maxPixels,
    }).metadata();
  } catch {
    throw new ImageValidationError(
      'That file is not a readable image. It may be corrupted or in an unsupported format.',
      'CORRUPT_IMAGE'
    );
  }

  const format = metadata.format;
  if (!format || !SUPPORTED_FORMATS.has(format)) {
    throw new ImageValidationError(
      'Only JPEG, PNG, and WebP images are supported.',
      'UNSUPPORTED_IMAGE_TYPE'
    );
  }

  const width = metadata.width ?? 0;
  const height = metadata.height ?? 0;
  if (!width || !height) {
    throw new ImageValidationError('The image has no readable dimensions.', 'CORRUPT_IMAGE');
  }
  if (width < IMAGE_LIMITS.minDimension || height < IMAGE_LIMITS.minDimension) {
    throw new ImageValidationError(
      `Images must be at least ${IMAGE_LIMITS.minDimension}×${IMAGE_LIMITS.minDimension} pixels.`,
      'IMAGE_TOO_SMALL'
    );
  }
  if (
    width > IMAGE_LIMITS.maxDimension ||
    height > IMAGE_LIMITS.maxDimension ||
    width * height > IMAGE_LIMITS.maxPixels
  ) {
    throw new ImageValidationError(
      `Images must be at most ${IMAGE_LIMITS.maxDimension} pixels on a side.`,
      'IMAGE_TOO_LARGE'
    );
  }

  return { format: format as ImageInfo['format'], width, height, bytes: buffer.length };
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** Parses a `left,top,width,height` normalized crop string. */
export function parseCropParam(raw: unknown): CropRect | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const parts = raw.split(',').map((part) => Number(part.trim()));
  if (parts.length !== 4 || parts.some((part) => !Number.isFinite(part))) return undefined;
  const [left, top, width, height] = parts;
  if (width <= 0 || height <= 0) return undefined;
  return {
    left: clamp01(left),
    top: clamp01(top),
    width: Math.min(1, width),
    height: Math.min(1, height),
  };
}

/**
 * Resolves the crop rectangle in pixels for an oriented image.
 * Falls back to a centered 4:3 crop when the client sent no crop.
 */
function resolveCropPixels(
  imageWidth: number,
  imageHeight: number,
  crop?: CropRect
): { left: number; top: number; width: number; height: number } {
  if (crop) {
    const left = Math.round(clamp01(crop.left) * imageWidth);
    const top = Math.round(clamp01(crop.top) * imageHeight);
    const width = Math.max(1, Math.min(imageWidth - left, Math.round(crop.width * imageWidth)));
    const height = Math.max(1, Math.min(imageHeight - top, Math.round(crop.height * imageHeight)));
    if (width >= 1 && height >= 1) return { left, top, width, height };
  }

  const targetRatio = PRODUCT_VARIANTS.card.width / PRODUCT_VARIANTS.card.height;
  let width = imageWidth;
  let height = Math.round(imageWidth / targetRatio);
  if (height > imageHeight) {
    height = imageHeight;
    width = Math.round(imageHeight * targetRatio);
  }
  return {
    left: Math.max(0, Math.round((imageWidth - width) / 2)),
    top: Math.max(0, Math.round((imageHeight - height) / 2)),
    width: Math.max(1, width),
    height: Math.max(1, height),
  };
}

export interface ProductVariantBuffers {
  detail: Buffer;
  card: Buffer;
  thumb: Buffer;
  info: ImageInfo;
}

/**
 * Produces the three product variants:
 *  - detail: complete image, max 1280px, original proportions
 *  - card:   640×480 (4:3) using the user's crop or a centered crop
 *  - thumb:  max 320px, original proportions
 *
 * EXIF orientation is applied and all metadata (including GPS) is dropped.
 * Images are never upscaled.
 */
export async function buildProductVariants(
  buffer: Buffer,
  crop?: CropRect
): Promise<ProductVariantBuffers> {
  const info = await inspectImage(buffer);

  // Normalize orientation first so crop coordinates and dimensions agree.
  const oriented = await sharp(buffer, { failOn: 'warning', limitInputPixels: IMAGE_LIMITS.maxPixels })
    .rotate()
    .toBuffer({ resolveWithObject: true });

  const width = oriented.info.width;
  const height = oriented.info.height;
  const region = resolveCropPixels(width, height, crop);

  const [detail, card, thumb] = await Promise.all([
    sharp(oriented.data)
      .resize({
        width: PRODUCT_VARIANTS.detail.maxDimension,
        height: PRODUCT_VARIANTS.detail.maxDimension,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: PRODUCT_VARIANTS.detail.quality })
      .toBuffer(),
    sharp(oriented.data)
      .extract(region)
      .resize({
        width: PRODUCT_VARIANTS.card.width,
        height: PRODUCT_VARIANTS.card.height,
        fit: 'cover',
        position: 'centre',
      })
      .webp({ quality: PRODUCT_VARIANTS.card.quality })
      .toBuffer(),
    sharp(oriented.data)
      .resize({
        width: PRODUCT_VARIANTS.thumb.maxDimension,
        height: PRODUCT_VARIANTS.thumb.maxDimension,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: PRODUCT_VARIANTS.thumb.quality })
      .toBuffer(),
  ]);

  return { detail, card, thumb, info };
}

/**
 * Non-product images (avatars, chat attachments) are validated, orientation
 * corrected, metadata stripped, and bounded — but not cropped.
 */
export async function normalizeImage(buffer: Buffer, maxDimension = 1280): Promise<Buffer> {
  await inspectImage(buffer);
  return sharp(buffer, { failOn: 'warning', limitInputPixels: IMAGE_LIMITS.maxPixels })
    .rotate()
    .resize({ width: maxDimension, height: maxDimension, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer();
}

/** Maps a validation failure onto an HTTP-safe AppError-compatible shape. */
export function toUploadError(error: unknown): { message: string; code: string } {
  if (error instanceof ImageValidationError) {
    return { message: error.message, code: error.code };
  }
  return {
    message: 'The image could not be processed. Please try a different photo.',
    code: 'IMAGE_PROCESSING_FAILED',
  };
}
