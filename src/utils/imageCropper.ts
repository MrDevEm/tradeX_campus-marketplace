import Cropper from 'cropperjs';
import type { CropRect } from './imageUpload';

export interface CropResult {
  crop: CropRect;
  /** Data URL of the 640x480 card crop, for an instant local preview. */
  previewUrl: string;
  croppedBlob: Blob | null;
}

interface CropperElements {
  modal: HTMLElement;
  image: HTMLImageElement;
  preview: HTMLElement;
  title: HTMLElement;
  applyBtn: HTMLButtonElement;
  resetBtn: HTMLButtonElement;
  skipBtn: HTMLButtonElement;
  closeBtn: HTMLButtonElement;
}

let elements: CropperElements | null = null;
let cropper: Cropper | null = null;
let resolveCurrent: ((result: CropResult | null) => void) | null = null;
let previousFocus: HTMLElement | null = null;

const CARD_WIDTH = 640;
const CARD_HEIGHT = 480;

function buildModal(): CropperElements {
  const modal = document.createElement('div');
  modal.className = 'modal-backdrop crop-modal';
  modal.id = 'tradex-crop-modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', 'tradex-crop-title');
  modal.innerHTML = `
    <div class="modal-box crop-modal-box">
      <div class="modal-header">
        <h3 class="modal-title" id="tradex-crop-title">Crop photo</h3>
        <button type="button" class="modal-close-btn" data-crop-action="close" aria-label="Close cropper">&times;</button>
      </div>
      <div class="modal-body">
        <div class="crop-stage">
          <img id="tradex-crop-image" alt="Photo being cropped" />
        </div>
        <div class="crop-preview-row">
          <div class="crop-card-preview">
            <span class="crop-preview-label">Card preview</span>
            <div class="crop-preview-frame" id="tradex-crop-preview" aria-hidden="true"></div>
          </div>
          <p class="crop-hint">
            Drag to reposition and pinch or scroll to zoom. The frame is 4:3, exactly
            how the photo appears on a product card. The full photo is still shown on
            the listing page.
          </p>
        </div>
        <div class="crop-actions">
          <button type="button" class="btn-view-listing" data-crop-action="reset">Reset</button>
          <button type="button" class="btn-view-listing" data-crop-action="skip">Skip cropping</button>
          <button type="button" class="btn-submit-modal" data-crop-action="apply">Use this crop</button>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  return {
    modal,
    image: modal.querySelector('#tradex-crop-image') as HTMLImageElement,
    preview: modal.querySelector('#tradex-crop-preview') as HTMLElement,
    title: modal.querySelector('#tradex-crop-title') as HTMLElement,
    applyBtn: modal.querySelector('[data-crop-action="apply"]') as HTMLButtonElement,
    resetBtn: modal.querySelector('[data-crop-action="reset"]') as HTMLButtonElement,
    skipBtn: modal.querySelector('[data-crop-action="skip"]') as HTMLButtonElement,
    closeBtn: modal.querySelector('[data-crop-action="close"]') as HTMLButtonElement,
  };
}

function teardown(): void {
  cropper?.destroy();
  cropper = null;
  elements?.modal.classList.remove('is-open');
  document.body.classList.remove('crop-modal-open');
}

function finish(result: CropResult | null): void {
  const resolve = resolveCurrent;
  resolveCurrent = null;
  teardown();
  previousFocus?.focus?.();
  previousFocus = null;
  resolve?.(result);
}

async function readCrop(): Promise<CropResult | null> {
  if (!cropper) return null;
  const data = cropper.getData(true);
  const imageData = cropper.getImageData();
  const naturalWidth = imageData.naturalWidth || imageData.width;
  const naturalHeight = imageData.naturalHeight || imageData.height;
  if (!naturalWidth || !naturalHeight) return null;

  const crop: CropRect = {
    left: data.x / naturalWidth,
    top: data.y / naturalHeight,
    width: data.width / naturalWidth,
    height: data.height / naturalHeight,
  };

  let previewUrl = '';
  let croppedBlob: Blob | null = null;
  try {
    const canvas = cropper.getCroppedCanvas({
      width: CARD_WIDTH,
      height: CARD_HEIGHT,
      imageSmoothingQuality: 'high',
    });
    if (canvas) {
      previewUrl = canvas.toDataURL('image/webp', 0.85);
      croppedBlob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob((blob) => resolve(blob), 'image/webp', 0.85);
      });
    }
  } catch {
    // Cross-origin images taint the canvas; the crop rectangle is still valid
    // and the server applies it to the stored original.
    previewUrl = '';
  }

  return { crop, previewUrl, croppedBlob };
}

/**
 * Opens the shared 4:3 cropper. Resolves with the normalized crop rectangle
 * (and a local card preview) or `null` when the user skips.
 */
export function openImageCropper(options: {
  src: string;
  title?: string;
  initialCrop?: CropRect;
}): Promise<CropResult | null> {
  if (typeof document === 'undefined') return Promise.resolve(null);

  if (!elements) elements = buildModal();
  const ui = elements;

  // A second request replaces the first.
  if (resolveCurrent) finish(null);

  previousFocus = document.activeElement as HTMLElement | null;
  ui.title.textContent = options.title || 'Crop photo';
  ui.modal.classList.add('is-open');
  document.body.classList.add('crop-modal-open');

  return new Promise<CropResult | null>((resolve) => {
    resolveCurrent = resolve;

    let started = false;
    const onImageLoad = () => {
      if (started) return;
      started = true;
      cropper?.destroy();
      cropper = new Cropper(ui.image, {
        aspectRatio: CARD_WIDTH / CARD_HEIGHT,
        viewMode: 1,
        dragMode: 'move',
        autoCropArea: 1,
        responsive: true,
        restore: false,
        guides: true,
        center: true,
        highlight: false,
        background: false,
        cropBoxMovable: true,
        cropBoxResizable: true,
        toggleDragModeOnDblclick: false,
        preview: ui.preview,
        ready: () => {
          if (options.initialCrop && cropper) {
            const imageData = cropper.getImageData();
            cropper.setData({
              x: options.initialCrop.left * imageData.naturalWidth,
              y: options.initialCrop.top * imageData.naturalHeight,
              width: options.initialCrop.width * imageData.naturalWidth,
              height: options.initialCrop.height * imageData.naturalHeight,
            });
          }
          ui.applyBtn.focus();
        },
      });
    };

    ui.image.onload = onImageLoad;
    ui.image.onerror = () => {
      finish(null);
    };
    ui.image.src = options.src;
    if (ui.image.complete && ui.image.naturalWidth > 0) onImageLoad();

    ui.applyBtn.onclick = () => {
      void readCrop().then((result) => finish(result));
    };
    ui.resetBtn.onclick = () => {
      cropper?.reset();
    };
    ui.skipBtn.onclick = () => finish(null);
    ui.closeBtn.onclick = () => finish(null);
    ui.modal.onclick = (event) => {
      if (event.target === ui.modal) finish(null);
    };
    ui.modal.onkeydown = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        finish(null);
      }
    };
  });
}
