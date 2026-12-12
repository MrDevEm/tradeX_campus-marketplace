# tradeX Image Handling Audit

**Scope:** product images and product cards (buyer feed, listing detail, admin product table, upload flow).  
**Method:** inspected source at `HEAD d1edf49` — CSS, HTML, `src/features/*`, `src/utils/*`, `server/*`, Prisma schema, validators, tests, and the actual `uploads/` and `public/images/` assets. No code was changed.

---

## Executive verdict

The system is **layout-safe** (cards cannot break), but it is **not production-grade e-commerce image handling**. It relies entirely on client-side canvas compression, serves one full-size URL for every context, has no responsive `srcset`, no CDN, no server-side validation of real image bytes/dimensions, and no fallbacks for broken product images. The mobile upload path also still contains the `FileReader` failure that produces “Failed to read image file.”

---

## 1. Frontend image handling

### 1.1 Fitting method — current implementation

| Surface | Element / file | `object-fit` |
|---|---|---|
| **Product card (feed)** | `.listing-img` — `src/styles/base.css:1213-1222` | **`contain`**, centered |
| Product card container | `.listing-img-wrap` — `base.css:1202-1211` | fixed height, `overflow:hidden` |
| **Listing detail main image** | `#modal-details-img` — `index.html:705` (inline `cover`) + override `src/styles/marketplace-updates.css:11` | **`contain !important`** |
| Detail gallery thumbnails | `.listing-gallery img` — `marketplace-updates.css:12-16` | **`contain`**, 64×64 |
| Create-form first-photo preview | `.image-preview-img` — `src/styles/modals.css:199-204` | `cover`, `max-height:200px` |
| Photo editor tiles | `.photo-editor-item > img` — `marketplace-updates.css:6` | `contain`, 100px |
| Chat listing thumbnail | `.chat-listing-thumb-wrap img` — `modals.css:1005-1010` | `cover`, 156px |
| Chat media grid / photo bubble | `modals.css:1560-1565`, `1080-1086` | `cover` |
| Admin product table thumb | `.admin-prod-thumb` — `modals.css:3265-3273` | `cover`, 44×44 |
| ID document inspector | `.admin-doc-image` — `modals.css:2490-2498` | `contain` |
| Hero carousel | `.media-layer` — `base.css:714-728` | `contain` |

Product **cards and detail use `contain`** consistently; decorative thumbnails and chat use `cover`. That is a deliberate, coherent split.

### 1.2 Fixed dimensions vs aspect ratio

- **Desktop/tablet card:** `height: 220px`, full width, fixed (`base.css:1205`). At `≤640px`: `height: 200px` (`responsive.css:582-588`).
- **Mobile card:** `height: auto; aspect-ratio: 1` at `≤767px` (`marketplace-updates.css:44-47`), which wins because it is imported last (`src/styles/index.css:1-6`).
- **Listing detail:** fixed `height: 260px` container (`index.html:704`), no aspect ratio.
- **Gallery thumbs:** fixed `64×64` (`marketplace-updates.css:14`).
- **Chat media tiles:** `aspect-ratio: 1/1` (`modals.css:1545`).
- **No `width`/`height` attributes** on any `<img>`, so no intrinsic-size hints; CLS is mitigated only because containers reserve fixed space.

### 1.3 Behaviour per image shape

All product surfaces use `object-fit: contain`, so:

| Input | Result |
|---|---|
| Landscape | fits width, vertical letterboxing above/below |
| Portrait | fits height, large empty bands left/right; subject appears small |
| Square | near-perfect fit in square card and 260px detail |
| Very small / low-res | upscaled by the browser to fill the box → blurry, no warning |
| Very large | downscaled for display; bytes are downloaded in full |

### 1.4 Can uploads break the card layout?

**No.** Verified safeguards:

- `.listing-img-wrap`: fixed height or `aspect-ratio`, `overflow:hidden`, flex centering (`base.css:1202-1211`).
- `.listing-img`: `width/height:100%`, `max-width/max-height:100%`, `display:block`, `object-fit:contain` (`base.css:1213-1222`).
- `.listing-card`: `display:flex; flex-direction:column; min-width:0; overflow:hidden` (`base.css:1184-1195`).
- Grid uses `minmax(min(300px,100%),1fr)` (`base.css:1180`), mobile uses a 2-up auto-fit grid (`marketplace-updates.css:45`).

