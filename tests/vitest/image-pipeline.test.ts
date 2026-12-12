import { describe, it, expect } from 'vitest';
import sharp from 'sharp';
import {
  buildProductVariants,
  inspectImage,
  parseCropParam,
  ImageValidationError,
  IMAGE_LIMITS,
} from '../../server/services/image.service.ts';
import { variantKey } from '../../server/services/storage.service.ts';

async function makeImage(
  width: number,
  height: number,
  options: { format?: 'jpeg' | 'png' | 'webp'; orientation?: number } = {}
): Promise<Buffer> {
  const format = options.format ?? 'jpeg';
  let pipeline = sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 30, g: 120, b: 90 },
    },
  });

  if (format === 'jpeg') pipeline = pipeline.jpeg({ quality: 90 });
  else if (format === 'png') pipeline = pipeline.png();
  else pipeline = pipeline.webp({ quality: 90 });

  if (options.orientation) {
    pipeline = pipeline.withMetadata({ orientation: options.orientation });
  }

  return pipeline.toBuffer();
}

async function dimensions(buffer: Buffer) {
  const meta = await sharp(buffer).metadata();
  return { width: meta.width ?? 0, height: meta.height ?? 0, format: meta.format };
}

describe('image pipeline: variant generation', () => {
  it('produces 4:3 card, bounded detail and thumb for a landscape image', async () => {
    const source = await makeImage(1600, 900);
    const { detail, card, thumb } = await buildProductVariants(source);

    expect(await dimensions(card)).toMatchObject({ width: 640, height: 480, format: 'webp' });
    const detailMeta = await dimensions(detail);
    expect(detailMeta.width).toBe(1280);
    expect(detailMeta.height).toBe(720);
    const thumbMeta = await dimensions(thumb);
    expect(Math.max(thumbMeta.width, thumbMeta.height)).toBeLessThanOrEqual(320);
  });

  it('keeps portrait proportions on detail while cropping the card to 4:3', async () => {
    const source = await makeImage(900, 1600);
    const { detail, card } = await buildProductVariants(source);

    expect(await dimensions(card)).toMatchObject({ width: 640, height: 480 });
    const detailMeta = await dimensions(detail);
    expect(detailMeta.height).toBe(1280);
    expect(detailMeta.width).toBe(720);
  });

  it('handles square, extremely wide and extremely tall images', async () => {
    for (const [width, height] of [
      [1000, 1000],
      [4000, 400],
      [400, 4000],
    ]) {
      const source = await makeImage(width, height);
      const { detail, card, thumb } = await buildProductVariants(source);

      expect(await dimensions(card)).toMatchObject({ width: 640, height: 480 });
      const detailMeta = await dimensions(detail);
      expect(Math.max(detailMeta.width, detailMeta.height)).toBeLessThanOrEqual(1280);
      const thumbMeta = await dimensions(thumb);
      expect(Math.max(thumbMeta.width, thumbMeta.height)).toBeLessThanOrEqual(320);
    }
  });

  it('downscales high-resolution images without upscaling small ones', async () => {
    const highRes = await buildProductVariants(await makeImage(6000, 4000));
    expect(await dimensions(highRes.detail)).toMatchObject({ width: 1280, height: 853 });

    const lowRes = await buildProductVariants(await makeImage(200, 150));
    expect(await dimensions(lowRes.detail)).toMatchObject({ width: 200, height: 150 });
  });

  it('applies EXIF orientation before cropping', async () => {
    const source = await makeImage(400, 200, { orientation: 6 });
    const { detail } = await buildProductVariants(source);
    const meta = await dimensions(detail);
    // Orientation 6 rotates 90°, so the stored image is portrait.
    expect(meta.height).toBeGreaterThan(meta.width);
  });

  it('strips metadata from the output', async () => {
    const source = await makeImage(800, 600, { orientation: 3 });
    const { detail } = await buildProductVariants(source);
    const meta = await sharp(detail).metadata();
    expect(meta.orientation).toBeUndefined();
    expect(meta.exif).toBeUndefined();
  });

  it('honours a user crop rectangle', async () => {
    const source = await makeImage(1200, 900);
    const crop = { left: 0.5, top: 0, width: 0.5, height: 0.75 };
    const { card } = await buildProductVariants(source, crop);
    expect(await dimensions(card)).toMatchObject({ width: 640, height: 480 });
  });
});

describe('image pipeline: validation', () => {
  it('rejects corrupted bytes', async () => {
    const corrupt = Buffer.from('this is definitely not an image');
    await expect(inspectImage(corrupt)).rejects.toBeInstanceOf(ImageValidationError);
    await expect(buildProductVariants(corrupt)).rejects.toMatchObject({ code: 'CORRUPT_IMAGE' });
  });

  it('rejects unsupported formats', async () => {
    const gif = await sharp({ create: { width: 200, height: 200, channels: 3, background: '#fff' } })
      .gif()
      .toBuffer();
    await expect(inspectImage(gif)).rejects.toMatchObject({ code: 'UNSUPPORTED_IMAGE_TYPE' });
  });

  it('rejects images below the minimum dimension', async () => {
    const tiny = await makeImage(IMAGE_LIMITS.minDimension - 1, 200);
    await expect(inspectImage(tiny)).rejects.toMatchObject({ code: 'IMAGE_TOO_SMALL' });
  });

  it('rejects empty payloads', async () => {
    await expect(inspectImage(Buffer.alloc(0))).rejects.toMatchObject({ code: 'EMPTY_IMAGE' });
  });

  it('accepts PNG and WebP sources', async () => {
    expect((await inspectImage(await makeImage(300, 300, { format: 'png' }))).format).toBe('png');
    expect((await inspectImage(await makeImage(300, 300, { format: 'webp' }))).format).toBe('webp');
  });
});

describe('image pipeline: helpers', () => {
  it('derives variant keys by convention', () => {
    expect(variantKey('listings/abc.webp', 'card')).toBe('listings/abc-card.webp');
    expect(variantKey('listings/abc.png', 'thumb')).toBe('listings/abc-thumb.webp');
  });

  it('parses and clamps crop parameters', () => {
    expect(parseCropParam('0.1,0.2,0.5,0.4')).toEqual({
      left: 0.1,
      top: 0.2,
      width: 0.5,
      height: 0.4,
    });
    expect(parseCropParam('bad')).toBeUndefined();
    expect(parseCropParam('0,0,0,0')).toBeUndefined();
    expect(parseCropParam('-1,-1,2,2')).toEqual({ left: 0, top: 0, width: 1, height: 1 });
  });
});
