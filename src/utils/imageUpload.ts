import { ENV, isApiConfigured } from '../config/env.ts';
import { apiRequest, getStoredAuthToken } from '../services/api/client.ts';

export interface CropRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface CompressedImageResult {
  blob: Blob;
  dataUrl: string;
  contentType: string;
  filename: string;
  originalBytes: number;
  compressedBytes: number;
  width: number;
  height: number;
}

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/**
 * Reads the selected file immediately into memory.
 *
 * This is the fix for the mobile "Failed to read image file." failure: phones
 * can invalidate the picker's temporary file handle while the student fills in
 * the form, so we snapshot the bytes at selection time and never touch the
 * original File again.
 */
export async function readFileSnapshot(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') {
    try {
      const buffer = await file.arrayBuffer();
      if (buffer.byteLength > 0) return buffer;
    } catch {
      // Fall through to FileReader for older WebViews.
    }
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) resolve(reader.result);
      else reject(new Error('Could not read image file.'));
    };
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsArrayBuffer(file);
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Failed to encode compressed image.'));
    };
    reader.onerror = () => reject(new Error('Failed to encode compressed image.'));
    reader.readAsDataURL(blob);
  });
}

async function decodeImage(blob: Blob): Promise<{ width: number; height: number; draw: CanvasImageSource; release: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: bitmap,
        release: () => bitmap.close(),
      };
    } catch {
      // Fall back to an <img> decode below.
    }
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('This image could not be decoded. Try a different photo.'));
      el.src = objectUrl;
    });
    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      draw: img,
      release: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    throw error;
  }
}

/**
 * Resizes and compresses an image client-side using Canvas (WebP with JPEG
 * fallback). Accepts a pre-read snapshot so the original File is not needed.
 */
export async function compressImageFile(
  file: File,
  options: { maxDimension?: number; quality?: number; snapshot?: ArrayBuffer } = {}
): Promise<CompressedImageResult> {
  const maxDimension = options.maxDimension ?? 1280;
  const quality = options.quality ?? 0.82;

  const snapshot = options.snapshot ?? (await readFileSnapshot(file));
  const sourceBlob = new Blob([snapshot], { type: file.type || 'image/jpeg' });
  const originalBytes = snapshot.byteLength;

  const passthrough = async (reason?: string): Promise<CompressedImageResult> => {
    const dataUrl = await blobToDataUrl(sourceBlob);
    if (reason) console.warn(`[tradex] Image compression skipped: ${reason}`);
    return {
      blob: sourceBlob,
      dataUrl,
      contentType: file.type || 'image/jpeg',
      filename: file.name || 'listing.jpg',
      originalBytes,
      compressedBytes: originalBytes,
      width: 0,
      height: 0,
    };
  };

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return passthrough('no DOM');
  }

  let decoded: Awaited<ReturnType<typeof decodeImage>> | null = null;
  try {
    decoded = await decodeImage(sourceBlob);
    const srcW = decoded.width;
    const srcH = decoded.height;
    if (!srcW || !srcH) throw new Error('Empty image dimensions');

    const scale = Math.min(1, maxDimension / Math.max(srcW, srcH));
    const targetW = Math.max(1, Math.round(srcW * scale));
    const targetH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D unavailable');

    ctx.drawImage(decoded.draw, 0, 0, targetW, targetH);

    const tryFormat = (mime: string): Promise<Blob | null> =>
      new Promise((resolve) => canvas.toBlob((b) => resolve(b), mime, quality));

    let blob = await tryFormat('image/webp');
    let contentType = 'image/webp';
    let ext = '.webp';

    if (!blob || blob.type !== 'image/webp') {
      blob = await tryFormat('image/jpeg');
      contentType = 'image/jpeg';
      ext = '.jpg';
    }

    if (!blob || blob.size >= originalBytes) {
      return {
        ...(await passthrough()),
        width: srcW,
        height: srcH,
      };
    }

    const dataUrl = await blobToDataUrl(blob);
    const baseName = (file.name || 'listing').replace(/\.[^.]+$/, '');
    return {
      blob,
      dataUrl,
      contentType,
      filename: `${baseName}${ext}`,
      originalBytes,
      compressedBytes: blob.size,
      width: srcW,
      height: srcH,
    };
  } catch (error) {
    // A decode failure must not block publishing: the server re-validates and
    // rejects genuinely broken files with a clear message.
    return passthrough(error instanceof Error ? error.message : 'decode failed');
  } finally {
    decoded?.release();
  }
}

