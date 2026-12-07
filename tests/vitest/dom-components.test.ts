// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { within, fireEvent } from '@testing-library/dom';
import fs from 'node:fs';
import path from 'node:path';

vi.mock('../../src/config/env.ts', () => ({
  ENV: { apiBaseUrl: '', requestTimeoutMs: 60000 },
  isApiConfigured: () => false,
}));

import { initMarketplace } from '../../src/features/marketplace.ts';

function loadBodyFromHtml(relativeHtmlPath: string) {
  const html = fs.readFileSync(path.resolve(process.cwd(), relativeHtmlPath), 'utf8');
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  document.body.innerHTML = doc.body.innerHTML;
}

describe('DOM Component: Public Marketplace (src/features/marketplace.ts)', () => {
  beforeEach(() => {
    localStorage.clear();
    loadBodyFromHtml('index.html');
    Element.prototype.scrollIntoView = () => {};
  });

  it('renders initial campus listings and filters by category and search query', () => {
    const ctrl = initMarketplace();
    const grid = document.getElementById('listings-grid');
    expect(grid).not.toBeNull();
    expect(ctrl.getListings().length).toBeGreaterThan(0);

    const cards = grid!.querySelectorAll('.listing-card');
    expect(cards.length).toBe(ctrl.getListings().length);

    // Filter by Books category pill
    const booksPill = document.querySelector('[data-category="Books"]') as HTMLElement | null;
    expect(booksPill).not.toBeNull();
    fireEvent.click(booksPill!);

    const filteredCards = grid!.querySelectorAll('.listing-card');
    expect(filteredCards.length).toBeGreaterThan(0);
    expect(filteredCards.length).toBeLessThan(cards.length);

    // Reset to All and search for MacBook Pro
    const allPill = document.querySelector('[data-category="all"]') as HTMLElement | null;
    if (allPill) fireEvent.click(allPill);

    const searchInput = document.getElementById('search-input') as HTMLInputElement;
    expect(searchInput).not.toBeNull();
    fireEvent.input(searchInput, { target: { value: 'MacBook Pro' } });

    const macCards = grid!.querySelectorAll('.listing-card');
    expect(macCards.length).toBe(1);
    expect(within(grid!).getByText(/MacBook Pro 14/i)).toBeTruthy();
  });

  it('opens item detail modal when clicking Details and escapes HTML in new listings', () => {
    const ctrl = initMarketplace();
    ctrl.addListing({
      id: 'xss-test-1',
      title: '<img src=x onerror=alert(1)> Safe Title',
      category: 'Books',
      type: 'Buy / Sell',
      typeClass: 'type-sell',
      price: 200,
      priceLabel: '200 ETB',
      condition: 'Good',
      spot: 'Main Library',
      seller: 'Test Student',
      dept: 'CS',
      desc: '<script>window.__xss=true</script>Clean notes',
      img: '/images/products/book.png',
      saved: false,
    });

    const grid = document.getElementById('listings-grid')!;
    expect(grid.querySelector('img[src="x"]')).toBeNull();
    expect(grid.querySelector('script')).toBeNull();

    ctrl.openItemDetails('xss-test-1');
    const detailModal = document.getElementById('modal-details');
    expect(detailModal?.classList.contains('is-open')).toBe(true);
    expect((window as unknown as { __xss?: boolean }).__xss).toBeUndefined();
  });
});
