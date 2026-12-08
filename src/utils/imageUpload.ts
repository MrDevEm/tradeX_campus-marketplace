import { ENV, isApiConfigured } from '../config/env.ts';
import { apiRequest, getStoredAuthToken } from '../services/api/client.ts';

export interface CompressedImageResult {
  blob: Blob;
  dataUrl: string;
  contentType: string;
  filename: string;
  originalBytes: number;
  compressedBytes: number;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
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

/**
 * Resizes and compresses an image client-side using Canvas (WebP with JPEG fallback)
 * to minimize upload size and accelerate marketplace loading.
 */
export async function compressImageFile(
  file: File,
  options: { maxDimension?: number; quality?: number } = {}
): Promise<CompressedImageResult> {
  const maxDimension = options.maxDimension ?? 1280;
  const quality = options.quality ?? 0.82;
  const rawDataUrl = await readFileAsDataUrl(file);

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return {
      blob: file,
      dataUrl: rawDataUrl,
      contentType: file.type || 'image/jpeg',
      filename: file.name || 'listing.jpg',
      originalBytes: file.size,
      compressedBytes: file.size,
    };
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode unavailable'));
      el.src = rawDataUrl;
    });

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) {
      throw new Error('Empty image dimensions');
    }

    const scale = Math.min(1, maxDimension / Math.max(srcW, srcH));
    const targetW = Math.max(1, Math.round(srcW * scale));
    const targetH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D unavailable');

    ctx.drawImage(img, 0, 0, targetW, targetH);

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

    if (!blob || blob.size >= file.size) {
      return {
        blob: file,
        dataUrl: rawDataUrl,
        contentType: file.type || 'image/jpeg',
        filename: file.name || 'listing.jpg',
        originalBytes: file.size,
        compressedBytes: file.size,
      };
    }

    const dataUrl = await blobToDataUrl(blob);
    const baseName = (file.name || 'listing').replace(/\.[^.]+$/, '');
    return {
      blob,
      dataUrl,
      contentType,
      filename: `${baseName}${ext}`,
      originalBytes: file.size,
      compressedBytes: blob.size,
    };
  } catch {
    return {
      blob: file,
      dataUrl: rawDataUrl,
      contentType: file.type || 'image/jpeg',
      filename: file.name || 'listing.jpg',
      originalBytes: file.size,
      compressedBytes: file.size,
    };
  }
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

/**
 * Uploads a compressed image to S3 (via presigned PUT) or /api/upload/direct,
 * reporting percentage progress and returning the final public fileUrl.
 */
export async function uploadOptimizedImage(
  compressed: CompressedImageResult,
  folder = 'listings',
  onProgress: (percent: number) => void = () => {}
): Promise<string> {
  if (!isApiConfigured()) {
    onProgress(100);
    return compressed.dataUrl;
  }

  onProgress(5);
  const presign = await apiRequest<{
    uploadUrl: string;
    fileUrl: string;
    method: 'PUT' | 'POST';
    storage: 'S3' | 'LOCAL';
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
    return presign.fileUrl;
  }

  const token = getStoredAuthToken();
  const res = await sendXhrWithProgress({
    method: 'POST',
    url: `${ENV.apiBaseUrl}/upload/direct`,
    body: JSON.stringify({ image: compressed.dataUrl, folder }),
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    onProgress,
  });

  const parsed = JSON.parse(res.responseText);
  const fileUrl = parsed?.data?.fileUrl || parsed?.fileUrl || presign?.fileUrl;
  if (!fileUrl) {
    throw new Error('Server did not return an uploaded image URL.');
  }
  return fileUrl;
}
