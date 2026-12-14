# tradeX — Campus Marketplace

**tradeX** is a full-stack peer-to-peer university campus marketplace where verified students can buy, sell, swap, and give away textbooks, electronics, clothing, accessories, and dorm essentials safely on campus.

The repository includes the **public student marketplace** (`index.html` + `src/`), the **staff admin dashboard** (`admin/`), and a **Node.js / Express + WebSocket + Prisma ORM** backend (`server/`) backed by **Neon PostgreSQL**.

---

## Key Features

### Public Marketplace (`src/` & `index.html`)
- **Showcase & Discovery:** Interactive perspective showcase carousel, category filtering (`Electronics`, `Books & Study`, `Clothing & Shoes`, `Accessories`, `Free Corner`, `Other`), full-text search, listing type filters (`Buy / Sell`, `Swap`, `Giveaway`), and sorting.
- **Listing Management & Dynamic Availability:** Students can publish multi-photo listings, edit or delete their own items from **My Listings** / Student Profile, and mark items as **SOLD**, **SWAPPED**, or **GIVEN AWAY**—immediately updating badges and disabling new chat requests across the marketplace in real time.
- **Image Optimization & Cropping:** Client-side image snapshotting, cropping (`cropperjs`), compression, upload progress tracking, and clean `object-fit: contain` card rendering across desktop and mobile.
- **Real-Time Chat & Telegram Integration:** WebSocket-powered in-app messaging with photo attachments, read receipts, message deletion/undo, meetup spot suggestions, and direct Telegram contact integration.
- **Real-Time Notifications:** Persistent read/unread state in PostgreSQL, synchronized unread badge counts, and Web Audio chime alerts with mute preferences.
- **Authentication & Persistent Sessions:** Email/password registration and login, Google OAuth (`google-auth-library`), Argon2/bcrypt password hashing, JWT access + refresh token restoration, and unified in-app toast feedback.

### Staff Admin Console (`admin/` & `src/features/admin.ts`)
- **Student Verification Queue:** Review pending student profiles, inspect uploaded verification details, and approve or reject accounts.
- **Listing & User Moderation:** Manage marketplace listings, resolve or dismiss community reports in real time, and suspend or delete accounts from the student directory.
- **Separate Production Bundle:** Built independently via `vite.admin.config.ts` into `dist-admin/`.

### Backend & Real-Time Architecture (`server/` & `prisma/`)
- **REST API (`/api/*`):** Express 5 routes for auth, categories, listings, saved listings, verification, notifications, chat/conversations, reports, dashboard, admin, and uploads, validated with Zod.
- **WebSocket Gateway (`ws://localhost:3001/ws`):** Real-time updates for chat messages, read receipts, listing status changes, notifications, and admin reports.
- **Database & Storage:** Prisma Client (`prisma/schema.prisma`) with Neon PostgreSQL, plus S3-compatible object storage (`@aws-sdk/client-s3`) and `sharp` image processing.

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **Frontend** | TypeScript, Vite 8, Modular CSS, Cropper.js |
| **Backend** | Node.js, Express 5, TypeScript (`tsx`), WebSockets (`ws`) |
| **Database & ORM** | Neon PostgreSQL, Prisma Client (`prisma`) |
| **Auth & Security** | JWT (`jsonwebtoken`), Argon2 (`@node-rs/argon2`), `bcryptjs`, Google Auth Library, Zod, Express rate limiting |
| **Media & Storage** | Sharp (`sharp`), AWS SDK S3 (`@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`) |
| **Testing** | Vitest, JSDOM, Testing Library, Supertest, Testcontainers PostgreSQL, Node Native Test Runner, Playwright |

---

## Project Structure

```text
.
├── admin/                  # Admin dashboard HTML/TS entry
├── docs/                   # Architecture, API contracts, image pipeline & handoff docs
├── prisma/                 # Prisma schema, migrations, and seed script
├── public/                 # Static assets & brand icons
├── server/
│   ├── app.ts              # Express app, CORS, rate limiters, and /api route mounts
│   ├── index.ts            # HTTP + WebSocket server entry point (port 3001)
│   ├── config/             # Environment variable resolution
│   ├── controllers/        # Route handlers
│   ├── db/                 # Prisma client singleton
│   ├── middleware/         # Auth, RBAC, validation, error handling
│   ├── realtime/           # WebSocket gateway & broadcast helpers
│   ├── routes/             # Express routers
│   ├── services/           # Business logic, image & S3 storage services
│   ├── tests/              # Node test runner backend, realtime & security suites
│   └── validators/         # Zod schemas
├── src/
│   ├── main.ts             # Public marketplace bootstrap
│   ├── features/           # Auth, carousel, marketplace, messaging, dashboard, admin, navbar
│   ├── services/api/       # HTTP client, endpoints, and typed API services
│   ├── state/              # Client state helpers
│   ├── styles/             # Modular CSS stylesheets
│   ├── types/              # Shared frontend TypeScript types
│   └── utils/              # Image upload/cropper, toast feedback, history, sound
├── tests/
│   ├── e2e/                # Playwright end-to-end specs
│   ├── vitest/             # Vitest unit, JSDOM UI, and PostgreSQL/Supertest suites
│   └── integration.test.ts # Core integration test
├── package.json
├── playwright.config.ts
├── vite.config.ts
├── vite.admin.config.ts
└── vitest.config.ts
```

