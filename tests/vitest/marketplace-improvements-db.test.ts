import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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
  process.env.JWT_SECRET = 'marketplace-improvements-isolated-secret';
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

describe('Marketplace improvements with PostgreSQL, HTTP and WebSockets', () => {
  it('persists stock and pricing, closes empty stock, validates values and restocks atomically', async () => {
    const created = await api('admin', 'post', '/api/listings').send({ ...payload, quantity: 3, priceUnit: 'BUNDLE', publicContact: 'shop@example.com' });
    expect(created.status).toBe(201);
    const id = created.body.id;
    expect((await request(server).get(`/api/listings/${id}`)).body).toMatchObject({ quantity: 3, priceUnit: 'BUNDLE', publicContact: 'shop@example.com' });
    expect((await api('buyer', 'patch', `/api/listings/${id}`).send({ quantity: 1 })).status).toBe(403);
    for (const quantity of [-1, 1.5, 10000]) expect((await api('admin', 'patch', `/api/listings/${id}`).send({ quantity })).status).toBe(400);
    expect((await api('admin', 'patch', `/api/listings/${id}`).send({ quantity: 1 })).body).toMatchObject({ status: 'ACTIVE', quantity: 1 });
    expect((await api('admin', 'patch', `/api/listings/${id}`).send({ quantity: 0 })).body).toMatchObject({ status: 'SOLD', quantity: 0, sold: true });
    expect((await api('admin', 'patch', `/api/listings/${id}`).send({ status: 'ACTIVE' })).status).toBe(400);
    expect((await api('admin', 'patch', `/api/listings/${id}`).send({ quantity: 4 })).body).toMatchObject({ quantity: 4, status: 'ACTIVE' });
    expect((await api('admin', 'patch', `/api/listings/${id}`).send({ status: 'SOLD' })).body).toMatchObject({ quantity: 0, status: 'SOLD' });
    expect((await api('admin', 'post', '/api/listings').send({ ...payload, quantity: 0 })).status).toBe(400);
    expect((await api('admin', 'post', '/api/listings').send({ ...payload, priceUnit: 'INVALID' })).status).toBe(400);
    const events = await connect();
    events.socket.send(JSON.stringify({ type: 'subscribe', channel: 'public-marketplace' }));
    await vi.waitFor(() => expect(events.events.some(e => e.event === 'subscribed')).toBe(true));
    await api('admin', 'patch', `/api/listings/${id}`).send({ quantity: 2, status: 'ACTIVE' });
    await vi.waitFor(() => expect(events.events.some(e => e.event === 'listing-updated' && e.data.quantity === 2)).toBe(true));
  });

  it('persists the ordered gallery and prevents empty or excessive photo arrays', async () => {
    const images = ['/images/listings/college-textbooks.jpg', '/images/listings/citizen-watch.jpg', '/images/listings/chocolate-pack.jpg'];
    const created = await api('admin', 'post', '/api/listings').send({ ...payload, images });
    const id = created.body.id;
    expect(created.body).toMatchObject({ images, img: images[0] });
    const reordered = [images[2], images[0]];
    await api('admin', 'patch', `/api/listings/${id}`).send({ images: reordered });
    expect((await request(server).get(`/api/listings/${id}`)).body).toMatchObject({ images: reordered, img: images[2] });
    expect((await api('admin', 'patch', `/api/listings/${id}`).send({ images: [] })).status).toBe(400);
    expect((await api('admin', 'post', '/api/listings').send({ ...payload, images: Array(6).fill(images[0]) })).status).toBe(400);
  });

  it('keeps public seller identities separate and exposes only explicitly shared contact details', async () => {
    const main = await api('admin', 'post', '/api/listings').send({ ...payload, publicSellerName: 'Identity A', publicContact: 'Optional public contact' });
    const matching = await api('admin', 'post', '/api/listings').send({ ...payload, publicSellerName: 'Identity A' });
    const otherAlias = await api('admin', 'post', '/api/listings').send({ ...payload, publicSellerName: 'Identity B' });
    const differentOwner = await api('superadmin', 'post', '/api/listings').send({ ...payload, publicSellerName: 'Identity A' });
    const data = (await request(server).get(`/api/listings/${main.body.id}/seller`)).body;
    expect(data).toMatchObject({ displayName: 'Identity A', publicContact: 'Optional public contact', verifiedStudent: false, department: null });
    const otherIds = data.otherListings.map((listing: { id: string }) => listing.id);
    expect(otherIds).toContain(matching.body.id);
    expect(otherIds).not.toContain(otherAlias.body.id);
    expect(otherIds).not.toContain(differentOwner.body.id);
    expect(JSON.stringify(data)).not.toContain('admin@mu.edu.et');
    expect((await request(server).get(`/api/listings/${matching.body.id}/seller`)).body.publicContact).toBeNull();
    await api('admin', 'patch', `/api/listings/${matching.body.id}`).send({ quantity: 0 });
    expect((await request(server).get(`/api/listings/${main.body.id}/seller`)).body.otherListings).toHaveLength(0);
  });

  it('synchronizes read state across devices and rejects unrelated readers', async () => {
    const listing = await api('admin', 'post', '/api/listings').send(payload);
    const conversation = await api('buyer', 'post', '/api/conversations').send({ listingId: listing.body.id });
    const id = conversation.body.id;
    const viewer = await connect('buyer');
    await api('admin', 'post', `/api/conversations/${id}/messages`).send({ text: 'First unread message' });
    await api('admin', 'post', `/api/conversations/${id}/messages`).send({ text: 'Second unread message' });
    const before = await api('buyer', 'get', '/api/conversations');
    expect(before.body.data.find((conv: { id: string }) => conv.id === id).unreadCount).toBe(2);
    expect((await api('superadmin', 'post', `/api/conversations/${id}/read`).send({})).status).toBe(404);
    expect((await api('buyer', 'post', `/api/conversations/${id}/read`).send({})).status).toBe(200);
    await vi.waitFor(() => expect(viewer.events.some(e => e.event === 'conversation-read' && e.data.conversationId === id)).toBe(true));
    expect((await api('buyer', 'get', '/api/conversations')).body.data.find((conv: { id: string }) => conv.id === id).unreadCount).toBe(0);
    expect(await db.chatMessage.count({ where: { conversationId: id, read: false } })).toBe(0);
  });

  it('renders compact mobile cards, publishes multiple photos, preserves edits, and restores shareable links', async () => {
    const { chromium } = await import('playwright');
    const probe = http.createServer();
    await new Promise<void>(resolve => probe.listen(0, '127.0.0.1', resolve));
    const frontendPort = (probe.address() as { port: number }).port;
    await new Promise<void>(resolve => probe.close(() => resolve()));
    const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(frontendPort), '--host', '127.0.0.1', '--strictPort'], {
      env: { ...process.env, VITE_API_BASE_URL: `http://127.0.0.1:${port}/api` }, stdio: 'ignore',
    });
    const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
    try {
      await vi.waitFor(async () => expect((await fetch(`http://127.0.0.1:${frontendPort}`)).status).toBe(200), { timeout: 15000 });
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      const pageErrors: string[] = [];
      page.on('pageerror', error => pageErrors.push(error.message));
      await page.addInitScript(({ token, id }) => {
        localStorage.setItem('tradex_auth_token', token);
        localStorage.setItem('tradex_auth_user', JSON.stringify({ id, fullName: 'Buyer Student', email: 'buyer@mu.edu.et', role: 'STUDENT', status: 'APPROVED', verified: true }));
      }, { token: tokens.buyer, id: ids.buyer });
      await page.goto(`http://127.0.0.1:${frontendPort}`, { waitUntil: 'domcontentloaded' });
      await page.locator('.listing-card').first().waitFor();
      for (const width of [360, 390, 430, 640, 1440]) {
        await page.setViewportSize({ width, height: 1000 });
        await page.locator('#listings-grid').scrollIntoViewIfNeeded();
        const cards = page.locator('.listing-card');
        const first = (await cards.nth(0).boundingBox())!, second = (await cards.nth(1).boundingBox())!;
        if (width <= 640) { expect(Math.abs(first.y - second.y)).toBeLessThan(2); expect(second.x).toBeGreaterThan(first.x); }
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        expect((await cards.first().locator('.btn-open-item').boundingBox())!.height).toBeGreaterThanOrEqual(width <= 640 ? 44 : 30);
        await page.screenshot({ path: `/tmp/tradex-marketplace-${width}.png`, fullPage: false });
      }
      await page.setViewportSize({ width: 390, height: 844 });
      await page.evaluate(() => document.documentElement.style.fontSize = '32px');
      const largeTextCards = page.locator('.listing-card');
      expect((await largeTextCards.nth(1).boundingBox())!.y).toBeGreaterThan((await largeTextCards.nth(0).boundingBox())!.y);
      await page.evaluate(() => document.documentElement.style.fontSize = '');
      await page.locator('#btn-post-listing-feed').click();
      await page.locator('#create-title').fill('Photo batch product');
      await page.locator('#create-price').fill('125.50');
      await page.locator('#create-quantity').fill('3');
      await page.locator('#create-public-contact').fill('Chosen contact only');
      await page.locator('#create-image-file').setInputFiles(['public/images/listings/college-textbooks.jpg', 'public/images/listings/citizen-watch.jpg']);
      await page.locator('#create-photo-list .photo-editor-item').nth(1).waitFor();
      expect(await page.locator('#create-photo-list .photo-editor-item').count()).toBe(2);
      await page.locator('#create-photo-list [data-photo-action="primary"]').nth(1).click();
      const publication = page.waitForResponse(response => response.url().endsWith('/api/listings') && response.request().method() === 'POST');
      await page.locator('#form-create-listing button[type="submit"]').click();
      const result = await publication;
      expect(result.status()).toBe(201);
      const saved = await result.json();
      expect(saved.images).toHaveLength(2);
      expect(saved.quantity).toBe(3);
      await page.locator(`.listing-card[data-id="${saved.id}"] .btn-open-item`).click();
      await page.locator('[data-gallery-index="1"]').waitFor();
      await page.locator('[data-gallery-index="1"]').click();
      expect(await page.locator('#modal-details-img').getAttribute('src')).toBe(saved.images[1]);
      expect(await page.locator('#listing-stock').textContent()).toContain('3 available');
      expect(await page.locator('#btn-report-listing').isVisible()).toBe(false);
      await vi.waitFor(async () => expect(await page.locator('#listing-seller-profile').textContent()).toContain('Chosen contact only'));
      await page.screenshot({ path: '/tmp/tradex-gallery-mobile.png', fullPage: false });
      expect(await page.locator('#create-photo-list .photo-editor-item').count()).toBe(0);
      const link = page.url();
      expect(new URL(link).searchParams.get('listing')).toBe(saved.id);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('#modal-details.is-open').waitFor();
      expect(await page.locator('#modal-details-heading').textContent()).toBe('Photo batch product');
      await page.goBack();
      await page.locator('#modal-details.is-open').waitFor({ state: 'hidden' });
      await page.goForward();
      await page.locator('#modal-details.is-open').waitFor();
      await page.locator('#btn-close-details').click();
      await page.locator('#btn-user-session').click();
      await page.locator('#user-menu-my-listings').click();
      await page.locator(`.dash-edit-btn[data-id="${saved.id}"]`).click();
      expect(await page.locator('#create-photo-list .photo-editor-item').count()).toBe(2);
      await page.locator('#create-photo-list [data-photo-action="remove"]').nth(1).click();
      await page.locator('#create-quantity').fill('2');
      const edit = page.waitForResponse(response => response.url().endsWith(`/api/listings/${saved.id}`) && response.request().method() === 'PATCH');
      await page.locator('#form-create-listing button[type="submit"]').click();
      expect((await edit).status()).toBe(200);
      const persisted = await db.listing.findUniqueOrThrow({ where: { id: saved.id } });
      expect(persisted.images).toEqual([saved.images[0]]);
      expect(persisted.quantity).toBe(2);
      // Cold links also load listings outside the first feed page.
      const old = await db.listing.create({ data: { title: 'Old shared listing', sellerId: ids.admin, price: 20, category: 'Books', campusSpot: 'Library', description: '', images: [], createdAt: new Date('2020-01-01') } });
      for (let n = 0; n < 21; n++) await db.listing.create({ data: { title: `Feed listing ${n}`, sellerId: ids.admin, price: n, category: 'Books', campusSpot: 'Library', description: '', images: [] } });
      await page.goto(`http://127.0.0.1:${frontendPort}/?listing=${old.id}`, { waitUntil: 'domcontentloaded' });
      await page.locator('#modal-details.is-open').waitFor();
      expect(await page.locator('#modal-details-heading').textContent()).toBe('Old shared listing');
      // Two live mobile devices: loading the homepage/inbox does not consume unread messages.
      const unreadListing = await api('admin', 'post', '/api/listings').send({ ...payload, title: 'Unread synchronization listing' });
      const unreadConversation = await api('buyer', 'post', '/api/conversations').send({ listingId: unreadListing.body.id });
      expect(unreadListing.status).toBe(201);
      expect(unreadConversation.status).toBe(201);
      const conversationId = unreadConversation.body.id;
      await page.goto(`http://127.0.0.1:${frontendPort}`, { waitUntil: 'domcontentloaded' });
      const secondDevice = await browser.newPage({ viewport: { width: 390, height: 844 } });
      await secondDevice.addInitScript(({ token, id }) => {
        localStorage.setItem('tradex_auth_token', token);
        localStorage.setItem('tradex_auth_user', JSON.stringify({ id, fullName: 'Buyer Student', email: 'buyer@mu.edu.et', role: 'STUDENT', status: 'APPROVED', verified: true }));
      }, { token: tokens.buyer, id: ids.buyer });
      secondDevice.on('pageerror', error => pageErrors.push(error.message));
      await secondDevice.goto(`http://127.0.0.1:${frontendPort}`, { waitUntil: 'domcontentloaded' });
      for (const device of [page, secondDevice]) {
        await vi.waitFor(async () => { expect(pageErrors).toEqual([]); expect(await device.locator(`.conv-item[data-cid="${conversationId}"]`).count()).toBe(1); }, { timeout: 10000 });
      }
      const unreadMessage = await api('admin', 'post', `/api/conversations/${conversationId}/messages`).send({ text: 'Read this on one device' });
      for (const device of [page, secondDevice]) {
        await vi.waitFor(async () => expect(await device.locator('#chat-filter-unread').textContent()).toBe('Unread (1)'));
      }
      expect((await db.chatMessage.findUniqueOrThrow({ where: { id: unreadMessage.body.id } })).read).toBe(false);
      for (const device of [page, secondDevice]) {
        await device.locator('#btn-user-session').click();
        await device.locator('#user-menu-profile').click();
        await device.locator('[data-dash-tab="messages"]').click();
        await device.locator('#chat-filter-unread').click();
        await device.locator(`.conv-item[data-cid="${conversationId}"]`).waitFor({ state: 'visible' });
      }
      expect((await db.chatMessage.findUniqueOrThrow({ where: { id: unreadMessage.body.id } })).read).toBe(false);
      await secondDevice.locator(`.conv-item[data-cid="${conversationId}"]`).click();
      await vi.waitFor(async () => expect(await page.locator('#chat-filter-unread').textContent()).toBe('Unread (0)'));
      await vi.waitFor(async () => expect(await secondDevice.locator('#chat-filter-unread').textContent()).toBe('Unread (0)'));
      expect((await db.chatMessage.findUniqueOrThrow({ where: { id: unreadMessage.body.id } })).read).toBe(true);
      await secondDevice.screenshot({ path: '/tmp/tradex-unread-mobile.png', fullPage: false });

    } finally { await browser.close(); vite.kill('SIGTERM'); }
  }, 120000);
});
