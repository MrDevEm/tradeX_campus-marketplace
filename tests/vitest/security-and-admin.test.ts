import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execSync } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { WebSocket } from 'ws';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { Express } from 'express';
import type { PrismaClient } from '@prisma/client';

let container: StartedPostgreSqlContainer;
let app: Express;
let prisma: PrismaClient;
let createApp: () => Express;
let initWebSocketServer: (server: http.Server) => unknown;
let hashPassword: (pw: string) => Promise<string>;
let signUserToken: (u: { id: string; email: string; role: string; status: string }) => string;

const createdFiles: string[] = [];

describe('Security Probes, WebSocket AuthZ, Admin Mutations & Production Middleware', () => {
  let adminId = '';
  let adminToken = '';
  let studentAId = '';
  let studentAToken = '';
  let studentBToken = '';
  let pendingUploadId = '';
  let pendingUploadToken = '';

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:16-alpine')
      .withDatabase('tradex_sec_test')
      .withUsername('tradex_sec')
      .withPassword('tradex_sec_pw')
      .start();

    const dbUrl = container.getConnectionUri();
    process.env.DATABASE_URL = dbUrl;
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'isolated-sec-secret-key-2026';

    execSync('npx prisma db push --skip-generate --accept-data-loss', {
      env: { ...process.env, DATABASE_URL: dbUrl },
      stdio: 'pipe',
    });

    const appMod = await import('../../server/app.ts');
    const prismaMod = await import('../../server/db/prisma.ts');
    const pwMod = await import('../../server/services/password.service.ts');
    const authMod = await import('../../server/middleware/auth.ts');
    const wsMod = await import('../../server/realtime/gateway.ts');

    app = appMod.app;
    createApp = appMod.createApp;
    prisma = prismaMod.prisma;
    hashPassword = pwMod.hashPassword;
    signUserToken = authMod.signUserToken;
    initWebSocketServer = wsMod.initWebSocketServer;

    const pwHash = await hashPassword('SecPass#2026');

    const admin = await prisma.user.create({
      data: {
        email: 'sec-admin@aau.edu.et',
        passwordHash: pwHash,
        fullName: 'Security Admin',
        role: 'ADMIN',
        status: 'APPROVED',
        emailVerified: true,
        studentIdVerified: true,
      },
    });
    adminId = admin.id;
    adminToken = signUserToken({ id: admin.id, email: admin.email, role: admin.role, status: admin.status });

    const studentA = await prisma.user.create({
      data: {
        email: 'sec-student-a@aau.edu.et',
        passwordHash: pwHash,
        fullName: 'Student A',
        role: 'STUDENT',
        status: 'APPROVED',
        emailVerified: true,
        studentIdVerified: true,
        studentProfile: {
          create: { studentId: 'UGR/7001/16', department: 'CS', academicYear: '3rd Year' },
        },
      },
    });
    studentAId = studentA.id;
    studentAToken = signUserToken({
      id: studentA.id,
      email: studentA.email,
      role: studentA.role,
      status: studentA.status,
    });

    const studentB = await prisma.user.create({
      data: {
        email: 'sec-student-b@aau.edu.et',
        passwordHash: pwHash,
        fullName: 'Student B',
        role: 'STUDENT',
        status: 'APPROVED',
        emailVerified: true,
        studentIdVerified: true,
        studentProfile: {
          create: { studentId: 'UGR/7002/16', department: 'SE', academicYear: '4th Year' },
        },
      },
    });
    studentBToken = signUserToken({
      id: studentB.id,
      email: studentB.email,
      role: studentB.role,
      status: studentB.status,
    });

    const pendingUpload = await prisma.user.create({
      data: {
        email: 'sec-pending@aau.edu.et',
        passwordHash: pwHash,
        fullName: 'Pending Upload Student',
        role: 'STUDENT',
        status: 'PENDING_UPLOAD',
        emailVerified: true,
        studentIdVerified: false,
        studentProfile: {
          create: { studentId: 'UGR/7003/16', department: 'ECE', academicYear: '2nd Year' },
        },
      },
    });
    pendingUploadId = pendingUpload.id;
    pendingUploadToken = signUserToken({
      id: pendingUpload.id,
      email: pendingUpload.email,
      role: pendingUpload.role,
      status: pendingUpload.status,
    });
  }, 120000);

  afterAll(async () => {
    for (const f of createdFiles) {
      try {
        if (fs.existsSync(f)) fs.unlinkSync(f);
      } catch {
        // ignore
      }
    }
    if (prisma) await prisma.$disconnect();
    if (container) await container.stop();
  });

  it('Admin Mutations: ID upload -> Admin approve -> AuditLog -> Suspend -> Moderation report resolve -> Create Admin', async () => {
    // 1. Student uploads ID
    const uploadIdRes = await request(app)
      .post('/api/verification/upload-id')
      .set('Authorization', `Bearer ${pendingUploadToken}`)
      .send({ idDocumentDataUrl: 'https://example.com/private-id.png' });
    expect([200, 201]).toContain(uploadIdRes.status);

    const verifReq = await prisma.verificationRequest.findFirst({
      where: { userId: pendingUploadId, status: 'PENDING_APPROVAL' },
    });
    expect(verifReq).not.toBeNull();

    // 2. Admin approves verification
    const approveRes = await request(app)
      .post(`/api/admin/verifications/${verifReq!.id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ notes: 'ID verified cleanly' });
    expect(approveRes.status).toBe(200);

    const updatedUser = await prisma.user.findUnique({ where: { id: pendingUploadId } });
    expect(updatedUser?.status).toBe('APPROVED');
    expect(updatedUser?.studentIdVerified).toBe(true);

    // 3. Audit log recorded
    const auditRes = await request(app)
      .get('/api/admin/audit-logs')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(auditRes.status).toBe(200);
    expect(JSON.stringify(auditRes.body.data)).toContain('VERIFICATION_APPROVED');

    // 4. Create listing & moderation report, then admin removes listing
    const listing = await prisma.listing.create({
      data: {
        sellerId: studentAId,
        title: 'Suspicious Item',
        category: 'Electronics',
        type: 'SELL',
        price: 1000,
        condition: 'GOOD',
        campusSpot: 'Main Gate',
        description: 'Test listing',
      },
    });
    const report = await prisma.moderationReport.create({
      data: {
        reporterId: adminId,
        targetType: 'LISTING',
        listingId: listing.id,
        reportedUserId: studentAId,
        reason: 'Counterfeit',
        details: 'Reported in QA test',
      },
    });

    const resolveRes = await request(app)
      .post(`/api/admin/reports/${report.id}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'REMOVE_LISTING', notes: 'Removed by QA' });
    expect(resolveRes.status).toBe(200);

    const removedListing = await prisma.listing.findUnique({ where: { id: listing.id } });
    expect(removedListing?.status).toBe('REMOVED');

    // 4b. Admin can directly delete a student's listing via DELETE /api/listings/:id
    const directListing = await prisma.listing.create({
      data: {
        sellerId: studentAId,
        title: 'Admin Direct Delete Item',
        category: 'Books',
        type: 'SELL',
        price: 250,
        condition: 'GOOD',
        campusSpot: 'Library',
        description: 'Direct delete check',
      },
    });
    const directDelRes = await request(app)
      .delete(`/api/listings/${directListing.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(directDelRes.status).toBe(200);
    expect(directDelRes.body.data.status).toBe('REMOVED');
    const directCheck = await prisma.listing.findUnique({ where: { id: directListing.id } });
    expect(directCheck?.status).toBe('REMOVED');

    // 5. Admin suspends student, immediately blocking their token
    const suspRes = await request(app)
      .patch(`/api/admin/students/${pendingUploadId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'SUSPENDED' });
    expect(suspRes.status).toBe(200);

    const blockedSession = await request(app)
      .get('/api/auth/session')
      .set('Authorization', `Bearer ${pendingUploadToken}`);
    expect(blockedSession.status).toBe(403);

    // 6. Admin onboarding RBAC
    const studentCreateAdmin = await request(app)
      .post('/api/admin/settings/admins')
      .set('Authorization', `Bearer ${studentBToken}`)
      .send({ email: 'rogue@aau.edu.et', fullName: 'Rogue', password: 'Password#2026' });
    expect(studentCreateAdmin.status).toBe(403);

    const adminCreateAdmin = await request(app)
      .post('/api/admin/settings/admins')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email: 'newstaff@aau.edu.et', fullName: 'New Staff', password: 'Password#2026' });
    expect([200, 201]).toContain(adminCreateAdmin.status);

    // 7. Admin Hero Banner update + public readback + RBAC
    const studentBannerRes = await request(app)
      .put('/api/admin/banner')
      .set('Authorization', `Bearer ${studentBToken}`)
      .send({
        badgeTag: 'LIVE',
        badgeText: 'Hacked Banner',
        headline1: 'Nope',
        headline2: 'Blocked',
        subline: 'Should fail with 403',
      });
    expect(studentBannerRes.status).toBe(403);

    const bannerPayload = {
      badgeTag: 'SPRING',
      badgeText: 'Mekelle Campus Week',
      headline1: 'Trade textbooks fast',
      headline2: 'right on campus',
      subline: 'Verified campus pickup with zero fees.',
    };
    const updateBannerRes = await request(app)
      .put('/api/admin/banner')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(bannerPayload);
    expect(updateBannerRes.status).toBe(200);
    expect(updateBannerRes.body.data.headline1).toBe(bannerPayload.headline1);

    const publicBannerRes = await request(app).get('/api/banner');
    expect(publicBannerRes.status).toBe(200);
    expect(publicBannerRes.body.data.badgeText).toBe(bannerPayload.badgeText);
    expect(publicBannerRes.body.data.headline1).toBe(bannerPayload.headline1);
    expect(publicBannerRes.body.data.headline2).toBe(bannerPayload.headline2);
    expect(publicBannerRes.body.data.subline).toBe(bannerPayload.subline);
  });

  it('security check: WebSocket must reject unauthenticated or unauthorized private channel subscriptions', async () => {
    const server = http.createServer(app);
    initWebSocketServer(server);
    await new Promise<void>((res) => server.listen(0, '127.0.0.1', res));
    const port = (server.address() as { port: number }).port;

    try {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      const messages: Array<{ event: string; data: Record<string, unknown> }> = [];

      await new Promise<void>((resolve, reject) => {
        ws.on('open', () => {
          // Authenticate as Student B, then attempt to subscribe to Student A's private channel
          ws.send(JSON.stringify({ type: 'auth', token: studentBToken }));
          ws.send(JSON.stringify({ type: 'subscribe', channel: `private-user-${studentAId}` }));
          setTimeout(resolve, 400);
        });
        ws.on('message', (raw) => {
          messages.push(JSON.parse(raw.toString()));
        });
        ws.on('error', reject);
      });

      ws.close();
      const subscribedToVictim = messages.some(
        (m) => m.event === 'subscribed' && m.data?.channel === `private-user-${studentAId}`
      );
      expect(subscribedToVictim).toBe(false);
    } finally {
      server.close();
    }
  });

  it('security check: rejects SVG image uploads (stored XSS vector)', async () => {
    const svgBase64 = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64')}`;
    const res = await request(app)
      .post('/api/upload/direct')
      .set('Authorization', `Bearer ${studentAToken}`)
      .send({ image: svgBase64, folder: 'listings' });

    if (res.status === 200 && res.body?.data?.fileUrl) {
      const urlPath = new URL(res.body.data.fileUrl).pathname;
      createdFiles.push(path.resolve(process.cwd(), urlPath.replace(/^\//, '')));
    }
    expect(res.status).toBe(400);
  });

  it('Production CORS whitelist rejects unapproved origins and allows tradex-campus.onrender.com', async () => {
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const prodApp = createApp();
      const evilRes = await request(prodApp)
        .get('/api/health')
        .set('Origin', 'https://evil-attacker.example.com');
      expect(evilRes.status).toBe(403);

      const goodRes = await request(prodApp)
        .get('/api/health')
        .set('Origin', 'https://tradex-campus.onrender.com');
      expect(goodRes.status).toBe(200);
      expect(goodRes.headers['access-control-allow-origin']).toBe('https://tradex-campus.onrender.com');
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });

  it('Production authRateLimiter enforces 429 TOO_MANY_REQUESTS after 20 requests', async () => {
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const prodApp = createApp();
      let got429 = false;
      for (let i = 0; i < 23; i++) {
        const r = await request(prodApp)
          .post('/api/auth/login')
          .send({ email: 'nobody@aau.edu.et', password: 'wrong' });
        if (r.status === 429) {
          got429 = true;
          expect(r.body.error.code).toBe('TOO_MANY_REQUESTS');
          break;
        }
      }
      expect(got429).toBe(true);
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });

  it('Chat Security: only logged-in buyer and seller can access/send/subscribe to a conversation', async () => {
    // 1. Unauthenticated caller cannot list or create conversations
    const unauthList = await request(app).get('/api/conversations');
    expect(unauthList.status).toBe(401);

    const listing = await prisma.listing.create({
      data: {
        sellerId: studentAId,
        title: 'Private Chat Test Book',
        category: 'Books',
        type: 'SELL',
        price: 300,
        condition: 'GOOD',
        campusSpot: 'Main Library Plaza',
        description: 'Testing 2-party chat security',
      },
    });

    const unauthCreate = await request(app).post('/api/conversations').send({ listingId: listing.id });
    expect(unauthCreate.status).toBe(401);

    // 2. Seller cannot initiate a chat on their own listing
    const selfChat = await request(app)
      .post('/api/conversations')
      .set('Authorization', `Bearer ${studentAToken}`)
      .send({ listingId: listing.id });
    expect(selfChat.status).toBe(400);

    // 3. Buyer (Student B) initiates conversation with Seller (Student A)
    const convRes = await request(app)
      .post('/api/conversations')
      .set('Authorization', `Bearer ${studentBToken}`)
      .send({ listingId: listing.id });
    expect(convRes.status).toBe(201);
    const convId = convRes.body.data.id;

    // 4. Buyer & Seller can both send and read messages
    const buyerSend = await request(app)
      .post(`/api/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${studentBToken}`)
      .send({ text: 'Hi, is this available?' });
    expect(buyerSend.status).toBe(201);

    const sellerRead = await request(app)
      .get(`/api/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${studentAToken}`);
    expect(sellerRead.status).toBe(200);
    expect(sellerRead.body.data.length).toBe(1);

    // 5. Third party (even ADMIN) cannot read, post, or WS-subscribe to the 2-party chat
    const adminRead = await request(app)
      .get(`/api/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminRead.status).toBe(403);

    const adminPost = await request(app)
      .post(`/api/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ text: 'Intruder message' });
    expect(adminPost.status).toBe(403);

    const server = http.createServer(app);
    initWebSocketServer(server);
    await new Promise<void>((res) => server.listen(0, '127.0.0.1', res));
    const port = (server.address() as { port: number }).port;
    try {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      const events: Array<{ event: string; data: Record<string, unknown> }> = [];
      await new Promise<void>((resolve, reject) => {
        ws.on('open', () => {
          ws.send(JSON.stringify({ type: 'auth', token: adminToken }));
          ws.send(JSON.stringify({ type: 'subscribe', channel: `private-chat-${convId}` }));
          setTimeout(resolve, 400);
        });
        ws.on('message', (raw) => events.push(JSON.parse(raw.toString())));
        ws.on('error', reject);
      });
      ws.close();
      expect(events.some((e) => e.event === 'subscribed' && e.data?.channel === `private-chat-${convId}`)).toBe(false);
    } finally {
      server.close();
    }
  });

  it('Real-time Marketplace Sync: connected clients receive listing-created, listing-updated, and listing-deleted over WebSocket', async () => {
    const server = http.createServer(app);
    initWebSocketServer(server);
    await new Promise<void>((res) => server.listen(0, '127.0.0.1', res));
    const port = (server.address() as { port: number }).port;
    try {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      const events: Array<{ event: string; data: Record<string, unknown> }> = [];
      await new Promise<void>((resolve) => {
        ws.on('open', resolve);
        ws.on('message', (raw) => events.push(JSON.parse(raw.toString())));
      });

      // Publish listing -> triggers listing-created
      const createRes = await request(app)
        .post('/api/listings')
        .set('Authorization', `Bearer ${studentAToken}`)
        .send({
          title: 'Realtime Sync Microscope',
          category: 'Electronics',
          type: 'SELL',
          price: 900,
          condition: 'GOOD',
          desc: 'Live WS check',
        });
      expect(createRes.status).toBe(201);
      const createdId = createRes.body.data.id;

      // Update listing -> triggers listing-updated
      const updateRes = await request(app)
        .patch(`/api/listings/${createdId}`)
        .set('Authorization', `Bearer ${studentAToken}`)
        .send({ status: 'SOLD' });
      expect(updateRes.status).toBe(200);

      // Delete listing -> triggers listing-deleted
      const delRes = await request(app)
        .delete(`/api/listings/${createdId}`)
        .set('Authorization', `Bearer ${studentAToken}`);
      expect(delRes.status).toBe(200);

      await new Promise((r) => setTimeout(r, 150));
      ws.close();

      expect(events.some((e) => e.event === 'listing-created' && e.data?.id === createdId)).toBe(true);
      expect(events.some((e) => e.event === 'listing-updated' && e.data?.id === createdId && e.data?.status === 'SOLD')).toBe(true);
      expect(events.some((e) => e.event === 'listing-deleted' && e.data?.id === createdId)).toBe(true);
    } finally {
      server.close();
    }
  });

  it('CORS Preflight: allows Idempotency-Key, Authorization, PATCH, and DELETE from approved frontend origin', async () => {
    const postPreflight = await request(app)
      .options('/api/listings')
      .set('Origin', 'https://tradex-campus.onrender.com')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type,authorization,idempotency-key');
    expect([200, 204]).toContain(postPreflight.status);
    expect(postPreflight.headers['access-control-allow-origin']).toBe('https://tradex-campus.onrender.com');
    const allowHeaders = String(postPreflight.headers['access-control-allow-headers'] || '').toLowerCase();
    expect(allowHeaders).toContain('idempotency-key');
    expect(allowHeaders).toContain('authorization');

    const deletePreflight = await request(app)
      .options('/api/listings/123')
      .set('Origin', 'https://tradex-campus.onrender.com')
      .set('Access-Control-Request-Method', 'DELETE')
      .set('Access-Control-Request-Headers', 'authorization');
    expect([200, 204]).toContain(deletePreflight.status);
    const allowMethods = String(deletePreflight.headers['access-control-allow-methods'] || '').toUpperCase();
    expect(allowMethods).toContain('DELETE');
    expect(allowMethods).toContain('PATCH');
  });
});
