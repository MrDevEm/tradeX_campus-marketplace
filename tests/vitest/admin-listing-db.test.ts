import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { execFileSync, spawn } from 'node:child_process';
import http from 'node:http';
import request from 'supertest';
import sharp from 'sharp';
import { WebSocket, type WebSocketServer } from 'ws';
import type { PrismaClient } from '@prisma/client';

let container: StartedPostgreSqlContainer;
let db: PrismaClient;
let server: http.Server;
let wss: WebSocketServer;
let port: number;
const ids: Record<string, string> = {};
const tokens: Record<string, string> = {};
const sockets: WebSocket[] = [];
const payload = { title: 'Engineering textbook', category: 'Books', type: 'Buy / Sell', price: 225, condition: 'New', spot: 'Main Library', desc: 'Good copy', publicSellerName: '  Hana Books  ', img: '/images/products/book.png' };
function api(name: string, method: 'get' | 'post' | 'patch', path: string) {
  return request(server)[method](path).set('Authorization', `Bearer ${tokens[name]}`);
}
async function connect(name?: string) {
  const events: { event: string; data: Record<string, unknown> }[] = [];
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws${name ? `?token=${tokens[name]}` : ''}`);
  sockets.push(socket);
  socket.on('message', raw => events.push(JSON.parse(String(raw))));
  await new Promise<void>(resolve => socket.on('open', resolve));
  if (name) await vi.waitFor(() => expect(events.some(e => e.event === 'authenticated')).toBe(true));
  return { socket, events };
}

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:16-alpine').start();
  process.env.DATABASE_URL = container.getConnectionUri();
  process.env.JWT_SECRET = 'admin-listing-isolated-test-secret';
  process.env.NODE_ENV = 'test';
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'db', 'push', '--skip-generate'], { env: process.env, stdio: 'pipe' });
  db = (await import('../../server/db/prisma')).prisma;
  const { createApp } = await import('../../server/app');
  const { initWebSocketServer } = await import('../../server/realtime/gateway');
  const { signAccessToken } = await import('../../server/services/token.service');
  for (const name of ['admin', 'superadmin', 'buyer']) {
    const user = await db.user.create({ data: { fullName: name === 'buyer' ? 'Buyer Student' : `${name} Real Account`, email: `${name}@mu.edu.et`, status: 'APPROVED', role: name === 'admin' ? 'ADMIN' : name === 'superadmin' ? 'SUPERADMIN' : 'STUDENT' } });
    ids[name] = user.id;
    tokens[name] = signAccessToken(user);
  }
  server = http.createServer(createApp());
  wss = initWebSocketServer(server);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as { port: number }).port;
});
afterAll(async () => {
  sockets.forEach(socket => socket.terminate());
  if (wss) await new Promise<void>(resolve => wss.close(() => resolve()));
  if (server) await new Promise<void>(resolve => server.close(() => resolve()));
  await db?.$disconnect();
  await container?.stop();
});

describe('Admin listing publication with a per-listing public seller name', () => {
  it('persists ownership, public identity and a single audit entry on concurrent retries', async () => {
    const { socket, events } = await connect();
    socket.send(JSON.stringify({ type: 'subscribe', channel: 'public-marketplace' }));
    await vi.waitFor(() => expect(events.some(e => e.event === 'subscribed')).toBe(true));
    const responses = await Promise.all([1, 2].map(() => api('admin', 'post', '/api/listings').send({ ...payload, idempotencyKey: 'same-publish' })));
    expect(responses.map(r => r.status).sort()).toEqual([200, 201]);
    expect(responses[0].body.id).toBe(responses[1].body.id);
    const id = responses[0].body.id;
    expect(await db.listing.findUnique({ where: { id } })).toMatchObject({ sellerId: ids.admin, publicSellerName: 'Hana Books', condition: 'BRAND_NEW' });
    expect(await db.auditLog.findMany({ where: { notes: { contains: id } } })).toMatchObject([{ actorId: ids.admin, actorName: 'admin Real Account', action: 'CREATE_LISTING' }]);
    expect((await request(server).get(`/api/listings/${id}`)).body).toMatchObject({ seller: 'Hana Books', sellerId: ids.admin, dept: 'Campus seller' });
    await vi.waitFor(() => expect(events.filter(e => e.event === 'listing-created')).toHaveLength(1));
    expect(events.find(e => e.event === 'listing-created')!.data.seller).toBe('Hana Books');
    const next = await api('admin', 'post', '/api/listings').send({ ...payload, publicSellerName: 'Dawit Electronics' });
    expect(next.body.seller).toBe('Dawit Electronics');
    expect((await request(server).get(`/api/listings/${id}`)).body.seller).toBe('Hana Books');
  });

  it('rolls back a listing when its persistent audit entry cannot be saved', async () => {
    await db.$executeRawUnsafe(`CREATE FUNCTION reject_test_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."targetName" = 'Audit rollback test' THEN RAISE EXCEPTION 'test audit failure'; END IF; RETURN NEW; END $$`);
    await db.$executeRawUnsafe(`CREATE TRIGGER test_audit_failure BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION reject_test_audit()`);
    try {
      const result = await api('admin', 'post', '/api/listings').send({ ...payload, title: 'Audit rollback test' });
      expect(result.status).toBe(500);
      expect(await db.listing.count({ where: { title: 'Audit rollback test' } })).toBe(0);
    } finally {
      await db.$executeRawUnsafe('DROP TRIGGER test_audit_failure ON "AuditLog"');
      await db.$executeRawUnsafe('DROP FUNCTION reject_test_audit()');
    }
  });

  it('rejects student overrides and invalid names, preserves ordinary student behavior, and allows superadmins', async () => {
    expect((await api('buyer', 'post', '/api/listings').send(payload)).status).toBe(403);
    for (const name of ['', '   ', 'a'.repeat(81)]) {
      expect((await api('admin', 'post', '/api/listings').send({ ...payload, publicSellerName: name })).status).toBe(400);
    }
    const { publicSellerName: _, ...studentPayload } = payload;
    const student = await api('buyer', 'post', '/api/listings').send(studentPayload);
    expect(student.status).toBe(201);
    expect(student.body.seller).toBe('Buyer Student');
    expect((await api('buyer', 'patch', `/api/listings/${student.body.id}`).send({ publicSellerName: 'Another Name' })).status).toBe(403);
    const staff = await api('superadmin', 'post', '/api/listings').send(payload);
    expect(staff.status).toBe(201);
    expect(staff.body.sellerId).toBe(ids.superadmin);
    expect((await request(server).post('/api/listings').send(payload)).status).toBe(401);
  });

  it('keeps the chosen seller name across chat creation, reloads, messages, notifications and typing without renaming the buyer', async () => {
    const listing = await api('admin', 'post', '/api/listings').send(payload);
    const created = await api('buyer', 'post', '/api/conversations').send({ listingId: listing.body.id });
    expect(created.status).toBe(201);
    expect(created.body.seller).toMatchObject({ id: ids.admin, fullName: 'Hana Books' });
    expect(created.body.seller).not.toHaveProperty('passwordHash');
    const id = created.body.id;
    expect((await api('buyer', 'post', '/api/conversations').send({ listingId: listing.body.id })).body.seller.fullName).toBe('Hana Books');
    const { socket, events } = await connect('buyer');
    socket.send(JSON.stringify({ type: 'subscribe', channel: `private-chat-${id}` }));
    await vi.waitFor(() => expect(events.some(e => e.event === 'subscribed')).toBe(true));
    const sent = await api('admin', 'post', `/api/conversations/${id}/messages`).send({ text: 'Hello from the seller', idempotencyKey: 'seller-message' });
    expect(sent.status).toBe(201);
    expect(sent.body.sender.fullName).toBe('Hana Books');
    const retry = await api('admin', 'post', `/api/conversations/${id}/messages`).send({ text: 'Hello from the seller', idempotencyKey: 'seller-message' });
    expect(retry.body.sender.fullName).toBe('Hana Books');
    await vi.waitFor(() => expect(events.some(e => e.event === 'new-message' && e.data.senderName === 'Hana Books')).toBe(true));
    expect((await api('buyer', 'get', `/api/conversations/${id}/messages`)).body.data[0].sender.fullName).toBe('Hana Books');
    expect((await api('buyer', 'get', '/api/conversations')).body.data.find((c: { id: string }) => c.id === id).participant.fullName).toBe('Hana Books');
    expect((await api('admin', 'get', '/api/conversations')).body.data.find((c: { id: string }) => c.id === id).participant.fullName).toBe('Buyer Student');
    expect(await db.campusNotification.findFirst({ where: { userId: ids.buyer, entityId: id } })).toMatchObject({ title: 'New message from Hana Books' });
    const staff = await connect('admin');
    staff.socket.send(JSON.stringify({ type: 'subscribe', channel: `private-chat-${id}` }));
    await vi.waitFor(() => expect(staff.events.some(e => e.event === 'subscribed')).toBe(true));
    staff.socket.send(JSON.stringify({ type: 'typing', conversationId: id, isTyping: true }));
    await vi.waitFor(() => expect(events.some(e => e.event === 'typing' && e.data.sender === 'Hana Books')).toBe(true));
    socket.send(JSON.stringify({ type: 'typing', conversationId: id, isTyping: true }));
    await vi.waitFor(() => expect(staff.events.some(e => e.event === 'typing' && e.data.sender === 'Buyer Student')).toBe(true));
  });

  it('publishes from the real dashboard on desktop and mobile with photo upload and reload persistence', async () => {
    const { chromium } = await import('playwright');
    const probe = http.createServer();
    await new Promise<void>(resolve => probe.listen(0, '127.0.0.1', resolve));
    const frontendPort = (probe.address() as { port: number }).port;
    await new Promise<void>(resolve => probe.close(() => resolve()));
    const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--config', 'vite.config.ts', '--port', String(frontendPort), '--host', '127.0.0.1', '--strictPort'], {
      env: { ...process.env, VITE_API_BASE_URL: `http://127.0.0.1:${port}/api` }, stdio: 'ignore',
    });
    const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
    try {
      await vi.waitFor(async () => expect((await fetch(`http://127.0.0.1:${frontendPort}`)).status).toBe(200), { timeout: 15000 });
      const page = await browser.newPage();
      await page.addInitScript(({ token, id }) => {
        localStorage.setItem('tradex_auth_token', token);
        localStorage.setItem('tradex_auth_user', JSON.stringify({ id, fullName: 'admin Real Account', email: 'admin@mu.edu.et', role: 'ADMIN', status: 'APPROVED', verified: true }));
      }, { token: tokens.admin, id: ids.admin });
      let publishedId = '';
      // Realistic fixture: the upload pipeline rejects 1x1 placeholders.
      const productPng = await sharp({
        create: { width: 320, height: 240, channels: 3, background: { r: 240, g: 240, b: 240 } },
      })
        .png()
        .toBuffer();
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 1000 });
        await page.goto(`http://127.0.0.1:${frontendPort}/admin/index.html`, { waitUntil: 'domcontentloaded' });
        await page.locator('#admin-tab-btn-products').click();
        await page.locator('#btn-admin-toggle-add-product').click();
        await page.locator('#admin-new-seller-name').fill(`Seller ${width}`);
        await page.locator('#admin-new-title').fill(`Browser product ${width}`);
        await page.locator('#admin-new-price').fill('199.50');
        expect(await page.locator('#admin-new-spot').count()).toBe(0);
        await page.locator('#admin-new-image-file').setInputFiles({ name: 'product.png', mimeType: 'image/png', buffer: productPng });
        await page.locator('#admin-image-preview').waitFor({ state: 'visible' });
        await page.locator('#admin-new-seller-name').scrollIntoViewIfNeeded();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        const fieldsFit = await page.locator('#admin-add-product-form input, #admin-add-product-form select, #admin-add-product-form textarea').evaluateAll(fields => fields.every(field => {
          const rect = field.getBoundingClientRect();
          return rect.x >= 0 && rect.right <= innerWidth && rect.width >= 200;
        }));
        expect(fieldsFit).toBe(true);
        await page.screenshot({ path: `/tmp/tradex-admin-product-${width}.png`, fullPage: true });
        if (width === 1440) {
          await page.route('**/api/listings', route => route.request().method() === 'POST' ? route.abort() : route.continue(), { times: 1 });
          await page.locator('#admin-add-product-form button[type="submit"]').click();
          await vi.waitFor(async () => expect(await page.locator('#admin-add-product-form button[type="submit"]').isEnabled()).toBe(true));
          expect(await page.locator('#admin-new-seller-name').inputValue()).toBe(`Seller ${width}`);
          expect(await page.locator('#admin-new-title').inputValue()).toBe(`Browser product ${width}`);
          expect(await page.locator('#admin-add-product-panel').isVisible()).toBe(true);
        }
        const publication = page.waitForResponse(r => r.url().endsWith('/api/listings') && r.request().method() === 'POST');
        await page.locator('#admin-add-product-form button[type="submit"]').click();
        const result = await publication;
        expect(result.status()).toBe(201);
        const listing = await result.json();
        publishedId = listing.id;
        expect(listing.seller).toBe(`Seller ${width}`);
        expect(listing.img).toMatch(/\/uploads\/listings\//);
        const row = page.locator(`[data-prod-id="${listing.id}"]`);
        await row.waitFor({ state: 'visible' });
        expect(await row.count()).toBe(1);
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.locator('#admin-tab-btn-products').click();
        await page.locator(`[data-prod-id="${listing.id}"]`).waitFor({ state: 'visible' });
        expect((await request(server).get(`/api/listings/${listing.id}`)).body.seller).toBe(`Seller ${width}`);
      }
      const buyerPage = await browser.newPage({ viewport: { width: 390, height: 844 } });
      await buyerPage.addInitScript(({ token, id }) => {
        localStorage.setItem('tradex_auth_token', token);
        localStorage.setItem('tradex_auth_user', JSON.stringify({ id, fullName: 'Buyer Student', email: 'buyer@mu.edu.et', role: 'STUDENT', status: 'APPROVED', verified: true }));
      }, { token: tokens.buyer, id: ids.buyer });
      await buyerPage.goto(`http://127.0.0.1:${frontendPort}`, { waitUntil: 'domcontentloaded' });
      const card = buyerPage.locator(`.listing-card[data-id="${publishedId}"]`);
      await card.waitFor({ state: 'visible' });
      expect(await card.textContent()).toContain('Seller 390');
      await card.locator('.btn-open-item').click();
      expect(await buyerPage.locator('#modal-details-seller').textContent()).toBe('Seller 390');
      await buyerPage.locator('#btn-close-details').click();
      await card.locator('.btn-chat-post').click();
      await vi.waitFor(async () => expect(await buyerPage.locator('#active-chat-seller').textContent()).toBe('Seller 390'));
      await buyerPage.locator('#btn-chat-open-info').click();
      await buyerPage.locator('#btn-chat-trust').click();
      await vi.waitFor(async () => expect(await buyerPage.locator('body').textContent()).toContain('Seller name chosen for this listing.'));
    } finally { await browser.close(); vite.kill('SIGTERM'); }
  });
});
