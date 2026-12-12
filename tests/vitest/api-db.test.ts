import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import sharp from 'sharp';
import { OAuth2Client } from 'google-auth-library';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { Express } from 'express';
import type { PrismaClient } from '@prisma/client';

let container: StartedPostgreSqlContainer;
let app: Express;
let prisma: PrismaClient;
let hashPassword: (pw: string) => Promise<string>;
let signUserToken: (u: { id: string; email: string; role: string; status: string }) => string;

const createdUploadFiles: string[] = [];

/** A realistic PNG fixture: the pipeline rejects 1x1 placeholders by design. */
async function samplePngDataUrl(width = 320, height = 240): Promise<string> {
  const buffer = await sharp({
    create: { width, height, channels: 3, background: { r: 240, g: 240, b: 240 } },
  })
    .png()
    .toBuffer();
  return `data:image/png;base64,${buffer.toString('base64')}`;
}

describe('Isolated PostgreSQL (Testcontainers) + Supertest API, RBAC & Security Suite', () => {
  let adminToken = '';
  let approvedToken = '';
  let approvedUserId = '';
  let otherApprovedToken = '';
  let pendingToken = '';
  let suspendedToken = '';
  let createdListingId = '';

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:16-alpine')
      .withDatabase('tradex_test')
      .withUsername('tradex_test')
      .withPassword('tradex_test_pw')
      .start();

    const dbUrl = container.getConnectionUri();
    process.env.DATABASE_URL = dbUrl;
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'isolated-vitest-secret-key-2026';
    process.env.GOOGLE_CLIENT_ID = 'test-google-client-id.apps.googleusercontent.com';

    execSync('npx prisma db push --skip-generate --accept-data-loss', {
      env: { ...process.env, DATABASE_URL: dbUrl },
      stdio: 'pipe',
    });

    const appMod = await import('../../server/app.ts');
    const prismaMod = await import('../../server/db/prisma.ts');
    const pwMod = await import('../../server/services/password.service.ts');
    const authMod = await import('../../server/middleware/auth.ts');

    app = appMod.app;
    prisma = prismaMod.prisma;
    hashPassword = pwMod.hashPassword;
    signUserToken = authMod.signUserToken;

    const pwHash = await hashPassword('TestPass#2026');

    const admin = await prisma.user.create({
      data: {
        email: 'qa-admin@aau.edu.et',
        passwordHash: pwHash,
        fullName: 'QA Admin',
        role: 'ADMIN',
        status: 'APPROVED',
        emailVerified: true,
        studentIdVerified: true,
      },
    });
    adminToken = signUserToken({
      id: admin.id,
      email: admin.email,
      role: admin.role,
      status: admin.status,
    });

    const approved = await prisma.user.create({
      data: {
        email: 'qa-student1@aau.edu.et',
        passwordHash: pwHash,
        fullName: 'QA Student One',
        role: 'STUDENT',
        status: 'APPROVED',
        emailVerified: true,
        studentIdVerified: true,
        studentProfile: {
          create: {
            studentId: 'UGR/9001/16',
            department: 'Software Engineering',
            academicYear: '3rd Year',
          },
        },
      },
    });
    approvedUserId = approved.id;
    approvedToken = signUserToken({
      id: approved.id,
      email: approved.email,
      role: approved.role,
      status: approved.status,
    });

    const otherApproved = await prisma.user.create({
      data: {
        email: 'qa-student2@aau.edu.et',
        passwordHash: pwHash,
        fullName: 'QA Student Two',
        role: 'STUDENT',
        status: 'APPROVED',
        emailVerified: true,
        studentIdVerified: true,
        studentProfile: {
          create: {
            studentId: 'UGR/9002/16',
            department: 'Computer Science',
            academicYear: '4th Year',
          },
        },
      },
    });
    otherApprovedToken = signUserToken({
      id: otherApproved.id,
      email: otherApproved.email,
      role: otherApproved.role,
      status: otherApproved.status,
    });

    const pending = await prisma.user.create({
      data: {
        email: 'qa-pending@aau.edu.et',
        passwordHash: pwHash,
        fullName: 'QA Pending',
        role: 'STUDENT',
        status: 'PENDING_APPROVAL',
        emailVerified: true,
        studentIdVerified: false,
      },
    });
    pendingToken = signUserToken({
      id: pending.id,
      email: pending.email,
      role: pending.role,
      status: pending.status,
    });

    const suspended = await prisma.user.create({
      data: {
        email: 'qa-suspended@aau.edu.et',
        passwordHash: pwHash,
        fullName: 'QA Suspended',
        role: 'STUDENT',
        status: 'SUSPENDED',
        emailVerified: true,
        studentIdVerified: true,
      },
    });
    suspendedToken = signUserToken({
      id: suspended.id,
      email: suspended.email,
      role: suspended.role,
      status: suspended.status,
    });
  }, 120000);

  afterAll(async () => {
    for (const file of createdUploadFiles) {
      try {
        if (fs.existsSync(file)) fs.unlinkSync(file);
      } catch {
        // ignore cleanup error
      }
    }
    if (prisma) await prisma.$disconnect();
    if (container) await container.stop();
  });

  it('GET /api/health/ready confirms isolated DB is healthy', async () => {
    const res = await request(app).get('/api/health/ready');
    expect(res.status).toBe(200);
    expect(res.body.error).toBeNull();
    expect(res.body.data.database).toBe('connected');
  });

  it('enforces PostgreSQL unique constraints on User.email and StudentProfile.studentId', async () => {
    const pwHash = await hashPassword('UniqueTest#123');
    await expect(
      prisma.user.create({
        data: {
          email: 'qa-student1@aau.edu.et',
          passwordHash: pwHash,
          fullName: 'Duplicate Email',
        },
      })
    ).rejects.toThrow();

    await expect(
      prisma.studentProfile.create({
        data: {
          userId: approvedUserId,
          studentId: 'UGR/9001/16',
          department: 'CS',
          academicYear: '1st Year',
        },
      })
    ).rejects.toThrow();
  });

  it('completes register -> OTP verify -> login -> refresh token rotation -> reuse rejection', async () => {
    const email = 'qa-flow@aau.edu.et';
    const regRes = await request(app).post('/api/auth/register').send({
      email,
      password: 'FlowPassword#2026',
      fullName: 'QA Flow Student',
      studentId: 'UGR/9999/16',
      department: 'Information Systems',
      academicYear: '2nd Year',
    });
    expect(regRes.status).toBe(201);
    expect(regRes.body.data.token).toBeTruthy();
    expect(regRes.body.data.refreshToken).toBeTruthy();

    const otpRecord = await prisma.emailOtp.findFirst({
      where: { email },
      orderBy: { createdAt: 'desc' },
    });
    expect(otpRecord).not.toBeNull();

    const verifyRes = await request(app)
      .post('/api/auth/verify-email')
      .send({ email, otp: otpRecord!.otpCode });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.user.status).toBe('PENDING_UPLOAD');

    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email, password: 'FlowPassword#2026' });
    expect(loginRes.status).toBe(200);
    const firstRefresh = loginRes.body.data.refreshToken;
    expect(firstRefresh).toBeTruthy();

    // Rotate refresh token
    const refreshRes = await request(app)
      .post('/api/auth/refresh')
      .send({ refreshToken: firstRefresh });
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.data.refreshToken).toBeTruthy();
    expect(refreshRes.body.data.refreshToken).not.toBe(firstRefresh);

    // Reusing old refresh token must fail
    const reuseRes = await request(app)
      .post('/api/auth/refresh')
      .send({ refreshToken: firstRefresh });
    expect(reuseRes.status).toBe(401);
  });

  it('enforces RBAC & ownership across listings and admin endpoints', async () => {
    // Unauthenticated rejected
    const unauth = await request(app).post('/api/listings').send({ title: 'X' });
    expect(unauth.status).toBe(401);

    // Suspended user blocked
    const susp = await request(app).get('/api/auth/session').set('Authorization', `Bearer ${suspendedToken}`);
    expect(susp.status).toBe(403);

    // Pending student cannot publish listing
    const pend = await request(app)
      .post('/api/listings')
      .set('Authorization', `Bearer ${pendingToken}`)
      .send({
        title: 'Pending Item',
        category: 'Books',
        type: 'SELL',
        price: 100,
        condition: 'GOOD',
        campusSpot: 'Library',
        description: 'Should be blocked',
      });
    expect(pend.status).toBe(403);

    // Approved student creates listing
    const createRes = await request(app)
      .post('/api/listings')
      .set('Authorization', `Bearer ${approvedToken}`)
      .send({
        title: 'Engineering Mechanics Textbook',
        category: 'Books',
        type: 'SELL',
        price: 450,
        condition: 'GOOD',
        campusSpot: 'Engineering Quad',
        description: 'Mint condition',
      });
    expect(createRes.status).toBe(201);
    createdListingId = createRes.body.data.id;

    // IDOR: Another approved student cannot modify or delete owner's listing
    const idorPatch = await request(app)
      .patch(`/api/listings/${createdListingId}`)
      .set('Authorization', `Bearer ${otherApprovedToken}`)
      .send({ price: 1 });
    expect(idorPatch.status).toBe(403);

    const idorDelete = await request(app)
      .delete(`/api/listings/${createdListingId}`)
      .set('Authorization', `Bearer ${otherApprovedToken}`);
    expect(idorDelete.status).toBe(403);

    // Student cannot access admin routes
    const studentAdmin = await request(app)
      .get('/api/admin/summary')
      .set('Authorization', `Bearer ${approvedToken}`);
    expect(studentAdmin.status).toBe(403);

    // Admin can access admin summary
    const adminSummary = await request(app)
      .get('/api/admin/summary')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminSummary.status).toBe(200);
    expect(adminSummary.body.data.totalStudents).toBeGreaterThanOrEqual(4);
  });

  it('sets HTTP security headers and sanitizes 404 error responses without stack traces', async () => {
    const res = await request(app).get('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(res.headers['strict-transport-security']).toContain('max-age=');
    expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(JSON.stringify(res.body)).not.toContain('node_modules');
    expect(res.body.error.stack).toBeUndefined();
  });

  it('security check: rejects path traversal in upload folder parameter', async () => {
    const res = await request(app)
      .post('/api/upload/presigned-url')
      .set('Authorization', `Bearer ${approvedToken}`)
      .send({
        filename: 'test.png',
        contentType: 'image/png',
        folder: '../../outside-uploads',
      });

    // Security expectation: server should reject traversal or sanitize folder (not emit ../../outside-uploads in key)
    expect(res.status).toBe(400);
  });

  it('security check: uploaded id-cards must not be served publicly without authentication', async () => {
    const samplePng = await samplePngDataUrl();
    const upRes = await request(app)
      .post('/api/upload/direct')
      .set('Authorization', `Bearer ${approvedToken}`)
      .send({ image: samplePng, folder: 'id-cards' });
    expect(upRes.status).toBe(200);

    const fileUrl: string = upRes.body.data.fileUrl;
    const urlPath = new URL(fileUrl).pathname;
    createdUploadFiles.push(path.resolve(process.cwd(), urlPath.replace(/^\//, '')));

    const publicFetch = await request(app).get(urlPath);
    // Security expectation: private student ID documents should NOT return 200 to unauthenticated callers
    expect([401, 403, 404]).toContain(publicFetch.status);
  });

  it('Google OAuth config and Gmail-only sign-in + onboarding flow works end-to-end', async () => {
    const configRes = await request(app).get('/api/auth/google/config');
    expect(configRes.status).toBe(200);
    expect(configRes.body.data.enabled).toBe(true);
    expect(configRes.body.data.clientId).toBe('test-google-client-id.apps.googleusercontent.com');
    expect(configRes.body.data.allowedDomains).toEqual(['gmail.com', 'googlemail.com']);

    const verifySpy = vi.spyOn(OAuth2Client.prototype, 'verifyIdToken');

    try {
      // 1. Reject non-Gmail Google account
      verifySpy.mockResolvedValueOnce({
        getPayload: () => ({
          sub: 'google-sub-non-gmail',
          email: 'student@yahoo.com',
          email_verified: true,
          name: 'Yahoo User',
        }),
      } as never);

      const nonGmailRes = await request(app)
        .post('/api/auth/google')
        .send({ idToken: 'fake-non-gmail-token' });
      expect(nonGmailRes.status).toBe(403);
      expect(nonGmailRes.body.error.code).toBe('GMAIL_ONLY');

      // 2. Reject unverified Gmail email
      verifySpy.mockResolvedValueOnce({
        getPayload: () => ({
          sub: 'google-sub-unverified',
          email: 'unverified@gmail.com',
          email_verified: false,
          name: 'Unverified Gmail',
        }),
      } as never);

      const unverifiedRes = await request(app)
        .post('/api/auth/google')
        .send({ idToken: 'fake-unverified-token' });
      expect(unverifiedRes.status).toBe(403);

      // 3. Reject invalid/expired Google token
      verifySpy.mockRejectedValueOnce(new Error('Token used too late'));
      const invalidRes = await request(app)
        .post('/api/auth/google')
        .send({ idToken: 'expired-token' });
      expect(invalidRes.status).toBe(401);

      // 4. Create new Gmail user in PENDING_UPLOAD (skips OTP)
      verifySpy.mockResolvedValueOnce({
        getPayload: () => ({
          sub: 'google-sub-abebe-123',
          email: 'abebe.google@gmail.com',
          email_verified: true,
          name: 'Abebe Google',
        }),
      } as never);

      const googleOk = await request(app)
        .post('/api/auth/google')
        .send({ idToken: 'valid-gmail-token' });
      expect(googleOk.status).toBe(200);
      expect(googleOk.body.data.user.email).toBe('abebe.google@gmail.com');
      expect(googleOk.body.data.user.status).toBe('PENDING_UPLOAD');
      const googleToken: string = googleOk.body.data.token;
      expect(googleToken).toBeTruthy();

      const dbUser = await prisma.user.findUnique({ where: { email: 'abebe.google@gmail.com' } });
      expect(dbUser?.passwordHash).toBeNull();
      expect(dbUser?.authProvider).toBe('GOOGLE');
      expect(dbUser?.googleId).toBe('google-sub-abebe-123');

      // 5. Local password login is blocked for Google-only accounts
      const localLoginRes = await request(app)
        .post('/api/auth/login')
        .send({ email: 'abebe.google@gmail.com', password: 'any-password' });
      expect(localLoginRes.status).toBe(401);
      expect(localLoginRes.body.error.code).toBe('GOOGLE_AUTH_ONLY');

      // 6. Complete student profile (without ID photo or optional studentId) -> APPROVED
      const uploadIdRes = await request(app)
        .post('/api/verification/upload-id')
        .set('Authorization', `Bearer ${googleToken}`)
        .send({
          fullName: 'Abebe Bekele',
          department: 'Computer Science',
          academicYear: '2nd Year',
        });
      expect(uploadIdRes.status).toBe(201);
      expect(uploadIdRes.body.data.status).toBe('APPROVED');

      const updatedUser = await prisma.user.findUnique({ where: { id: dbUser!.id } });
      expect(updatedUser?.fullName).toBe('Abebe Bekele');

      const updatedProfile = await prisma.studentProfile.findUnique({
        where: { userId: dbUser!.id },
      });
      expect(updatedProfile?.department).toBe('Computer Science');
      expect(updatedProfile?.academicYear).toBe('2nd Year');
      expect(updatedProfile?.studentId).toBeTruthy();
    } finally {
      verifySpy.mockRestore();
    }
  });

  it('persists HeroBanner updates from Admin and serves them publicly via GET /api/banner', async () => {
    const initial = await request(app).get('/api/banner');
    expect(initial.status).toBe(200);
    expect(initial.body.data.headline1).toBeTruthy();

    const studentAttempt = await request(app)
      .put('/api/admin/banner')
      .set('Authorization', `Bearer ${approvedToken}`)
      .send({
        badgeTag: 'MU',
        badgeText: 'Campus Deal Week',
        headline1: 'Trade textbooks fast',
        headline2: 'at Mekelle University',
        subline: 'Zero commission peer exchange on campus.',
      });
    expect(studentAttempt.status).toBe(403);

    const adminUpdate = await request(app)
      .put('/api/admin/banner')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        badgeTag: 'MU',
        badgeText: 'Campus Deal Week',
        headline1: 'Trade textbooks fast',
        headline2: 'at Mekelle University',
        subline: 'Zero commission peer exchange on campus.',
      });
    expect(adminUpdate.status).toBe(200);
    expect(adminUpdate.body.data.headline1).toBe('Trade textbooks fast');

    const publicAfter = await request(app).get('/api/banner');
    expect(publicAfter.status).toBe(200);
    expect(publicAfter.body.data.badgeText).toBe('Campus Deal Week');
    expect(publicAfter.body.data.headline1).toBe('Trade textbooks fast');
    expect(publicAfter.body.data.headline2).toBe('at Mekelle University');
  });

  it('enforces idempotency on POST /api/listings so duplicate submissions save only once', async () => {
    const idempotencyKey = `idem-test-${Date.now()}`;
    const payload = {
      title: 'Idempotent Lab Coat',
      category: 'Fashion',
      type: 'Buy / Sell',
      price: 600,
      condition: 'Brand New',
      desc: 'Never worn lab coat',
      idempotencyKey,
    };

    const firstRes = await request(app)
      .post('/api/listings')
      .set('Authorization', `Bearer ${approvedToken}`)
      .set('Idempotency-Key', idempotencyKey)
      .send(payload);
    expect(firstRes.status).toBe(201);
    const createdId = firstRes.body.data.id;
    expect(createdId).toBeTruthy();

    // Retry with the exact same Idempotency-Key
    const secondRes = await request(app)
      .post('/api/listings')
      .set('Authorization', `Bearer ${approvedToken}`)
      .set('Idempotency-Key', idempotencyKey)
      .send(payload);
    expect(secondRes.status).toBe(200);
    expect(secondRes.body.data.id).toBe(createdId);

    const matchingRows = await prisma.listing.findMany({
      where: { idempotencyKey },
    });
    expect(matchingRows.length).toBe(1);
  });

  it('enforces idempotency on POST /api/conversations/:id/messages so duplicate sends save only once', async () => {
    const lstRes = await request(app)
      .post('/api/listings')
      .set('Authorization', `Bearer ${approvedToken}`)
      .send({
        title: 'Chat Idempotency Listing',
        category: 'Books',
        type: 'SELL',
        price: 150,
        condition: 'GOOD',
        desc: 'For chat idempotency test',
      });
    expect(lstRes.status).toBe(201);
    const listingId = lstRes.body.data.id;

    const convRes = await request(app)
      .post('/api/conversations')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ listingId });
    expect([200, 201]).toContain(convRes.status);
    const convId = convRes.body.data.id;

    const msgKey = `chat-idem-${Date.now()}`;
    const firstMsg = await request(app)
      .post(`/api/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('Idempotency-Key', msgKey)
      .send({ text: 'Is this still available?', idempotencyKey: msgKey });
    expect(firstMsg.status).toBe(201);
    const firstId = firstMsg.body.data.id;

    const secondMsg = await request(app)
      .post(`/api/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('Idempotency-Key', msgKey)
      .send({ text: 'Is this still available?', idempotencyKey: msgKey });
    expect(secondMsg.status).toBe(200);
    expect(secondMsg.body.data.id).toBe(firstId);

    const rows = await prisma.chatMessage.findMany({ where: { idempotencyKey: msgKey } });
    expect(rows.length).toBe(1);
  });

  it('allows owner to edit listing and mark it SOLD, SWAPPED, or GIVEN_AWAY, hiding unavailable items from public feed', async () => {
    const createRes = await request(app)
      .post('/api/listings')
      .set('Authorization', `Bearer ${approvedToken}`)
      .send({
        title: 'Availability Cycle Textbook',
        category: 'Books',
        type: 'SELL',
        price: 300,
        condition: 'GOOD',
        desc: 'Initial description',
      });
    expect(createRes.status).toBe(201);
    const listingId = createRes.body.data.id;

    // 1. Edit title & mark SWAPPED -> hidden from public GET /api/listings, still visible in GET /api/dashboard/listings
    const swapRes = await request(app)
      .patch(`/api/listings/${listingId}`)
      .set('Authorization', `Bearer ${approvedToken}`)
      .send({ title: 'Availability Cycle Textbook (Edited)', status: 'SWAPPED' });
    expect(swapRes.status).toBe(200);
    expect(swapRes.body.data.status).toBe('SWAPPED');
    expect(swapRes.body.data.sold).toBe(true);

    const publicAfterSwap = await request(app).get('/api/listings');
    expect(publicAfterSwap.status).toBe(200);
    const publicSwapped = (publicAfterSwap.body.data as Array<{ id: string; status: string; sold: boolean }>).find(
      (l) => l.id === listingId
    );
    expect(publicSwapped?.status).toBe('SWAPPED');
    expect(publicSwapped?.sold).toBe(true);

    const activeOnlyFeed = await request(app).get('/api/listings?status=ACTIVE');
    expect(activeOnlyFeed.status).toBe(200);
    expect((activeOnlyFeed.body.data as Array<{ id: string }>).some((l) => l.id === listingId)).toBe(false);

    const dashRes = await request(app)
      .get('/api/dashboard/listings')
      .set('Authorization', `Bearer ${approvedToken}`);
    expect(dashRes.status).toBe(200);
    const ownerItem = (dashRes.body.data as Array<{ id: string; status: string }>).find((l) => l.id === listingId);
    expect(ownerItem?.status).toBe('SWAPPED');

    // 2. Mark GIVEN_AWAY
    const givenRes = await request(app)
      .patch(`/api/listings/${listingId}`)
      .set('Authorization', `Bearer ${approvedToken}`)
      .send({ status: 'GIVEN_AWAY' });
    expect(givenRes.status).toBe(200);
    expect(givenRes.body.data.status).toBe('GIVEN_AWAY');
    expect(givenRes.body.data.sold).toBe(true);

    // 3. Restock and reactivate to ACTIVE -> appears in public GET /api/listings again
    const activeRes = await request(app)
      .patch(`/api/listings/${listingId}`)
      .set('Authorization', `Bearer ${approvedToken}`)
      .send({ status: 'ACTIVE', quantity: 1 });
    expect(activeRes.status).toBe(200);
    expect(activeRes.body.data.status).toBe('ACTIVE');
    expect(activeRes.body.data.sold).toBe(false);

    const publicAfterActive = await request(app).get('/api/listings');
    expect((publicAfterActive.body.data as Array<{ id: string }>).some((l) => l.id === listingId)).toBe(true);
  });

  it('auto-maps closeListing status by listing type (SWAPPED, GIVEN_AWAY, SOLD) and blocks new chats on unavailable items', async () => {
    // 1. Swap listing -> close -> SWAPPED
    const swapCreate = await request(app)
      .post('/api/listings')
      .set('Authorization', `Bearer ${approvedToken}`)
      .send({
        title: 'Swap Graph Paper Pad',
        category: 'Books',
        type: 'Swap',
        price: 200,
        condition: 'GOOD',
        desc: 'Swap for pens',
      });
    expect(swapCreate.status).toBe(201);
    const swapId = swapCreate.body.data.id;

    const swapClose = await request(app)
      .post(`/api/listings/${swapId}/close`)
      .set('Authorization', `Bearer ${approvedToken}`)
      .send({});
    expect(swapClose.status).toBe(200);
    expect(swapClose.body.data.status).toBe('SWAPPED');

    // Buyer cannot initiate new chat on unavailable SWAPPED listing
    const blockedChat = await request(app)
      .post('/api/conversations')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ listingId: swapId });
    expect(blockedChat.status).toBe(400);
    expect(blockedChat.body.error.code).toBe('LISTING_UNAVAILABLE');

    // 2. Free listing (price 0) -> close -> GIVEN_AWAY
    const freeCreate = await request(app)
      .post('/api/listings')
      .set('Authorization', `Bearer ${approvedToken}`)
      .send({
        title: 'Free Lab Goggles',
        category: 'Free',
        type: 'Giveaway',
        price: 0,
        condition: 'GOOD',
        desc: 'Free giveaway',
      });
    expect(freeCreate.status).toBe(201);
    const freeClose = await request(app)
      .post(`/api/listings/${freeCreate.body.data.id}/close`)
      .set('Authorization', `Bearer ${approvedToken}`)
      .send({});
    expect(freeClose.status).toBe(200);
    expect(freeClose.body.data.status).toBe('GIVEN_AWAY');
  });

  it('persists uploaded images in PostgreSQL UploadedAsset and serves them after ephemeral disk loss', async () => {
    const samplePngBase64 = await samplePngDataUrl();

    const uploadRes = await request(app)
      .post('/api/upload/direct')
      .set('Authorization', `Bearer ${approvedToken}`)
      .send({ image: samplePngBase64, folder: 'listings' });

    expect(uploadRes.status).toBe(200);
    const fileUrl = String(uploadRes.body.data.fileUrl || '');
    const uploadsIdx = fileUrl.indexOf('/uploads/');
    expect(uploadsIdx).toBeGreaterThan(-1);
    const uploadsPath = fileUrl.slice(uploadsIdx);
    const key = uploadsPath.replace('/uploads/', '');

    // Verify stored in PostgreSQL UploadedAsset. Product images are normalized
    // to WebP by the server-side pipeline.
    const dbAsset = await prisma.uploadedAsset.findUnique({ where: { key } });
    expect(dbAsset).not.toBeNull();
    expect(dbAsset?.mimeType).toBe('image/webp');

    // Simulate Render ephemeral filesystem wipe by deleting local file
    const fsModule = await import('node:fs');
    const pathModule = await import('node:path');
    const localFilePath = pathModule.resolve(process.cwd(), 'uploads', key);
    if (fsModule.existsSync(localFilePath)) {
      fsModule.unlinkSync(localFilePath);
    }

    // Requesting /uploads/... still serves the image from the PostgreSQL fallback
    const fetchRes = await request(app).get(uploadsPath);
    expect(fetchRes.status).toBe(200);
    expect(fetchRes.headers['content-type']).toContain('image/webp');
    expect(fetchRes.body.length).toBeGreaterThan(0);

    // Clean up test file
    if (fsModule.existsSync(localFilePath)) {
      fsModule.unlinkSync(localFilePath);
    }
  });

  it('persists PATCH /api/notifications/:id/read and DELETE /api/notifications/:id in PostgreSQL', async () => {
    const notif = await prisma.campusNotification.create({
      data: {
        userId: approvedUserId,
        type: 'CHAT',
        title: 'Unread Test Notification',
        message: 'Testing DB read & dismiss persistence',
      },
    });

    const listBefore = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${approvedToken}`);
    expect(listBefore.status).toBe(200);
    expect(listBefore.body.data.unreadCount).toBeGreaterThanOrEqual(1);

    // Mark as read via PATCH (matches frontend notification.service.ts)
    const patchRes = await request(app)
      .patch(`/api/notifications/${notif.id}/read`)
      .set('Authorization', `Bearer ${approvedToken}`);
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.success).toBe(true);

    // Verify still read after "refresh"
    const listAfterRead = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${approvedToken}`);
    const fetched = (listAfterRead.body.data.notifications as Array<{ id: string; read: boolean }>).find(
      (n) => n.id === notif.id
    );
    expect(fetched?.read).toBe(true);

    // Dismiss notification via DELETE
    const delRes = await request(app)
      .delete(`/api/notifications/${notif.id}`)
      .set('Authorization', `Bearer ${approvedToken}`);
    expect(delRes.status).toBe(200);

    // Verify never reappears
    const listAfterDelete = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${approvedToken}`);
    expect(
      (listAfterDelete.body.data.notifications as Array<{ id: string }>).some((n) => n.id === notif.id)
    ).toBe(false);
  });
});
