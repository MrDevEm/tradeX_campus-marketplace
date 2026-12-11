import fs from 'node:fs';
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
function api(name: string, method: 'get' | 'post' | 'patch' | 'delete', path: string) {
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
  process.env.JWT_SECRET = 'listing-fixes-isolated-secret';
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

describe('Saved persistence, explicit listing types and private exchange locations', () => {
  it.each([
    ['Buy / Sell', 'SELL', 200, 'Buy / Sell', '200 ETB'],
    ['Buy/Sell', 'SELL', 0, 'Buy / Sell', '0 ETB'],
    ['Swap', 'SWAP', 900, 'Swap', 'Swap'],
    ['Giveaway', 'GIVEAWAY', 900, 'Giveaway', 'Free'],
  ])('round-trips %s without deriving its type from price', async (type, storedType, price, visibleType, priceLabel) => {
    const response = await api('admin', 'post', '/api/listings').send({ ...payload, title: `Type ${type}`, type, price, desc: type === 'Swap' ? 'Swap for another book' : '' });
    expect(response.status).toBe(201);
    const amount = storedType === 'SWAP' || storedType === 'GIVEAWAY' ? 0 : price;
    expect(response.body).toMatchObject({ type: visibleType, price: amount, priceLabel });
    const stored = await db.listing.findUniqueOrThrow({ where: { id: response.body.id } });
    expect(stored.type).toBe(storedType);
    expect(Number(stored.price)).toBe(amount);
    expect((await request(server).get(`/api/listings/${stored.id}`)).body.type).toBe(visibleType);
  });

  it('validates merged editing terms and keeps Swap separate in filters and closure', async () => {
    const created = await api('admin', 'post', '/api/listings').send({ ...payload, desc: '' });
    const id = created.body.id;
    expect((await api('admin', 'patch', `/api/listings/${id}`).send({ type: 'Swap' })).status).toBe(400);
    expect((await api('admin', 'patch', `/api/listings/${id}`).send({ type: 'Swap', desc: 'Want a different edition' })).body).toMatchObject({ type: 'Swap', price: 0 });
    expect((await api('admin', 'patch', `/api/listings/${id}`).send({ desc: ' ' })).status).toBe(400);
    expect((await api('admin', 'patch', `/api/listings/${id}`).send({ price: 999 })).body.price).toBe(0);
    const free = await api('admin', 'post', '/api/listings').send({ ...payload, type: 'Giveaway', desc: '' });
    const freeItems = (await request(server).get('/api/listings?type=Giveaway')).body.data;
    expect(freeItems.some((item: { id: string }) => item.id === free.body.id)).toBe(true);
    expect(freeItems.some((item: { id: string }) => item.id === id)).toBe(false);
    expect((await api('admin', 'post', `/api/listings/${id}/close`).send({})).body.status).toBe('SWAPPED');
    expect((await api('admin', 'post', `/api/listings/${free.body.id}/close`).send({})).body.status).toBe('GIVEN_AWAY');
    const zeroSale = await api('admin', 'post', '/api/listings').send({ ...payload, type: 'SELL', price: 0 });
    expect((await api('admin', 'post', `/api/listings/${zeroSale.body.id}/close`).send({})).body.status).toBe('SOLD');
    for (const body of [{ type: 'Swap', desc: '' }, { type: 'UNKNOWN' }, { type: 'SELL', price: -2 }, { type: 'SELL', price: 'bad' }]) {
      expect((await api('admin', 'post', '/api/listings').send({ ...payload, ...body })).status).toBe(400);
    }
  });

  it('never assigns or exposes new or legacy listing locations, while retaining private chat', async () => {
    const location = 'Private exchange location 987';
    const created = await api('admin', 'post', '/api/listings').send({ ...payload, spot: location, campusSpot: location });
    expect(created.status).toBe(201);
    expect(created.body).not.toHaveProperty('spot');
    expect(created.body).not.toHaveProperty('campusSpot');
    expect((await db.listing.findUniqueOrThrow({ where: { id: created.body.id } })).campusSpot).toBeNull();
    await db.listing.update({ where: { id: created.body.id }, data: { campusSpot: location } });
    expect(JSON.stringify((await request(server).get(`/api/listings/${created.body.id}`)).body)).not.toContain(location);
    expect((await request(server).get(`/api/listings?q=${encodeURIComponent(location)}`)).body.data).toHaveLength(0);
    const conversation = await api('buyer', 'post', '/api/conversations').send({ listingId: created.body.id });
    expect(conversation.status).toBe(201);
    expect(JSON.stringify(conversation.body)).not.toContain(location);
    const text = 'Can we agree on an exchange location here in chat?';
    expect((await api('buyer', 'post', `/api/conversations/${conversation.body.id}/messages`).send({ text })).status).toBe(201);
    expect((await api('admin', 'get', `/api/conversations/${conversation.body.id}/messages`)).body.data[0].text).toBe(text);
  });

  it('persists removals through both APIs, keeps counts and devices synchronized, and isolates accounts', async () => {
    const listing = await api('admin', 'post', '/api/listings').send(payload);
    const id = listing.body.id;
    const buyer = await connect('buyer'), outsider = await connect('superadmin');
    const saved = await Promise.all([1, 2].map(() => api('buyer', 'post', '/api/saved-listings').send({ listingId: id })));
    expect(saved.every(result => result.status === 201)).toBe(true);
    expect(await db.savedListing.count({ where: { userId: ids.buyer, listingId: id } })).toBe(1);
    await api('superadmin', 'post', '/api/saved-listings').send({ listingId: id });
    await vi.waitFor(() => expect(outsider.events.some(event => event.event === 'saved-items-changed')).toBe(true));
    const outsiderEventsBefore = outsider.events.filter(event => event.event === 'saved-items-changed').length;
    const removed = await api('buyer', 'patch', `/api/listings/${id}/save`).send({ saved: false });
    expect(removed.body).toMatchObject({ saved: false, listingId: id, savedItemsCount: 0 });
    expect((await api('buyer', 'get', '/api/saved-listings')).body.data).toHaveLength(0);
    expect((await api('buyer', 'get', '/api/dashboard/summary')).body.savedItemsCount).toBe(0);
    expect(await db.savedListing.count({ where: { userId: ids.buyer } })).toBe(0);
    expect(await db.savedListing.count({ where: { userId: ids.superadmin } })).toBe(1);
    await vi.waitFor(() => expect(buyer.events.some(event => event.event === 'saved-items-changed')).toBe(true));
    expect(outsider.events.filter(event => event.event === 'saved-items-changed')).toHaveLength(outsiderEventsBefore);
    const { signAccessToken } = await import('../../server/services/token.service');
    tokens.buyer = signAccessToken(await db.user.findUniqueOrThrow({ where: { id: ids.buyer } }));
    expect((await api('buyer', 'get', '/api/saved-listings')).body.data).toEqual([]);
    expect((await api('buyer', 'delete', `/api/saved-listings/${id}`)).body.savedItemsCount).toBe(0);
    await api('buyer', 'patch', `/api/listings/${id}/save`).send({ saved: true });
    expect((await api('buyer', 'delete', `/api/saved-listings/${id}`)).body).toMatchObject({ saved: false, savedItemsCount: 0 });
  });
  it('applies the enum and data migrations without converting old Swaps into Giveaways', async () => {
    await db.$executeRawUnsafe(`CREATE TYPE "LegacyListingType" AS ENUM ('BUY', 'SELL', 'SWAP')`);
    await db.$executeRawUnsafe(`CREATE TABLE "LegacyListing" ("id" SERIAL PRIMARY KEY, "type" "LegacyListingType", "price" DECIMAL, "campusSpot" TEXT NOT NULL DEFAULT 'Main Library Plaza')`);
    try {
      await db.$executeRawUnsafe(`INSERT INTO "LegacyListing" ("type", "price") VALUES ('SWAP', 0), ('SWAP', 250), ('SELL', 0), ('SELL', 10)`);
      for (const migration of ['20261211143000_add_giveaway_listing_type', '20261211143100_remove_public_listing_locations']) {
        const sql = fs.readFileSync(`prisma/migrations/${migration}/migration.sql`, 'utf8').replaceAll('"ListingType"', '"LegacyListingType"').replaceAll('"Listing"', '"LegacyListing"');
        for (const statement of sql.split(';').filter(part => part.trim())) await db.$executeRawUnsafe(statement);
      }
      const rows = await db.$queryRawUnsafe<Array<{ type: string; price: number; campusSpot: string | null }>>(`SELECT "type"::text, "price"::float8 AS price, "campusSpot" FROM "LegacyListing" ORDER BY "id"`);
      expect(rows.map(row => row.type)).toEqual(['SWAP', 'SWAP', 'GIVEAWAY', 'SELL']);
      expect(rows.map(row => row.price)).toEqual([0, 0, 0, 10]);
      expect(rows.every(row => row.campusSpot === null)).toBe(true);
      await db.$executeRawUnsafe(`INSERT INTO "LegacyListing" ("type", "price") VALUES ('SELL', 20)`);
      expect((await db.$queryRawUnsafe<Array<{ campusSpot: string | null }>>(`SELECT "campusSpot" FROM "LegacyListing" ORDER BY "id" DESC LIMIT 1`))[0].campusSpot).toBeNull();
    } finally {
      await db.$executeRawUnsafe('DROP TABLE "LegacyListing"');
      await db.$executeRawUnsafe('DROP TYPE "LegacyListingType"');
    }
  });

  it('synchronizes saved lists immediately across mobile and desktop, including reload and actual logout/login', async () => {
    const { chromium } = await import('playwright');
    const { hashPassword } = await import('../../server/services/password.service');
    await db.user.update({ where: { id: ids.buyer }, data: { passwordHash: await hashPassword('TestPassword123!') } });
    const old = await db.listing.create({ data: { sellerId: ids.admin, title: 'Saved outside the first feed page', category: 'Books', price: 25, description: '', images: [], createdAt: new Date('2020-01-01') } });
    for (let i = 0; i < 21; i++) await db.listing.create({ data: { sellerId: ids.admin, title: `Recent book ${i}`, category: 'Books', price: i + 1, description: '', images: [] } });
    const recent = await api('admin', 'post', '/api/listings').send({ ...payload, title: 'Second saved book' });
    await api('buyer', 'post', '/api/saved-listings').send({ listingId: old.id });
    await api('buyer', 'post', '/api/saved-listings').send({ listingId: recent.body.id });
    const probe = http.createServer();
    await new Promise<void>(resolve => probe.listen(0, '127.0.0.1', resolve));
    const frontendPort = (probe.address() as { port: number }).port;
    await new Promise<void>(resolve => probe.close(() => resolve()));
    const base = `http://127.0.0.1:${frontendPort}`;
    const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(frontendPort), '--host', '127.0.0.1', '--strictPort'], {
      env: { ...process.env, VITE_API_BASE_URL: `http://127.0.0.1:${port}/api` }, stdio: 'ignore',
    });
    const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
    try {
      await vi.waitFor(async () => expect((await fetch(base)).status).toBe(200), { timeout: 15000 });
      const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
      const desktop = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
      const openSaved = async (page: typeof mobile, small: boolean) => {
        await page.locator('#btn-user-session').click();
        await page.locator('#user-menu-profile').click();
        await page.locator(small ? '[data-dash-tab="saved"]' : '#dash-nav-saved').click();
      };
      for (const page of [mobile, desktop]) {
        await page.addInitScript(({ token, id }) => {
          // Initialize once; subsequent navigations must retain the real login/logout state.
          if (!sessionStorage.getItem('test-initial-session')) {
            sessionStorage.setItem('test-initial-session', 'yes');
            localStorage.setItem('tradex_auth_token', token);
            localStorage.setItem('tradex_auth_user', JSON.stringify({ id, fullName: 'Buyer Student', email: 'buyer@mu.edu.et', role: 'STUDENT', status: 'APPROVED', verified: true }));
          }
        }, { token: tokens.buyer, id: ids.buyer });
        await page.goto(base, { waitUntil: 'domcontentloaded' });
        await vi.waitFor(async () => expect(await page.locator('#dash-nav-saved-label').textContent()).toBe('Saved Items (2)'), { timeout: 10000 });
      }
      await openSaved(mobile, true); await openSaved(desktop, false);
      expect(await mobile.locator('.dash-view-saved-btn').count()).toBe(2);
      expect(await mobile.locator(`.listing-card[data-id="${old.id}"]`).count()).toBe(0);
      // A network failure restores the optimistic list/count and leaves the database untouched.
      await mobile.route(`**/api/listings/${recent.body.id}/save`, route => route.abort(), { times: 1 });
      await mobile.locator(`.dash-remove-saved-btn[data-id="${recent.body.id}"]`).click();
      await vi.waitFor(async () => expect(await mobile.locator('#dash-nav-saved-label').textContent()).toBe('Saved Items (2)'), { timeout: 10000 });
      expect(await db.savedListing.count({ where: { userId: ids.buyer } })).toBe(2);
      // Hold the real HTTP request to prove the view updates before the database responds.
      let release!: () => void;
      const gate = new Promise<void>(resolve => { release = resolve; });
      await mobile.route(`**/api/listings/${old.id}/save`, async route => { await gate; await route.continue(); }, { times: 1 });
      await mobile.locator(`.dash-view-saved-btn[data-id="${old.id}"]`).click();
      await mobile.locator('#modal-details.is-open').waitFor();
      await mobile.locator('#btn-bookmark-item').click();
      expect(await mobile.locator('#dash-nav-saved-label').textContent()).toBe('Saved Items (1)');
      expect(await db.savedListing.count({ where: { userId: ids.buyer, listingId: old.id } })).toBe(1);
      release();
      await vi.waitFor(async () => expect(await desktop.locator('#dash-nav-saved-label').textContent()).toBe('Saved Items (1)'), { timeout: 10000 });
      await mobile.locator('#btn-close-details').click();
      await mobile.locator(`.dash-remove-saved-btn[data-id="${recent.body.id}"]`).click();
      expect(await mobile.locator('#dash-nav-saved-label').textContent()).toBe('Saved Items (0)');
      expect(await mobile.locator('#dash-saved-wrap').textContent()).toContain('No saved items yet');
      await vi.waitFor(async () => expect(await desktop.locator('#dash-saved-wrap').textContent()).toContain('No saved items yet'), { timeout: 10000 });
      await vi.waitFor(async () => expect(await db.savedListing.count({ where: { userId: ids.buyer } })).toBe(0), { timeout: 10000 });
      if (await mobile.locator('.tradex-toast-close').isVisible()) await mobile.locator('.tradex-toast-close').click();
      await mobile.screenshot({ path: '/tmp/tradex-saved-empty-mobile.png', fullPage: false });
      await desktop.screenshot({ path: '/tmp/tradex-saved-empty-desktop.png', fullPage: false });
      await mobile.reload({ waitUntil: 'domcontentloaded' });
      await openSaved(mobile, true);
      await vi.waitFor(async () => expect(await mobile.locator('#dash-nav-saved-label').textContent()).toBe('Saved Items (0)'), { timeout: 10000 });
      expect(await mobile.locator('#dash-saved-wrap').textContent()).toContain('No saved items yet');
      await mobile.locator('#dash-browse-from-saved').click();
      await mobile.locator('#btn-user-session').click();
      await mobile.locator('#btn-logout').click();
      await vi.waitFor(async () => expect(await mobile.evaluate(() => localStorage.getItem('tradex_auth_token'))).toBeNull(), { timeout: 10000 });
      await mobile.setViewportSize({ width: 1440, height: 1000 });
      await mobile.locator('#btn-login').click();
      await mobile.locator('#form-login input[type="email"]').fill('buyer@mu.edu.et');
      await mobile.locator('#form-login input[type="password"]').fill('TestPassword123!');
      await mobile.locator('#form-login button[type="submit"]').click();
      await mobile.locator('#modal-auth.is-open').waitFor({ state: 'hidden' });
      await openSaved(mobile, false);
      await vi.waitFor(async () => expect(await mobile.locator('#dash-nav-saved-label').textContent()).toBe('Saved Items (0)'), { timeout: 10000 });
      expect(await mobile.locator('#dash-saved-wrap').textContent()).toContain('No saved items yet');
      // Publish every type through the real student form; zero-price types never submit a location.
      for (const [type, storedType, label, width] of [
        ['Buy / Sell', 'SELL', '73 ETB', 1440], ['Giveaway', 'GIVEAWAY', 'Free', 390], ['Swap', 'SWAP', 'Swap', 390],
      ] as const) {
        await mobile.setViewportSize({ width, height: 1000 });
        await mobile.goto(base, { waitUntil: 'domcontentloaded' });
        await mobile.locator('#btn-post-listing-feed').click();
        await mobile.locator('#create-title').fill(`Browser ${type} listing`);
        await mobile.locator('#create-type').selectOption(type);
        const price = mobile.locator('#create-price'), desc = mobile.locator('#create-desc');
        expect(await price.isDisabled()).toBe(type !== 'Buy / Sell');
        expect(await price.isVisible()).toBe(type === 'Buy / Sell');
        expect(await desc.getAttribute('aria-required')).toBe(String(type === 'Swap'));
        if (type === 'Buy / Sell') await price.fill('73');
        else expect(await price.inputValue()).toBe('0');
        if (type === 'Swap') {
          expect(await mobile.locator('#form-create-listing').evaluate(form => (form as HTMLFormElement).checkValidity())).toBe(false);
          await desc.fill('Swap for another edition');
        }
        const publishing = mobile.waitForResponse(response => response.url().endsWith('/api/listings') && response.request().method() === 'POST');
        await mobile.locator('#form-create-listing button[type="submit"]').click();
        const response = await publishing;
        expect(response.status()).toBe(201);
        const posted = await response.json();
        expect(posted).toMatchObject({ type, priceLabel: label });
        const requestBody = response.request().postDataJSON();
        expect(requestBody).not.toHaveProperty('spot'); expect(requestBody).not.toHaveProperty('campusSpot');
        const persisted = await db.listing.findUniqueOrThrow({ where: { id: posted.id } });
        expect(persisted.type).toBe(storedType);
        expect(persisted.campusSpot).toBeNull();
        const card = mobile.locator(`.listing-card[data-id="${posted.id}"]`);
        await card.waitFor();
        expect(await card.locator('.listing-price').textContent()).toBe(label);
        expect(await card.locator('.listing-meeting-spot').count()).toBe(0);
        if (type === 'Swap') {
          await card.locator('.btn-open-item').click();
          expect(await mobile.locator('#modal-details').textContent()).not.toContain('Main Library Plaza');
          await mobile.screenshot({ path: '/tmp/tradex-swap-mobile.png', fullPage: false, animations: 'disabled' });
        }
      }
    } finally { await browser.close(); vite.kill('SIGTERM'); }
  }, 120000);

});
