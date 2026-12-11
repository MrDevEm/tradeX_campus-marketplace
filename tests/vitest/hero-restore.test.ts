// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import fs from 'node:fs';
vi.mock('../../src/config/env', () => ({ isApiConfigured: () => false, ENV: { apiBaseUrl: '', requestTimeoutMs: 60000 } }));
import { initAdmin } from '../../src/features/admin';

beforeEach(() => {
  localStorage.clear();
  const doc = new DOMParser().parseFromString(fs.readFileSync('index.html', 'utf8'), 'text/html');
  document.body.innerHTML = doc.body.innerHTML;
});
afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); });
it('restores the original hero when this browser cached the discarded preview', () => {
  localStorage.setItem('tradex_hero_banner_config', JSON.stringify({ headline1: 'Good things deserve', headline2: 'another semester.', subline: 'Pass on last semester’s textbooks, find your next study setup, or swap something useful with your campus community.' }));
  initAdmin();
  expect(document.getElementById('headline-line-1')!.textContent).toBe('Buy, sell, and swap');
  expect(document.getElementById('headline-line-2')!.textContent).toBe('across your campus');
  expect(document.getElementById('subline')!.textContent).toBe('Textbooks, electronics, and dorm gear traded in ETB with in-person campus pickup');
  expect(JSON.parse(localStorage.getItem('tradex_hero_banner_config')!).headline1).toBe('Buy, sell, and swap');
});
it('preserves an intentionally customized banner', () => {
  localStorage.setItem('tradex_hero_banner_config', JSON.stringify({ headline1: 'Semester sale', headline2: 'Your books, your price', subline: 'Custom announcement' }));
  initAdmin();
  expect(document.getElementById('headline-line-1')!.textContent).toBe('Semester sale');
  expect(document.getElementById('subline')!.textContent).toBe('Custom announcement');
});