So images cannot stretch, overflow, or change card height. The trade-off is heavy letterboxing and inconsistent visual weight between portrait and landscape listings.

### 1.5 Responsive consistency

- Same markup is reused at all widths; only the card image container changes (220px → 200px → square).
- `contain` behaviour is consistent across mobile, tablet, and desktop.
- Minor inconsistency: the detail image is written as `cover` inline in `index.html:705` and corrected by an `!important` override (`marketplace-updates.css:11`). This is fragile styling, not a user-visible bug.
- Chat/admin intentionally use `cover` (different surfaces), so it is not a card inconsistency.

---

## 2. Backend image processing

### 2.1 Current implementation

- **Upload endpoints:** `server/routes/upload.routes.ts:16-57` — `POST /api/upload/presigned-url` and `POST /api/upload/direct`.
- **Storage service:** `server/services/storage.service.ts`
  - MIME allowlist: `image/jpeg`, `image/jpg`, `image/png`, `image/webp` (`:11`).
  - Presigned path only checks `contentType` string (`:66-68`).
  - Direct base64 path checks the `data:image/…;base64,` prefix and subtype allowlist, decodes `Buffer.from(base64)`, then writes to S3 or Postgres/disk unchanged (`:117-185`).
- **Listing creation offloads base64 only:** `server/controllers/listing.controller.ts:383-405`; URLs are stored as strings in `Listing.images` (`prisma/schema.prisma:173`).
- **Binary fallback table:** `UploadedAsset` stores raw bytes in PostgreSQL (`prisma/schema.prisma:346-355`).

### 2.2 Findings

- **No automatic server-side resize or compression.** There is no `sharp`, `jimp`, `imagemin`, `multer`, or image service anywhere in `package.json` or the server. The backend stores exactly what the client sends.
- **No WebP/AVIF conversion server-side.** WebP is produced only by the browser canvas in `src/utils/imageUpload.ts:89-100`; if a client uploads a JPEG/PNG through the API directly, it stays JPEG/PNG.
- **No thumbnail/card/detail variants.** One URL per photo, reused at 44px, 64px, 220px, and 260px.
- **No dimension check, no magic-byte validation.** A file claiming `image/png` but containing arbitrary bytes is accepted and stored.
- **Size control is only the global JSON body limit** (`express.json({ limit:'10mb' })`, `server/app.ts:89-90`). Presigned S3 PUTs have no `content-length-range`.
- **Bypassable:** the quality guarantee depends on the browser. API clients, scripts, or a failed client compression can store multi-megapixel originals.

### 2.3 Priority

- No server-side processing/variants → **High**
- No magic-byte/dimension validation → **High** (robustness/security)
- No AVIF → **Low/Medium**

---

## 3. Image upload system

### 3.1 Validation

| Check | Client | Server |
|---|---|---|
| Type allowlist | Yes — JPEG/PNG/WebP (`listingPhotos.ts:33-36`) + `accept` (`index.html:814`) | Yes — MIME string allowlist (`storage.service.ts:11,66-68,127-129`) |
| File size | Yes — ≤10 MB per file (`listingPhotos.ts:33-36`) | Only indirect 10 MB JSON body cap; no per-file cap; presign has none |
| Photo count | Yes — max 5 (`listingPhotos.ts:33`) | Yes — schema max 5 (`marketplace.validator.ts:9`) |
| Dimensions | **No** | **No** |
| Min resolution | **No** | **No** |
| Magic bytes | N/A | **No** |
| URL validation for `images[]` | N/A | **No** — any non-empty string accepted (`marketplace.validator.ts:9`) |
| Auth | N/A | `authenticateToken` only; **not** `requireApprovedUser` (`upload.routes.ts:10`) |

### 3.2 Pre-upload UX

- **Preview:** yes — object-URL preview shown immediately (`listingPhotos.ts:37,74-85`).
- **Reorder / set primary / remove:** yes (`listingPhotos.ts:49-60`).
- **Upload progress:** yes — percent + status bar (`marketplace.ts:532-565`, `listingPhotos.ts:76-80`).
- **Crop / zoom / reposition:** **no**.

