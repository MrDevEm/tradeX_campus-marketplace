import { escapeHtml } from './html';
import { compressImageFile, uploadOptimizedImage } from './imageUpload';
import { showToast } from './feedback';

type Photo = { id: string; url?: string; file?: File; preview: string };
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
    if (options.container) options.container.innerHTML = photos.map((photo, i) => `
      <div class="photo-editor-item" data-photo-id="${photo.id}">
        <img src="${escapeHtml(photo.preview)}" alt="Product photo ${i + 1}" />
        <span>${i === 0 ? 'Primary photo' : `Photo ${i + 1}`}</span>
        <div class="photo-editor-actions">
          <button type="button" data-photo-action="primary" ${i === 0 || busy || options.isLocked?.() ? 'disabled' : ''} aria-label="Make photo ${i + 1} primary">Make primary</button>
          <button type="button" data-photo-action="left" ${i === 0 || busy || options.isLocked?.() ? 'disabled' : ''} aria-label="Move photo ${i + 1} earlier">Move earlier</button>
          <button type="button" data-photo-action="remove" ${busy || options.isLocked?.() ? 'disabled' : ''} aria-label="Remove photo ${i + 1}">Remove</button>
        </div>
      </div>`).join('');
    options.onPreview?.(photos[0]?.preview || '');
  };
  const release = (photo: Photo) => { if (photo.file && photo.preview.startsWith('blob:')) URL.revokeObjectURL(photo.preview); };
  const addFiles = (files: File[]) => {
    if (busy || options.isLocked?.()) return;
    if (photos.length + files.length > 5) { showToast('Choose up to five photos per listing.', 'warning'); return; }
    if (files.some(file => !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024)) {
      showToast('Choose JPEG, PNG or WebP photos up to 10 MB each.', 'warning'); return;
    }
    photos.push(...files.map(file => ({ id: crypto.randomUUID(), file, preview: URL.createObjectURL(file) })));
    render(); options.onChange?.();
  };
  options.input?.setAttribute('multiple', '');
  options.input?.addEventListener('change', () => {
    addFiles(Array.from(options.input!.files || []));
    options.input!.value = '';
  });
  options.dropzone?.addEventListener('dragover', event => { event.preventDefault(); });
  options.dropzone?.addEventListener('drop', event => {
    event.preventDefault(); addFiles(Array.from((event as DragEvent).dataTransfer?.files || []));
  });
  options.container?.addEventListener('click', event => {
    if (busy || options.isLocked?.()) return;
    const button = (event.target as Element).closest<HTMLButtonElement>('[data-photo-action]');
    const id = button?.closest<HTMLElement>('[data-photo-id]')?.dataset.photoId;
    const index = photos.findIndex(photo => photo.id === id);
    if (!button || index < 0) return;
    const action = button.dataset.photoAction;
    if (action === 'remove') release(photos.splice(index, 1)[0]);
    else if (action === 'primary') photos.unshift(photos.splice(index, 1)[0]);
    else if (action === 'left' && index > 0) [photos[index - 1], photos[index]] = [photos[index], photos[index - 1]];
    render(); options.onChange?.();
  });
  return {
    refresh: render,
    reset(urls: string[] = []) {
      if (busy) return;
      photos.forEach(release);
      photos = urls.slice(0, 5).map(url => ({ id: crypto.randomUUID(), url, preview: url }));
      render();
    },
    async upload(onProgress: (percent: number, text: string) => void = () => {}): Promise<string[]> {
      if (busy) throw new Error('Please wait for your photos to finish uploading.');
      const wasDisabled = options.input?.disabled ?? false;
      busy = true; if (options.input) options.input.disabled = true; render();
      try {
        for (const [index, photo] of photos.entries()) {
          if (photo.url || !photo.file) continue;
          onProgress(Math.round(index / photos.length * 100), `Preparing photo ${index + 1} of ${photos.length}…`);
          const compressed = await compressImageFile(photo.file);
          photo.url = await uploadOptimizedImage(compressed, 'listings', percent => {
            onProgress(Math.round((index + percent / 100) / photos.length * 100), `Uploading photo ${index + 1} of ${photos.length}: ${percent}%`);
          });
        }
        onProgress(100, 'Photos ready');
        return photos.map(photo => photo.url!);
      } finally { busy = false; if (options.input) options.input.disabled = wasDisabled; render(); }
    },
  };
}
