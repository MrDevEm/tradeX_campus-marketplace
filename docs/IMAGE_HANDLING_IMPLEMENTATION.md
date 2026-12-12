# tradeX Image Handling — Implementation Report

**Scope:** product images on the buyer feed, listing detail/gallery, admin product table, chat product thumbnails, and the listing create/edit upload flow.
**Baseline:** `docs/IMAGE_HANDLING_AUDIT.md` (source inspected at `HEAD d1edf49`).

> Note on the audit: it states `sharp` is not in `package.json`. At implementation time `sharp@0.34.5` and `cropperjs@1.7.0` were both already declared as dependencies (unused for this purpose). No new dependency was added.

---

## 1. Changes implemented

### 1.1 Product card display

- Product cards now use a single consistent **4:3** frame (`aspect-ratio: 4 / 3`) at desktop, tablet, and mobile. The old `220px` / `200px` / `184px` fixed heights and the mobile `aspect-ratio: 1` override are gone.
- `object-fit` changed from `contain` to **`cover`** with `object-position: center`, so portrait and landscape photos fill the card evenly instead of letterboxing.
- Images render with explicit `width="640" height="480"` and a fixed-ratio container, so there is no layout shift and no stretching, distortion, or overflow.
- Existing card design (badges, condition tag, photo count, price row, seller row, action buttons) is untouched.

### 1.2 Cropping and preview

- Added a 4:3 cropper built on **cropperjs 1.7.0**, already present in `package.json`.
- Each photo tile has a **Crop** action. The cropper supports drag-to-reposition, scroll/pinch zoom, and a live **Card preview** panel rendered by cropperjs.
- The modal offers **Reset**, **Skip cropping**, and **Use this crop**; each tile also gets **Reset crop** after a crop is applied.
- The crop rectangle is stored as normalized coordinates and sent with the upload, so the server bakes it into the card variant while the **detail variant keeps the complete uncropped image**.
- Cropping is available while editing an existing listing: for already-uploaded photos the original is re-fetched and re-uploaded with the new crop, producing a fresh card variant without losing the full image.
- Fully responsive and touch-friendly (larger cropper handles, 44px action buttons, stacked layout under 560px).

### 1.3 Display strategy per surface

| Surface | Fit | Source |
|---|---|---|
| Product card | `cover` | `-card.webp` (640×480) |
| Product detail | `contain` | detail variant (≤1280px, complete image) |
| Product gallery thumbs | `contain` | `-thumb.webp` (≤320px) |
| Detail / full-screen viewer | `contain` | detail variant |
| Admin product thumbnails | `cover` | `-thumb.webp` |
| Chat product thumbnails | `cover` | `-thumb.webp` |

The inline `object-fit: cover` on `#modal-details-img` and the `!important` override were removed; the detail image is now `contain` in one place.

### 1.4 Server-side pipeline (Sharp)

New `server/services/image.service.ts`:

- **Real content validation** via `sharp().metadata()`: rejects empty, corrupted, unsupported (non-JPEG/PNG/WebP), undersized (<64px), oversized (>12000px) and decompression-bomb (>50MP) inputs, plus a 12 MB per-file cap.
- **EXIF orientation** applied before cropping, so crop coordinates and output dimensions agree.
- **Metadata stripped** — output WebP carries no EXIF/GPS.
- **Three variants**:
  - `detail` — max 1280px, full proportions, no upscaling, quality 82
  - `card` — 640×480 4:3 from the user's crop (centered 4:3 otherwise), quality 80
  - `thumb` — max 320px, quality 78
- **No upscaling**: `withoutEnlargement: true`; a 200×150 upload stays 200×150.

### 1.5 Every upload path is validated

- **Raw binary** `POST /api/upload/direct` (new, preferred): `express.raw` for `image/jpeg|png|webp`, 12 MB limit. No base64 inflation.
- **Legacy base64** `POST /api/upload/direct` still accepted; routed through the same pipeline.
- **Presigned S3** now requires `POST /api/upload/finalize`: the server downloads the object, validates and processes it, stores the variants, and **deletes the unprocessed original** so nothing unvalidated stays public.
- **Listing create/update** with inline base64 images also runs through the pipeline.
- Listing image references are validated as `http(s)://`, root-relative, or `data:image/` to block script-scheme URLs.