### 3.3 Large / low-resolution images

- Large but ≤10 MB: compressed client-side to **max 1280px, quality 0.82, WebP with JPEG fallback** (`imageUpload.ts:47-100`).
- Compression is skipped if output ≥ original size, in which case the **full-resolution original is uploaded** (`imageUpload.ts:102-111`) — the 1280px guarantee is not absolute.
- >10 MB: rejected with a toast before upload.
- Exactly 10 MB and compression fails: base64 inflates ~33% → >10 MB JSON → `413` from `server/app.ts:89`.
- Low-resolution: accepted silently and upscaled in the UI → blurry card/detail.

### 3.4 Open mobile reliability bug (verified in code)

`compressImageFile` reads the file with `FileReader` **only at publish time** (`imageUpload.ts:13-26`, called at `:50`; invoked from `listingPhotos.ts:77`). On phones the picker’s temporary file reference can expire while the student fills the form, so `reader.onerror` fires → **“Failed to read image file.”** This is the reported failure mode and is still present.

- Priority: **Critical** (blocks listing creation on mobile)

---

## 4. Image performance

### 4.1 Lazy loading

| Image | `loading="lazy"` |
|---|---|
| Product card (`marketplace.ts:433`) | ✅ + `decoding="async"` |
| Chat shared media (`messaging.ts:449`) | ✅ |
| Chat post thumbnail (`messaging.ts:486`) | ✅ |
| Detail main image (`index.html:705`) | ❌ (modal, acceptable) |
| Detail gallery thumbs (`marketplace.ts:311`) | ❌ |
| Chat photo bubble (`messaging.ts:278`) | ❌ |
| Chat listing strip thumb (`index.html:940`) | ❌ |
| Admin table thumbs (`admin.ts:584`) | ❌ |
| Carousel (`carousel.ts:52-56`) | `eager` (above the fold, reasonable) |

### 4.2 Responsive images

**None.** `grep` for `srcset`, `sizes`, `<picture>`, AVIF across `src/`, `index.html`, and `admin/` returns no product-image usage. Every context requests the same URL.

### 4.3 Caching / CDN

- No CDN, image proxy, or transformation service (no Cloudinary/imgix/ImageKit/Cloudflare config).
- `server/app.ts:95-119`:
  - Disk files are served first by `express.static` with **default `Cache-Control: public, max-age=0`**.
  - The PostgreSQL fallback sets `public, max-age=31536000, immutable` (`:110-113`).
  - Result: **inconsistent caching** — the same image is barely cached while it exists on disk, then becomes immutable-cached only after the disk copy is gone.
- `public/images/*` (seed/fallback) are copied unchanged into `dist/` and use **stable, non-hashed filenames**, so safe long-term caching cannot be applied without stale-asset risk.
- ID cards are correctly protected and `private, no-store` (`app.ts:93,112`).

### 4.4 Are cards downloading oversized images?

**Yes.**
- Same 1280px WebP (~112–120 KB in `uploads/listings/`) is downloaded for a **220px** card, a **64px** gallery thumb, and a **260px** detail view.
- Seed assets are heavy for cards: `citizen-watch.jpg` 264 KB, `college-textbooks.jpg` 216 KB, `book.png` 100 KB. A 20-card feed can pull 2–5 MB.
- Default fallback `/images/products/book.png` is 100 KB.
- Chat photos are read with **no compression** and sent as raw base64 (`messaging.ts:902` area / `sendMessage`), so they are far larger than necessary.

### 4.5 Broken / missing images

| Surface | Fallback |
|---|---|
| Product card | ❌ no `onerror` — broken icon + alt text |
| Detail main image | ❌ no `onerror` — broken icon |
| Gallery thumbs | ❌ no `onerror` |
| Chat media / post thumb / listing strip | ✅ static `onerror` fallbacks (`messaging.ts:449,486,573`) |
| Admin product thumb | ✅ `onerror` → `college-textbooks.jpg` (`admin.ts:584`) |
| Admin ID scan | ✅ shows “scan could not be loaded” (`admin.ts:144-146`) |

Layout does not collapse (fixed containers), but the buyer feed can show broken product images with no placeholder.

---

