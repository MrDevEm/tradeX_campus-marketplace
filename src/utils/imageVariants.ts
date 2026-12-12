/**
 * Helpers for the optimized image variants produced by the server pipeline.
 *
 * Managed uploads live under `/uploads/...` and are stored as:
 *   listings/<id>.webp        -> detail (max 1280px, complete image)
 *   listings/<id>-card.webp   -> 640x480 4:3 crop
 *   listings/<id>-thumb.webp  -> max 320px
 *
 * Legacy images (uploaded before the pipeline) have no variants; the server
 * generates them on first request, and `onerror` falls back to the original.
 */

export type ImageVariantKind = 'detail' | 'card' | 'thumb';

const PLACEHOLDER_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480" role="img" aria-label="Image unavailable">
  <rect width="640" height="480" fill="#f1efe8"/>
  <g fill="none" stroke="#b9b5a8" stroke-width="10" stroke-linecap="round" stroke-linejoin="round">
    <rect x="196" y="166" width="248" height="168" rx="18"/>
    <circle cx="262" cy="222" r="16"/>
    <path d="M212 312l74-74 56 56 34-34 52 52"/>
  </g>
</svg>`;

/** Inline placeholder used when a product image is missing or broken. */
export const IMAGE_PLACEHOLDER = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(PLACEHOLDER_SVG)}`;

export function isManagedImageUrl(url: string | undefined | null): boolean {
  return typeof url === 'string' && url.includes('/uploads/');
}

/** Returns the URL of a specific variant, or the original for unmanaged images. */
export function variantUrl(url: string, kind: ImageVariantKind): string {
  if (!url || !isManagedImageUrl(url)) return url;
  if (kind === 'detail') return url;

  const [base, query] = url.split('?');
  const stripped = base.replace(/\.[a-zA-Z0-9]+$/, '');
  return `${stripped}-${kind}.webp${query ? `?${query}` : ''}`;
}

/** `srcset` for managed uploads; undefined for external/static images. */
export function buildSrcSet(url: string): string | undefined {
  if (!isManagedImageUrl(url)) return undefined;
  return [
    `${variantUrl(url, 'thumb')} 320w`,
    `${variantUrl(url, 'card')} 640w`,
    `${url} 1280w`,
  ].join(', ');
}

export const CARD_IMAGE_SIZES = '(max-width: 767px) 46vw, (max-width: 1100px) 30vw, 300px';
export const THUMB_IMAGE_SIZES = '44px';

/**
 * Inline `onerror` handler that swaps a broken image for the placeholder and
 * then, if the failure came from a variant URL, retries the original.
 */
export function imageFallbackAttributes(originalUrl: string): string {
  return `data-fallback="${escapeAttribute(originalUrl)}" onerror="window.__tradexImageFallback && window.__tradexImageFallback(this)"`;
}

function escapeAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Installs the shared broken-image handler once. It first retries the original
 * URL (legacy images without variants), then shows the placeholder.
 */
/** Sets an <img> source with the shared broken-image fallback attached. */
export function setImageSource(
  img: HTMLImageElement,
  url: string,
  options: { srcset?: string; sizes?: string } = {}
): void {
  img.dataset.fallback = url;
  delete img.dataset.fallbackTried;
  img.onerror = () => {
    (window as unknown as { __tradexImageFallback?: (el: HTMLImageElement) => void }).__tradexImageFallback?.(img);
  };
  if (options.srcset) {
    img.srcset = options.srcset;
    img.sizes = options.sizes ?? '';
  } else {
    img.removeAttribute('srcset');
    img.removeAttribute('sizes');
  }
  img.src = url;
}

export function installImageFallbackHandler(): void {
  if (typeof window === 'undefined') return;
  const target = window as unknown as {
    __tradexImageFallback?: (img: HTMLImageElement) => void;
  };
  if (target.__tradexImageFallback) return;

  target.__tradexImageFallback = (img: HTMLImageElement) => {
    const fallback = img.dataset.fallback;
    const triedOriginal = img.dataset.fallbackTried === 'true';
    if (fallback && !triedOriginal && img.currentSrc !== fallback) {
      img.dataset.fallbackTried = 'true';
      img.removeAttribute('srcset');
      img.src = fallback;
      return;
    }
    img.onerror = null;
    img.src = IMAGE_PLACEHOLDER;
  };
}
