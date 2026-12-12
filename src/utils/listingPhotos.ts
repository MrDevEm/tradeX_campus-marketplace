import { escapeHtml } from './html';
import {
  compressImageFile,
  readFileSnapshot,
  uploadOptimizedImage,
  type CompressedImageResult,
  type CropRect,
} from './imageUpload';
import { openImageCropper } from './imageCropper';
import { showToast } from './feedback';

type Photo = {
  id: string;
  /** Public URL once uploaded (or for photos loaded from an existing listing). */
  url?: string;
  file?: File;
  /** Bytes captured at selection time so the picker's temp file can expire. */
  snapshot?: ArrayBuffer;
  /** Current preview (cropped when a crop is applied). */
  preview: string;
  /** Untouched preview of the original image. */
  originalPreview: string;
  crop?: CropRect;
  cropped: boolean;
  /** An existing URL whose crop changed and must be re-uploaded. */
  dirty: boolean;
  /** Original bytes of an existing URL photo being re-cropped. */
  sourceBlob?: Blob;
  prepared?: Promise<CompressedImageResult>;
};

const MAX_PHOTOS = 5;
const MAX_BYTES = 10 * 1024 * 1024;
const ACCEPTED_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];

function createPhotoId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `photo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function isAcceptedImageFile(file: File): boolean {
  if (file.type && ACCEPTED_TYPES.includes(file.type.toLowerCase())) return true;
  if (!file.type && /\.(jpe?g|png|webp)$/i.test(file.name)) return true;
  return false;
}

/** One ordered photo list for both student and staff publishing. First photo is primary. */
export function initListingPhotos(options: {
  input: HTMLInputElement | null;
  container: HTMLElement | null;
  dropzone?: HTMLElement | null;
  onPreview?: (src: string) => void;
  onChange?: () => void;
  isLocked?: () => boolean;
}) {
  let photos: Photo[] = [];
  let busy = false;

  const render = () => {
    if (options.container) {
      options.container.innerHTML = photos
        .map(
          (photo, i) => `
      <div class="photo-editor-item" data-photo-id="${photo.id}">
        <div class="photo-editor-frame">
          <img src="${escapeHtml(photo.preview)}" alt="Product photo ${i + 1}" loading="lazy" decoding="async" />
          ${photo.cropped ? '<span class="photo-editor-cropped-badge">4:3 cropped</span>' : ''}
        </div>
        <span class="photo-editor-label">${i === 0 ? 'Primary photo' : `Photo ${i + 1}`}</span>
        <details class="photo-editor-menu">
          <summary>Manage photo</summary>
          <div class="photo-editor-actions">
          <button type="button" data-photo-action="crop" ${busy || options.isLocked?.() ? 'disabled' : ''} aria-label="Crop photo ${i + 1}">Crop</button>
          ${photo.cropped ? `<button type="button" data-photo-action="reset-crop" ${busy || options.isLocked?.() ? 'disabled' : ''} aria-label="Reset crop for photo ${i + 1}">Reset crop</button>` : ''}
          <button type="button" data-photo-action="primary" ${i === 0 || busy || options.isLocked?.() ? 'disabled' : ''} aria-label="Make photo ${i + 1} primary">Make primary</button>
          <button type="button" data-photo-action="left" ${i === 0 || busy || options.isLocked?.() ? 'disabled' : ''} aria-label="Move photo ${i + 1} earlier">Move earlier</button>
          <button type="button" data-photo-action="remove" ${busy || options.isLocked?.() ? 'disabled' : ''} aria-label="Remove photo ${i + 1}">Remove</button>
          </div>
        </details>
      </div>`
        )
        .join('');
    }
    options.onPreview?.(photos[0]?.preview || '');
  };

  const release = (photo: Photo) => {
    if (photo.preview.startsWith('blob:')) URL.revokeObjectURL(photo.preview);
    if (photo.originalPreview.startsWith('blob:') && photo.originalPreview !== photo.preview) {
      URL.revokeObjectURL(photo.originalPreview);
    }
  };

  const addFiles = async (files: File[]): Promise<void> => {
    if (busy || options.isLocked?.()) return;
    if (photos.length + files.length > MAX_PHOTOS) {
      showToast('Choose up to five photos per listing.', 'warning');
      return;
    }
    const invalid = files.find(
      (file) => !isAcceptedImageFile(file) || file.size > MAX_BYTES
    );
    if (invalid) {
      showToast('Choose JPEG, PNG or WebP photos up to 10 MB each.', 'warning');
      return;
    }

    // Snapshot every file now, while the picker's handle is still valid.
    const prepared = await Promise.all(
      files.map(async (file) => {
        try {
          const snapshot = await readFileSnapshot(file);
          return { file, snapshot };
        } catch {
          return { file, snapshot: null };
        }
      })
    );

    const failed = prepared.filter((entry) => !entry.snapshot);
    if (failed.length) {
      showToast(
        `${failed.length === 1 ? 'One photo' : `${failed.length} photos`} could not be read. Please select ${failed.length === 1 ? 'it' : 'them'} again.`,
        'error'
      );
    }

    for (const { file, snapshot } of prepared) {
      if (!snapshot) continue;
      const preview = URL.createObjectURL(new Blob([snapshot], { type: file.type }));
      const photo: Photo = {
        id: createPhotoId(),
        file,
        snapshot,
        preview,
        originalPreview: preview,
        cropped: false,
        dirty: false,
      };
      // Prepare the compressed bytes immediately so publish is fast and decode
      // problems surface while the student is still on the form.
      photo.prepared = compressImageFile(file, { snapshot });
      photos.push(photo);
    }

    render();
    options.onChange?.();
  };

  const cropPhoto = async (photo: Photo): Promise<void> => {
    let src = photo.originalPreview;
    let tempUrl: string | null = null;
    let sourceBlob: Blob | null = null;

    if (photo.url && !photo.file) {
      try {
        const response = await fetch(photo.url, { mode: 'cors' });
        if (!response.ok) throw new Error('fetch failed');
        sourceBlob = await response.blob();
        tempUrl = URL.createObjectURL(sourceBlob);
        src = tempUrl;
      } catch {
        showToast(
          'This photo is stored on another server, so it cannot be cropped here. Add a new photo to crop it.',
          'warning'
        );
        return;
      }
    }

    try {
      const result = await openImageCropper({
        src,
        title: 'Crop photo for the product card',
        initialCrop: photo.crop,
      });
      if (!result) return;

      photo.crop = result.crop;
      photo.cropped = true;
      if (result.previewUrl) photo.preview = result.previewUrl;
      if (sourceBlob) {
        photo.sourceBlob = sourceBlob;
        photo.dirty = true;
      }
      render();
      options.onChange?.();
    } finally {
      if (tempUrl) URL.revokeObjectURL(tempUrl);
    }
  };

  options.input?.setAttribute('multiple', '');
  options.input?.addEventListener('change', () => {
    const selected = Array.from(options.input!.files || []);
    options.input!.value = '';
    void addFiles(selected);
  });
  options.dropzone?.addEventListener('dragover', (event) => {
    event.preventDefault();
  });
  options.dropzone?.addEventListener('drop', (event) => {
    event.preventDefault();
    void addFiles(Array.from((event as DragEvent).dataTransfer?.files || []));
  });
  options.container?.addEventListener('click', (event) => {
    if (busy || options.isLocked?.()) return;
    const button = (event.target as Element).closest<HTMLButtonElement>('[data-photo-action]');
    const id = button?.closest<HTMLElement>('[data-photo-id]')?.dataset.photoId;
    const index = photos.findIndex((photo) => photo.id === id);
    if (!button || index < 0) return;
    const action = button.dataset.photoAction;
    const photo = photos[index];

    if (action === 'crop') {
      void cropPhoto(photo);
      return;
    }
    if (action === 'reset-crop') {
      photo.crop = undefined;
      photo.cropped = false;
      photo.sourceBlob = undefined;
      photo.dirty = false;
      photo.preview = photo.url ?? photo.originalPreview;
    } else if (action === 'remove') {
      release(photos.splice(index, 1)[0]);
    } else if (action === 'primary') {
      photos.unshift(photos.splice(index, 1)[0]);
    } else if (action === 'left' && index > 0) {
      [photos[index - 1], photos[index]] = [photos[index], photos[index - 1]];
    }
    render();
    options.onChange?.();
  });

  return {
    refresh: render,
    reset(urls: string[] = []) {
      if (busy) return;
      photos.forEach(release);
      photos = urls.slice(0, MAX_PHOTOS).map((url) => ({
        id: createPhotoId(),
        url,
        preview: url,
        originalPreview: url,
        cropped: false,
        dirty: false,
      }));
      render();
    },
    async upload(
      onProgress: (percent: number, text: string) => void = () => {}
    ): Promise<string[]> {
      if (busy) throw new Error('Please wait for your photos to finish uploading.');
      const wasDisabled = options.input?.disabled ?? false;
      busy = true;
      if (options.input) options.input.disabled = true;
      render();
      try {
        for (const [index, photo] of photos.entries()) {
          if (photo.url && !photo.dirty) continue;
          onProgress(
            Math.round((index / photos.length) * 100),
            `Preparing photo ${index + 1} of ${photos.length}…`
          );

          let compressed: CompressedImageResult;
          try {
            if (photo.file) {
              compressed = await (photo.prepared ??
                compressImageFile(photo.file, { snapshot: photo.snapshot }));
            } else if (photo.sourceBlob) {
              const blob = photo.sourceBlob;
              const file = new File([blob], 'photo.jpg', { type: blob.type || 'image/jpeg' });
              compressed = await compressImageFile(file, { snapshot: await blob.arrayBuffer() });
            } else {
              continue;
            }
          } catch (error) {
            throw new Error(
              `Photo ${index + 1} could not be prepared. ${
                error instanceof Error ? error.message : 'Please choose it again.'
              }`
            );
          }

          try {
            photo.url = await uploadOptimizedImage(
              compressed,
              'listings',
              (percent) => {
                onProgress(
                  Math.round(((index + percent / 100) / photos.length) * 100),
                  `Uploading photo ${index + 1} of ${photos.length}: ${percent}%`
                );
              },
              photo.crop
            );
            photo.dirty = false;
          } catch (error) {
            throw new Error(
              `Photo ${index + 1} failed to upload. ${
                error instanceof Error ? error.message : 'Please try again.'
              }`
            );
          }
        }
        onProgress(100, 'Photos ready');
        return photos.map((photo) => photo.url!).filter(Boolean);
      } finally {
        busy = false;
        if (options.input) options.input.disabled = wasDisabled;
        render();
      }
    },
  };
}
