import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, '.'),
    },
  },
  test: {
    include: ['tests/vitest/**/*.test.ts'],
    testTimeout: 60000,
    hookTimeout: 60000,
    pool: 'forks',
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts', 'server/**/*.ts', 'admin/**/*.ts'],
      exclude: ['server/tests/**', '**/*.d.ts', 'src/types/**'],
      reporter: ['text', 'json-summary'],
    },
  },
});