---

## Getting Started

### 1. Prerequisites
- **Node.js 20+** and **npm**
- A **PostgreSQL** / **Neon** database connection string (`DATABASE_URL`)

### 2. Install Dependencies
```bash
npm install
```

### 3. Configure Environment Variables
Copy `.env.example` to `.env` and fill in your values:
```bash
cp .env.example .env
```

| Variable | Description | Default |
|---|---|---|
| `DATABASE_URL` | PostgreSQL / Neon connection string | Required in `.env` |
| `JWT_SECRET` | Secret for signing JWT tokens (required in production) | Dev fallback in non-production |
| `JWT_EXPIRES_IN` | Access token lifetime | `15m` |
| `BACKEND_PORT` / `PORT` | Backend API & WebSocket port | `3001` |
| `VITE_API_BASE_URL` | Frontend API base URL (empty = local seed fallback) | `""` |
| `APP_URL` | Public frontend URL added to CORS allowlist | — |
| `CORS_ORIGINS` | Comma-separated extra allowed CORS origins | — |
| `GOOGLE_CLIENT_ID` | Google OAuth 2.0 Client ID (backend verification) | `""` |
| `VITE_GOOGLE_CLIENT_ID` | Google OAuth 2.0 Client ID (frontend button) | `""` |

### 4. Push Database Schema (when setting up a fresh DB)
```bash
npm run db:migrate
```

### 5. Run Locally
Start the backend API + WebSocket server (port `3001`):
```bash
npm run start:server
```
In a second terminal, start the Vite frontend dev server (port `3000`):
```bash
npm run dev
```
- **Public Marketplace:** `http://localhost:3000`
- **Backend Health Check:** `http://localhost:3001/api/health`
- **WebSocket Gateway:** `ws://localhost:3001/ws`

---

## Building for Production

```bash
npm run build         # Builds public marketplace into dist/
npm run build:admin   # Builds admin dashboard into dist-admin/
```

---

## API Overview

All backend routes are mounted in `server/app.ts`:

- `GET /api/health` — Server and database health check
- `/api/auth` — Registration, login, Google OAuth, token refresh, logout, profile completion
- `/api/categories` — Marketplace categories and active counts
- `/api/listings` — Listing CRUD, search/filtering, and status updates (`SOLD`, `SWAPPED`, `GIVEN_AWAY`)
- `/api/saved-listings` — Bookmarking / saved items
- `/api/verification` — Student verification submission and status
- `/api/notifications` — Persistent user notifications and read-state updates
- `/api/chat` & `/api/conversations` — Conversations, messages, read receipts, pinning, and deletion/undo
- `/api/reports` — User and listing moderation reports
- `/api/dashboard` — Authenticated student dashboard summary and listings
- `/api/admin` — Staff verification approvals, listing moderation, and user directory management
- `/api/upload` — Image upload and optimization pipeline

---

## Running Tests & Checks

| Command | Description |
|---|---|
| `npm run lint` | TypeScript type-check (`tsc --noEmit`) |
| `npm run lint:eslint` | ESLint code-quality check (`eslint .`) |
| `npm run test:vitest` | Vitest unit, JSDOM UI, and PostgreSQL/Supertest suites (`tests/vitest/`) |
| `npm run test:backend` | Node backend route & service tests (`server/tests/`) |
| `npm run test:realtime` | WebSocket real-time delivery tests (`server/tests/realtime.test.ts`) |
| `npm run test:security` | Security checklist verification (`server/tests/securityChecklist.test.ts`) |
| `npm test` | Core integration test (`tests/integration.test.ts`) |
| `npm run test:all` | Runs `lint`, `lint:eslint`, `test:vitest`, `test`, `test:backend`, `test:realtime`, and `test:security` |
| `npx playwright test` | Playwright E2E browser tests (`tests/e2e/`; run `npm run build && npm run build:admin` first) |

---

## Documentation

- [Backend API Contract](docs/BACKEND_API_CONTRACT.md)
- [Backend & Database Integration Guide](docs/BACKEND_DATABASE_INTEGRATION_GUIDE.md)
- [Auth, Real-Time & Moderation Module](docs/AUTH_CHAT_MODERATION_MODULE.md)
- [Security, Real-Time & Admin Handoff](docs/SECURITY_REALTIME_ADMIN_HANDOFF.md)
- [Developer 1 Phase 2 Handoff](docs/DEVELOPER_1_PHASE_2_NEW_CHANGES_HANDOFF.md)
- [Design System Guide](docs/DESIGN_SYSTEM.md)
- [Image Handling Audit](docs/IMAGE_HANDLING_AUDIT.md)
- [Image Handling Implementation](docs/IMAGE_HANDLING_IMPLEMENTATION.md)

> Never commit `.env` or real credentials to version control.