### 1.6 Performance

- **`srcset` + `sizes`** on product cards (`320w / 640w / 1280w`) and admin thumbnails. Cards download the 640px variant, not the 1280px file.
- Lazy loading and `decoding="async"` preserved and added to gallery thumbs, admin thumbs, and the chat product thumb.
- **Placeholder**: a lightweight inline SVG data URI, installed once via `window.__tradexImageFallback`. It first retries the original URL (legacy images), then shows the placeholder.
- **Caching**: filenames are unique per upload and served with `Cache-Control: public, max-age=31536000, immutable` from both disk and the PostgreSQL fallback. ID cards keep `private, no-store`.

### 1.7 Upload reliability

- **Mobile `FileReader` failure fixed**: files are snapshotted into an `ArrayBuffer` at selection time (`readFileSnapshot`, `File.arrayBuffer()` with a `FileReader` fallback) and compressed previews are produced from that snapshot. The picker's expiring temporary file is never touched again.
- Compression and preview generation start **immediately on selection**, not at publish.
- Decode/compression failures fall back to the original bytes and surface a clear per-photo error; corrupted files are rejected server-side with a readable message.
- **Base64 inflation removed** on the primary path (raw binary upload); the base64 path remains as a compatibility fallback.
- Per-photo validation messages name the failing photo (`Photo 2 failed to upload…`), and percentage progress is unchanged.
- Reordering, removal, primary selection, and the five-photo limit are preserved.

### 1.8 Backward compatibility

- No schema or storage migration. Existing listings keep their current URLs.
- Legacy images have no variants; the first request for `…-card.webp` / `…-thumb.webp` generates all three variants server-side from the original and caches them. If generation is impossible (e.g. a sub-64px file), the image stays served from its original URL and the client falls back via `data-fallback`.
- No image or listing data is deleted.
- Private student ID documents are validated but never re-encoded, cropped, or publicly cacheable.

---

## 2. Files

**Created**
- `server/services/image.service.ts`
- `src/utils/imageVariants.ts`
- `src/utils/imageCropper.ts`
- `src/styles/image-cropper.css`
- `tests/vitest/image-pipeline.test.ts`
- `docs/IMAGE_HANDLING_IMPLEMENTATION.md`

**Modified**
- `server/services/storage.service.ts`
- `server/routes/upload.routes.ts`
- `server/app.ts`
- `server/validators/marketplace.validator.ts`
- `src/utils/imageUpload.ts`
- `src/utils/listingPhotos.ts`
- `src/features/marketplace.ts`
- `src/features/admin.ts`
- `src/features/messaging.ts`
- `src/main.ts`
- `admin/main.ts`
- `src/styles/base.css`
- `src/styles/responsive.css`
- `src/styles/marketplace-updates.css`
- `src/styles/modals.css`
- `src/styles/index.css`
- `index.html`
- `tests/vitest/api-db.test.ts` (fixtures + WebP expectation)
- `tests/vitest/admin-listing-db.test.ts` (fixture)
- `tests/vitest/dom-components.test.ts` (eager-preparation expectation)

**Dependencies added:** none. Uses existing `sharp@0.34.5` and `cropperjs@1.7.0`.

---

## 3. Database and storage changes

- **No Prisma schema change and no migration.**
- Stored URLs now point at processed WebP files: `listings/<ts>-<id>.webp` plus `-card.webp` and `-thumb.webp`.
- When S3 is absent, `UploadedAsset` holds the three WebP variants instead of one original (validated and compressed, so total bytes are lower than the previous single upload).
- Legacy originals are left in place; variants are additive.

---

## 4. Before and after