export function serializeCrop(crop?: CropRect): string | undefined {
  if (!crop) return undefined;
  const round = (value: number) => Math.min(1, Math.max(0, value)).toFixed(4);
  return [round(crop.left), round(crop.top), round(crop.width), round(crop.height)].join(',');
}

function sendXhrWithProgress(options: {
  method: 'PUT' | 'POST';
  url: string;
  body: Blob | string;
  headers: Record<string, string>;
  onProgress: (percent: number) => void;
}): Promise<{ status: number; responseText: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(options.method, options.url, true);
    Object.entries(options.headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        const pct = Math.min(99, Math.max(1, Math.round((evt.loaded / evt.total) * 100)));
        options.onProgress(pct);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        options.onProgress(100);
        resolve({ status: xhr.status, responseText: xhr.responseText });
      } else {
        let msg = `Upload failed (${xhr.status})`;
        try {
          const parsed = JSON.parse(xhr.responseText);
          msg = parsed?.error?.message || parsed?.message || msg;
        } catch {
          // ignore
        }
        reject(new Error(msg));
      }
    };

    xhr.onerror = () => reject(new Error('Network error while uploading image.'));
    xhr.ontimeout = () => reject(new Error('Image upload timed out. Please retry.'));
    xhr.timeout = ENV.requestTimeoutMs;
    xhr.send(options.body);
  });
}

function parseFileUrl(responseText: string, fallback?: string): string {
  const parsed = JSON.parse(responseText);
  const fileUrl = parsed?.data?.fileUrl || parsed?.fileUrl || fallback;
  if (!fileUrl) {
    throw new Error('Server did not return an uploaded image URL.');
  }
  return fileUrl;
}

/**
 * Uploads an image to storage, reporting percentage progress.
 *
 * Preferred path is a raw binary POST (no base64 inflation). Presigned S3
 * uploads are finalized server-side so the bytes are validated before the
 * image becomes publicly reachable.
 */
export async function uploadOptimizedImage(
  compressed: CompressedImageResult,
  folder = 'listings',
  onProgress: (percent: number) => void = () => {},
  crop?: CropRect
): Promise<string> {
  if (!isApiConfigured()) {
    onProgress(100);
    return compressed.dataUrl;
  }

  if (compressed.compressedBytes > MAX_UPLOAD_BYTES) {
    throw new Error('That photo is larger than 10 MB. Please choose a smaller image.');
  }

  onProgress(5);
  const cropParam = serializeCrop(crop);
  const presign = await apiRequest<{
    uploadUrl: string;
    fileUrl: string;
    key?: string;
    method: 'PUT' | 'POST';
    storage: 'S3' | 'LOCAL';
    requiresFinalize?: boolean;
  }>('/upload/presigned-url', {
    method: 'POST',
    body: {
      filename: compressed.filename,
      contentType: compressed.contentType,
      folder,
    },
  });

  if (presign?.storage === 'S3' && presign.method === 'PUT') {
    await sendXhrWithProgress({
      method: 'PUT',
      url: presign.uploadUrl,
      body: compressed.blob,
      headers: { 'Content-Type': compressed.contentType },
      onProgress,
    });

    // Validate + generate variants server-side before the URL is used.
    const finalized = await apiRequest<{ fileUrl: string }>('/upload/finalize', {
      method: 'POST',
      body: { key: presign.key, crop: cropParam },
    });
    return finalized?.fileUrl || presign.fileUrl;
  }

  const token = getStoredAuthToken();
  const query = new URLSearchParams({ folder });
  if (cropParam) query.set('crop', cropParam);

  try {
    const res = await sendXhrWithProgress({
      method: 'POST',
      url: `${ENV.apiBaseUrl}/upload/direct?${query.toString()}`,
      body: compressed.blob,
      headers: {
        'Content-Type': compressed.contentType,
        Accept: 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      onProgress,
    });
    return parseFileUrl(res.responseText, presign?.fileUrl);
  } catch (error) {
    // Older servers only accept the base64 JSON contract.
    const message = error instanceof Error ? error.message : '';
    if (!/415|400|Unsupported|required/i.test(message)) throw error;

    const res = await sendXhrWithProgress({
      method: 'POST',
      url: `${ENV.apiBaseUrl}/upload/direct`,
      body: JSON.stringify({ image: compressed.dataUrl, folder, crop: cropParam }),
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      onProgress,
    });
    return parseFileUrl(res.responseText, presign?.fileUrl);
  }
}