## 5. Findings summary

| # | Area | Finding | Priority |
|---|---|---|---|
| 1 | Upload (mobile) | `FileReader` reads only at publish; expired picker file → “Failed to read image file.” `imageUpload.ts:13-26,50`; `listingPhotos.ts:77` | **Critical** |
| 2 | Backend | No server-side resize/compression/format conversion; relies entirely on client | **High** |
| 3 | Backend | No magic-byte, dimension, or real per-file size validation (`storage.service.ts:66-68,117-133`; `marketplace.validator.ts:9`) | **High** |
| 4 | Variants | One URL for card/thumb/detail; no thumbnail generation | **High** |
| 5 | Responsive | No `srcset`/`sizes`/`<picture>`; all contexts fetch identical file | **High** |
| 6 | Delivery | No CDN; `express.static` `max-age=0` vs inconsistent DB `immutable` header | **High** |
| 7 | Cards | No broken-image fallback on product card/detail/gallery | **Medium** |
| 8 | Cards | `contain` in fixed frames causes heavy letterboxing; portrait items look small | **Medium** |
| 9 | Upload | No crop/reposition; no dimension/min-resolution validation; low-res accepted | **Medium** |
| 10 | Upload | 10 MB JSON cap + base64 inflation can 413 on compression failure | **Medium** |
| 11 | Formats | WebP only, client-side; no AVIF; API uploads stay JPEG/PNG | **Medium** |
| 12 | Storage | Full binaries stored in Postgres `UploadedAsset` when S3 absent — DB bloat risk | **Medium** |
| 13 | Lazy loading | Missing on gallery, chat bubble, strip thumb, admin thumbs | **Medium/Low** |
| 14 | CLS | No `width`/`height` attributes, but fixed containers prevent layout shift | **Low** |
| 15 | Upload route | Any authenticated user (even unverified) can upload | **Low/Medium** |
| 16 | Chat (adjacent) | Chat images are uncompressed base64, and `chat.controller.ts:280` destructures only `text/meetup` — `img` is not persisted server-side | **High (chat scope)** |

---

## 6. Production best-practice evaluation

**Does it meet production-level e-commerce image standards? No — it is a well-built MVP, not production image infrastructure.**

Already good:

- Fixed card frames + `object-fit: contain` + `overflow:hidden` prevent layout breakage.
- Client-side WebP compression at 1280px keeps most uploads ~100–120 KB.
- Lazy loading on feed cards, `decoding="async"`, alt text, escaped `src`, consistent card markup.
- Private ID documents are access-controlled and `no-store`.
- Base64 payloads are offloaded so the DB normally stores URLs, not blobs.

Critical gaps versus production:

1. **No server-side pipeline** (validate → resize → convert → generate 3 variants). Client-only processing is bypassable and unavailable to API/mobile clients.
2. **No responsive image delivery** (`srcset`/`sizes`, AVIF/WebP variants). Cards download detail-sized files.
3. **No CDN or image transformation layer**, and caching headers are inconsistent.
4. **No robust upload validation** (magic bytes, dimensions, explicit size cap) and a known mobile upload failure path.
5. **No broken-image handling** on the most important surface: the buyer feed.
6. **No crop/reposition** step, which is standard for marketplace listings.

### Recommended order of work

1. **Fix the mobile upload read** (snapshot/compress at selection, ArrayBuffer fallback). — Critical
2. **Add a server image pipeline** (`sharp`): validate magic bytes/dimensions, cap size, normalize EXIF, emit `thumb (320)`, `card (640)`, `detail (1280)` WebP/AVIF, store variants. — High
3. **Update cards/detail/gallery to use `srcset`/`sizes`** pointing at the variants; add `width`/`height`. — High
4. **Serve media through a CDN/object storage with long-lived immutable caching** and consistent `Cache-Control`. — High
5. **Add `onerror` placeholders** on product card/detail/gallery. — Medium
6. **Add crop/reposition and minimum-resolution warnings** in the create form. — Medium
7. **Consider a different fit strategy** (e.g., `cover` with a configurable focal point, or a fixed 4:3 card ratio) to eliminate letterboxing. — Medium
8. **Fix chat image persistence/compression** (compress before send, store `mediaUrl`). — High for chat