| Behaviour | Before | After |
|---|---|---|
| Card fit | `contain`, heavy letterboxing | `cover`, centered, uniform |
| Card ratio | 220 / 200 / 184px / 1:1 (mobile) | 4:3 at every breakpoint |
| Variants | one URL for every context | thumb / card / detail |
| Responsive delivery | none | `srcset` + `sizes` |
| Server validation | MIME string only | magic bytes, dimensions, size, decode |
| Server processing | none | rotate, strip, resize, WebP |
| WebP conversion | browser-only | server-enforced |
| Upload transport | base64 JSON (+33%) | raw binary (base64 fallback) |
| Mobile picker expiry | read at publish → failure | snapshotted at selection |
| Broken images | broken icon on feed/detail | retry original, then placeholder |
| Caching | `max-age=0` on disk | immutable, unique filenames |
| Crop | none | 4:3 cropper + live card preview |

---

## 5. Performance measurements

Measured locally with the real pipeline on actual repo images (`node --import tsx`, `buildProductVariants`):

| Source | Original | Detail (1280) | Card (640×480) | Thumb (320) |
|---|---|---|---|---|
| 1227×1059 WebP | 118 KB | 104 KB | 33 KB | 10 KB |
| 1200×750 WebP | 111 KB | 98 KB | 35 KB | 9 KB |

- **Product card payload: 118 KB → 33 KB (−72%)**
- **Thumbnail payload: 118 KB → 10 KB (−92%)**
- **Detail payload: 118 KB → 104 KB (−12%)**
- A 20-card feed drops from roughly **2.4 MB to 660 KB** of image data.
- Decode/encode time for a 1227×1059 source: ~120 ms for all three variants (Sharp, local).

The 33 legacy files under `uploads/listings/` that are smaller than 64px are skipped by the pipeline and continue to serve from their original URLs.

---

## 6. Verification results

**Automated (`tests/vitest/image-pipeline.test.ts`, 14 tests, all passing):**
- Landscape, portrait, square, extremely wide (4000×400), extremely tall (400×4000), high-resolution (6000×4000), low-resolution (200×150)
- Card always 640×480; detail/thumb bounded; no upscaling
- EXIF orientation applied before cropping; metadata stripped
- User crop rectangle honoured
- Corrupted bytes, unsupported formats, undersized images, and empty payloads rejected
- Variant key convention and crop-parameter parsing

**Broader suite:** `163/165` tests pass. The two failures (`admin-listing-db`, `marketplace-improvements-db`) are browser timing flakes under full parallel load — a `page.goBack`/screenshot timeout waiting on Google Fonts and a `localStorage` opaque-origin race. Both files pass when run in smaller groups and repeatedly in isolation (`marketplace-improvements-db`: 5/5 twice).

**Static checks:** `tsc --noEmit` clean, `eslint .` clean, `npm run build` and `npm run build:admin` both succeed.

**Fixtures updated:** `api-db` and `admin-listing-db` used 1×1 PNGs, which the new minimum-dimension validation correctly rejects; they now generate realistic 320×240 PNGs. `api-db`'s persistence test now expects `image/webp`, the pipeline's output format. The DOM test asserted lazy compression; it now asserts eager preparation with no upload before publish.

---

## 7. Remaining issues and limitations

1. **Presigned S3 finalize is unverified end-to-end.** No S3 credentials in this environment. The code path is implemented (upload → finalize → delete original) but has not been exercised against a real bucket.
2. **Cropping an already-uploaded photo re-uploads the original bytes.** This preserves the uncropped detail image without a schema change, at the cost of one extra upload when the crop changes during editing.
3. **Cross-origin photos cannot be cropped.** Photos hosted on another origin without CORS are skipped with a clear message; new uploads are unaffected.
4. **Legacy variant generation is synchronous on first request.** The first card view of an old image pays a one-time Sharp cost (~100–200 ms); subsequent views are cached.
5. **Existing seed images under `public/images/` are not processed.** They are static assets with stable filenames (no immutable caching, no variants) and are used only as fallbacks/presets.
6. **Chat photo messages remain unprocessed.** Chat attachments use `normalizeImage` validation but chat image compression/persistence (audit finding #16) was outside this task's product-image scope.
7. **Minimum dimension is 64px.** Intentional, but it means tiny legacy files cannot get variants and fall back to their original URL.
