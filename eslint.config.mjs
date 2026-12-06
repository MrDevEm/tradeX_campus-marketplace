import js from '@eslint/js';

export default [
  {
    ignores: [
      'dist/**',
      'dist-admin/**',
      'node_modules/**',
      'coverage/**',
      'unslop-story/**',
      'tests/vitest/**',
      '**/*.ts',
    ],
  },
  js.configs.recommended,
];
