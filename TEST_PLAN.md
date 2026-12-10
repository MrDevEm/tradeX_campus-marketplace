# tradeX Campus Marketplace — Comprehensive QA & Security Test Plan

**Date:** 2026-12-06  
**Prepared by:** Senior QA & Security Engineer  
**Target Repository:** `tradeX_campus-marketplace`  
**Stack:** Vanilla TypeScript + Vite (Public Marketplace & Admin Console SPAs), Node.js + Express 5 + WebSocket (`ws`), Prisma ORM + PostgreSQL

---

## 1. System Architecture & Scope

### 1.1 Application Components
1. **Public Campus Marketplace (`index.html`, `src/main.ts`, `src/features/*`, `src/services/api/*`)**
   - Authentication & student onboarding (registration, 6-digit email OTP verification, student ID card upload, login, refresh token rotation, logout).
   - Marketplace browsing, category/type filtering, search, item detail modal, saved listings, listing creation, and status management (`ACTIVE`, `SOLD`, `REMOVED`).
   - Real-time campus chat (`messaging.ts` + WebSocket gateway) with campus safe meetup proposals (`CampusMeetupSpot`) and in-app notifications.
   - Student dashboard summary.
2. **Standalone Admin Console (`admin/index.html`, `admin/main.ts`, `src/features/admin.ts`)**
   - Staff authentication gate (`ADMIN` / `SUPERADMIN` role enforcement).
   - Operations Overview & KPIs, Urgent Triage Consoles.
   - Product/Inventory management & official admin listing creation.
   - Student ID Verification review queue (Approve / Reject with presets).
   - Moderation Reports triage (`REMOVE_LISTING`, `WARN_USER`, `SUSPEND_USER`, `DISMISS`).
   - Student Directory (suspend / reinstate) & Immutable Audit Trail.
   - Hero & Banner showcase editor & Platform Settings (staff onboarding, credential updates).
3. **Backend API & Realtime Gateway (`server/app.ts`, `server/index.ts`, `server/realtime/gateway.ts`)**
   - REST routes under `/api/*`: `health`, `auth`, `categories`, `listings`, `saved-listings`, `verification`, `notifications`, `chat`/`conversations`, `admin`, `dashboard`, `upload`.
   - Middleware: HTTPS redirect & security headers, strict CORS whitelist, `globalApiRateLimiter` & `authRateLimiter`, JWT bearer authentication (`authenticateToken`, `optionalAuthenticateToken`, `requireRole`, `requireApprovedUser`), Zod schema validation, centralized error envelope.
4. **PostgreSQL Database (`prisma/schema.prisma`)**
   - 14 models: `User`, `StudentProfile`, `EmailOtp`, `VerificationRequest`, `Listing`, `Conversation`, `ChatMessage`, `CampusMeetupSpot`, `ModerationReport`, `AuditLog`, `CampusNotification`, `Category`, `SavedListing`, `RefreshToken`.

### 1.2 User Roles & Permission Matrix
| Role / Status | Browse Public Listings | Create/Edit Own Listing | Save / Chat | Upload ID | Admin Console (`/api/admin/*`) |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Unauthenticated | Yes | No (`401`) | No (`401`) | No (`401`) | No (`401`) |
| `STUDENT` (`PENDING_EMAIL` / `PENDING_UPLOAD` / `PENDING_APPROVAL` / `REJECTED`) | Yes | No (`403`) | Authenticated only | Yes | No (`403`) |
| `STUDENT` (`APPROVED`) | Yes | Yes (owner only) | Yes | Yes | No (`403`) |
| `STUDENT` (`SUSPENDED`) | Public only | No (`403`) | No (`403`) | No (`403`) | No (`403`) |
| `ADMIN` / `SUPERADMIN` | Yes | Yes (owner or admin) | Yes | Yes | Yes |

---

## 2. Testing Strategy & Tooling Matrix

> **Important Stack Note:** The frontend is implemented in **Vanilla TypeScript + Vite** (there is no `react` or `react-dom` in the repository). Therefore, **Vitest + `jsdom` + `@testing-library/dom`** will be used for frontend DOM/component testing instead of `@testing-library/react`.

| Test Type | Tooling | Isolation & Target |
| :--- | :--- | :--- |
| **Unit Testing** | Vitest | Pure utilities, validators, password/token services, HTML escaping, listing/auth formatters |
| **Frontend & DOM Component Testing** | Vitest + `jsdom` + `@testing-library/dom` | Auth modals, marketplace grid/filter rendering, admin triage & signout DOM behavior |
| **API, Integration & RBAC Testing** | Vitest + Supertest + Testcontainers (`postgres:16-alpine`) | Isolated ephemeral Docker PostgreSQL container + Prisma schema push; zero production Neon DB touch |
| **Database & Schema Testing** | Testcontainers (`postgres:16-alpine`) + Prisma | Constraints, unique indexes, cascades, enum boundaries, concurrent token rotation |
| **E2E, Responsive & Cross-Browser** | Playwright (Chromium / Chrome, Desktop + Mobile viewports) | Public marketplace & Admin dashboard user journeys, responsive layout, console/network error checks |
| **Accessibility Testing** | `@axe-core/playwright` | Automated WCAG 2.1 AA audits on Public Marketplace & Admin Dashboard |
| **Security Testing** | `npm audit`, Semgrep / Gitleaks / OWASP ZAP (or documented fallback if binary/Docker image unavailable), plus automated Supertest security suite | Dependency CVEs, hardcoded secrets, SAST/DAST, path traversal, IDOR, XSS, RBAC bypass, CORS, rate limiting |
| **Load & Stress Testing** | Grafana k6 (Docker `grafana/k6` or native fallback) | Health, listings read, auth login/rate-limit & concurrent API stress profiles against isolated local server |
| **Performance Testing** | Lighthouse (headless Google Chrome) | Performance, Accessibility, Best Practices, SEO scores on built `dist/` and `dist-admin/` |
| **Code Quality & Coverage** | ESLint (`typescript-eslint`) + Vitest V8 Coverage | Lint diagnostics & line/branch/function coverage |
| **CI/CD Automation** | GitHub Actions (`.github/workflows/ci.yml`) | Automated lint, typecheck, unit/DOM tests, Testcontainers DB/API tests, Playwright E2E |

---

## 3. Strict QA Governance Rules
1. **Isolated Test Database Only:** All new API/DB tests run exclusively against an ephemeral Docker PostgreSQL container via `@testcontainers/postgresql`. Production Neon PostgreSQL is never modified.
2. **No Unapproved Bug Fixes:** Any bugs or security vulnerabilities discovered during testing are documented with severity, exact file/line location, reproduction steps, and recommended fix in `TEST_REPORT.md` without altering application behavior.
3. **No Test Manipulation:** Failing tests remain failing and are reported honestly; no tests are skipped, disabled, or relaxed to inflate pass rates.
4. **Transparent Execution Reporting:** Any tool/test that cannot execute in this environment (e.g., unavailable native binaries or offline container registries) is explicitly documented with the exact reason.
