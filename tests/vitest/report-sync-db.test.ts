import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { execFileSync, spawn } from 'node:child_process';
import http from 'node:http';
import request from 'supertest';
import { WebSocket, type WebSocketServer } from 'ws';
import type { PrismaClient } from '@prisma/client';

let container: StartedPostgreSqlContainer;
let db: PrismaClient;
let server: http.Server;
let wss: WebSocketServer;
let port: number;
let tokens: Record<string, string> = {};
let ids: Record<string, string> = {};
let listingId: string;
let conversationId: string;
const sockets: WebSocket[] = [];

async function connect(name: string) {
  const events: { event: string; data: { reportId?: string } }[] = [];
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${tokens[name]}`);
  sockets.push(socket);
  socket.on('message', raw => events.push(JSON.parse(String(raw))));
  await vi.waitFor(() => expect(events.some(event => event.event === 'authenticated')).toBe(true));
  return events;
}
const reportEvents = (events: { event: string }[]) => events.filter(event => event.event === 'report-changed');
function api(name: string) { return { post: (path: string) => request(server).post(path).set('Authorization', `Bearer ${tokens[name]}`), get: (path: string) => request(server).get(path).set('Authorization', `Bearer ${tokens[name]}`) }; }

describe('PostgreSQL and real WebSocket report synchronization', () => {
  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:16-alpine').start();
    process.env.DATABASE_URL = container.getConnectionUri();
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'report-sync-isolated-test-secret';
    execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'db', 'push', '--skip-generate'], { env: process.env, stdio: 'pipe' });
    db = (await import('../../server/db/prisma')).prisma;
    const { createApp } = await import('../../server/app');
    const { initWebSocketServer } = await import('../../server/realtime/gateway');
    const { signAccessToken } = await import('../../server/services/token.service');
    for (const name of ['buyer', 'seller', 'outsider', 'admin', 'admin2']) {
      const user = await db.user.create({ data: { fullName: name, email: `${name}@mu.edu.et`, status: 'APPROVED', role: name.startsWith('admin') ? 'ADMIN' : 'STUDENT' } });
      ids[name] = user.id;
      tokens[name] = signAccessToken(user);
    }
    server = http.createServer(createApp());
    wss = initWebSocketServer(server);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as { port: number }).port;
  });
  beforeEach(async () => {
    if (!db) return;
    sockets.splice(0).forEach(socket => socket.terminate());
    await db.auditLog.deleteMany();
    await db.moderationReport.deleteMany();
    await db.user.update({ where: { id: ids.seller }, data: { status: 'APPROVED' } });
    const listing = await db.listing.create({ data: { title: 'Reported textbook', sellerId: ids.seller, category: 'Books', price: 100, campusSpot: 'Library', description: 'Test listing', images: [] } });
    listingId = listing.id;
    conversationId = (await db.conversation.create({ data: { listingId, buyerId: ids.buyer, sellerId: ids.seller } })).id;
  });
  afterAll(async () => {
    sockets.forEach(socket => socket.terminate());
    if (wss) await new Promise<void>(resolve => wss.close(() => resolve()));
    if (server) await new Promise<void>(resolve => server.close(() => resolve()));
    await db?.$disconnect();
    await container?.stop();
  });

  it('persists a chat report, delivers it to staff immediately, and exposes real target details', async () => {
    const staff = await connect('admin');
    const bystander = await connect('seller');
    const response = await api('buyer').post(`/api/conversations/${conversationId}/report`).send({ reason: 'Suspected scam', details: 'Asked for an advance payment' });
    expect(response.status).toBe(201);
    expect(await db.moderationReport.findUnique({ where: { id: response.body.id } })).toMatchObject({ reporterId: ids.buyer, reportedUserId: ids.seller, listingId, targetType: 'CHAT', status: 'OPEN' });
    await vi.waitFor(() => expect(reportEvents(staff)).toHaveLength(1));
    expect(reportEvents(bystander)).toHaveLength(0);
    const inbox = await api('admin').get('/api/admin/reports');
    expect(inbox.body.data[0]).toMatchObject({ id: response.body.id, reporterName: 'buyer', targetTitle: 'Reported textbook', reportedUser: { id: ids.seller, fullName: 'seller', email: 'seller@mu.edu.et', status: 'APPROVED' } });
  });

  it.each(['LISTING', 'USER'] as const)('deduplicates concurrent %s reports in PostgreSQL', async targetType => {
    const staff = await connect('admin');
    const body = { targetType, targetId: targetType === 'LISTING' ? listingId : ids.seller, reason: 'Suspicious behavior' };
    const results = await Promise.all([api('buyer').post('/api/reports').send(body), api('buyer').post('/api/reports').send(body)]);
    expect(results.map(result => result.status).sort()).toEqual([200, 201]);
    expect(results[0].body.id).toBe(results[1].body.id);
    expect(await db.moderationReport.count()).toBe(1);
    await vi.waitFor(() => expect(reportEvents(staff)).toHaveLength(1));
  });

  it('removes staff report subscriptions when a socket switches to a non-staff account', async () => {
    const events = await connect('admin');
    const switched = sockets[sockets.length - 1];
    switched.send(JSON.stringify({ type: 'auth', token: tokens.seller }));
    await vi.waitFor(() => expect(events.filter(event => event.event === 'authenticated')).toHaveLength(2));
    const result = await api('buyer').post('/api/reports').send({ targetType: 'USER', targetId: ids.seller, reason: 'Suspicious behavior' });
    expect(result.status).toBe(201);
    expect(reportEvents(events)).toHaveLength(0);
  });

  it('synchronizes resolution, user suspension and history across admins and the reporter', async () => {
    const created = await api('buyer').post('/api/reports').send({ targetType: 'USER', targetId: ids.seller, reason: 'Scam attempt' });
    const staff = await connect('admin2');
    const reporter = await connect('buyer');
    const resolved = await api('admin').post(`/api/admin/reports/${created.body.id}/resolve`).send({ action: 'SUSPEND_USER', notes: 'Confirmed violation' });
    expect(resolved.status).toBe(200);
    expect(resolved.body).toMatchObject({ status: 'RESOLVED', reportedUser: { status: 'SUSPENDED' } });
    expect(await db.listing.findUnique({ where: { id: listingId } })).toMatchObject({ status: 'REMOVED' });
    await vi.waitFor(() => expect(reportEvents(staff)).toHaveLength(1));
    await vi.waitFor(() => expect(reportEvents(reporter)).toHaveLength(1));
    expect((await api('buyer').get('/api/reports')).body.data[0].status).toBe('RESOLVED');
    expect((await api('admin2').get('/api/admin/reports')).body.data[0].resolutionNote).toBe('Confirmed violation');
    await api('admin2').post(`/api/admin/reports/${created.body.id}/resolve`).send({ action: 'DISMISS' });
    expect(await db.auditLog.count()).toBe(1);
    expect(await db.moderationReport.findUnique({ where: { id: created.body.id } })).toMatchObject({ status: 'RESOLVED' });
  });

  it('resolves competing moderator actions only once', async () => {
    const created = await api('buyer').post('/api/reports').send({ targetType: 'LISTING', targetId: listingId, reason: 'Scam attempt' });
    const results = await Promise.all([
      api('admin').post(`/api/admin/reports/${created.body.id}/resolve`).send({ action: 'REMOVE_LISTING' }),
      api('admin2').post(`/api/admin/reports/${created.body.id}/resolve`).send({ action: 'DISMISS' }),
    ]);
    expect(results.map(result => result.status)).toEqual([200, 200]);
    expect(results[0].body.status).toBe(results[1].body.status);
    expect(await db.auditLog.count()).toBe(1);
  });

  it('rolls back moderation and sends no event if saving the audit history fails', async () => {
    const created = await api('buyer').post('/api/reports').send({ targetType: 'USER', targetId: ids.seller, reason: 'Scam attempt' });
    const staff = await connect('admin');
    await db.$executeRawUnsafe(`CREATE FUNCTION reject_report_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Test audit failure'; END $$`);
    await db.$executeRawUnsafe('CREATE TRIGGER reject_report_audit BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION reject_report_audit()');
    try {
      const response = await api('admin').post(`/api/admin/reports/${created.body.id}/resolve`).send({ action: 'SUSPEND_USER' });
      expect(response.status).toBe(500);
      expect(await db.user.findUnique({ where: { id: ids.seller } })).toMatchObject({ status: 'APPROVED' });
      expect(await db.moderationReport.findUnique({ where: { id: created.body.id } })).toMatchObject({ status: 'OPEN' });
      expect(reportEvents(staff)).toHaveLength(0);
    } finally {
      await db.$executeRawUnsafe('DROP TRIGGER reject_report_audit ON "AuditLog"');
      await db.$executeRawUnsafe('DROP FUNCTION reject_report_audit()');
    }
  });

  it('rejects unauthenticated reports, self reports and reports on another user’s conversation', async () => {
    expect((await request(server).post('/api/reports').send({})).status).toBe(401);
    expect((await api('outsider').post(`/api/conversations/${conversationId}/report`).send({ reason: 'Suspicious' })).status).toBe(403);
    expect((await api('seller').post('/api/reports').send({ targetType: 'LISTING', targetId: listingId, reason: 'Suspicious' })).status).toBe(400);
    expect((await api('buyer').post('/api/reports').send({ targetType: 'USER', targetId: ids.seller, reason: '' })).status).toBe(400);
    expect(await db.moderationReport.count()).toBe(0);
  });

  it('updates the actual Admin Dashboard in Chromium without a page refresh', async () => {
    const { chromium } = await import('playwright');
    const probe = http.createServer();
    await new Promise<void>(resolve => probe.listen(0, '127.0.0.1', resolve));
    const frontendPort = (probe.address() as { port: number }).port;
    await new Promise<void>(resolve => probe.close(() => resolve()));
    const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--config', 'vite.admin.config.ts', '--port', String(frontendPort), '--host', '127.0.0.1', '--strictPort'], {
      env: { ...process.env, VITE_API_BASE_URL: `http://127.0.0.1:${port}/api` }, stdio: 'ignore',
    });
    const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
    try {
      await vi.waitFor(async () => expect((await fetch(`http://127.0.0.1:${frontendPort}`)).status).toBe(200), { timeout: 15000 });
      const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
      await page.addInitScript(({ token, id }) => {
        localStorage.setItem('tradex_auth_token', token);
        localStorage.setItem('tradex_auth_user', JSON.stringify({ id, fullName: 'admin', email: 'admin@mu.edu.et', role: 'ADMIN', status: 'APPROVED', verified: true }));
      }, { token: tokens.admin, id: ids.admin });
      let navigations = 0;
      page.on('request', req => { if (req.isNavigationRequest()) navigations++; });
      await page.goto(`http://127.0.0.1:${frontendPort}`);
      await page.locator('#admin-tab-btn-reports').click();
      await vi.waitFor(() => expect(wss.clients.size).toBeGreaterThan(0));
      const created = await api('buyer').post('/api/reports').send({ targetType: 'USER', targetId: ids.seller, reason: 'Scam attempt' });
      expect(created.status).toBe(201);
      const card = page.locator(`[data-report-id="${created.body.id}"]`);
      await card.waitFor({ state: 'visible', timeout: 10000 });
      expect(await card.textContent()).toContain('seller@mu.edu.et');
      await card.locator('[data-report-action="SUSPEND_USER"]').click();
      await vi.waitFor(async () => expect(await card.textContent()).toContain('RESOLVED'), { timeout: 10000 });
      expect(await card.textContent()).toContain('SUSPENDED');
      expect(await card.locator('[data-report-action]').count()).toBe(0);
      expect(navigations).toBe(1);
      await page.screenshot({ path: '/tmp/tradex-report-dashboard.png', fullPage: true });
      await page.setViewportSize({ width: 390, height: 844 });
      expect(await card.isVisible()).toBe(true);
      expect((await card.boundingBox())!.width).toBeGreaterThan(250);
      await card.scrollIntoViewIfNeeded();
      const mobileBounds = (await card.boundingBox())!;
      expect(mobileBounds.y).toBeGreaterThanOrEqual(0);
      expect(mobileBounds.y + mobileBounds.height).toBeLessThanOrEqual(844);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: '/tmp/tradex-report-dashboard-mobile.png', fullPage: true });
    } finally {
      await browser.close();
      vite.kill('SIGTERM');
    }
  });

  it('keeps legacy listing reports linked to the real owner and prevents duplicate replacements', async () => {
    const old = await db.moderationReport.create({ data: { reporterId: ids.buyer, targetType: 'LISTING', listingId, reason: 'Legacy listing report', details: 'Existing history' } });
    const duplicate = await api('buyer').post('/api/reports').send({ targetType: 'LISTING', targetId: listingId, reason: 'Same listing' });
    expect(duplicate.status).toBe(200);
    expect(duplicate.body.id).toBe(old.id);
    const reports = await api('admin').get('/api/admin/reports');
    expect(reports.body.data[0]).toMatchObject({ reportedUserId: ids.seller, reportedUser: { id: ids.seller, email: 'seller@mu.edu.et' } });
    const resolved = await api('admin').post(`/api/admin/reports/${old.id}/resolve`).send({ action: 'SUSPEND_USER' });
    expect(resolved.status).toBe(200);
    expect(resolved.body.reportedUser.status).toBe('SUSPENDED');
  });

  it('rejects invalid moderation actions and preserves history', async () => {
    const created = await api('buyer').post('/api/reports').send({ targetType: 'USER', targetId: ids.seller, reason: 'Suspicious behavior' });
    expect((await api('admin').post(`/api/admin/reports/${created.body.id}/resolve`).send({ action: 'DELETE_EVERYTHING' })).status).toBe(400);
    expect((await api('admin').post(`/api/admin/reports/${created.body.id}/resolve`).send({ action: 'REMOVE_LISTING' })).status).toBe(400);
    expect(await db.moderationReport.findUnique({ where: { id: created.body.id } })).toMatchObject({ status: 'OPEN' });
    expect((await api('outsider').get('/api/reports')).body.data).toEqual([]);
  });
});
