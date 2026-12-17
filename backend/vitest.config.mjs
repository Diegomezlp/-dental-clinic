import { defineConfig } from 'vitest/config';

// Las pruebas usan SU PROPIA base de datos (nunca la de produccion). Ver tests/globalSetup.mjs.
export default defineConfig({
  test: {
    include: ['tests/**/*.test.js'],
    globalSetup: ['./tests/globalSetup.mjs'],
    setupFiles: ['./tests/setup.js'],
    // Un archivo a la vez: todos comparten la misma base de pruebas
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 180000
  }
});
