import { defineConfig } from 'prisma/config';

export default defineConfig({
  earlyAccess: true,
  seed: {
    run: 'node --import tsx prisma/seed.ts',
  },
});
