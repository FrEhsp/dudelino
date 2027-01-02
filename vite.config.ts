// Nur für die Tests (npm test). Das Linux-Programm baut gtk/baue.mjs; Web, Windows und Mac bauen die Dateien unter web/.
import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

export default defineConfig({
  plugins: [preact()],
  // Die Tests sehen alles, auch was nur das Programm am Computer kann.
  define: {
    __DESKTOP_BUILD__: 'true',
    __SOURCES_ENABLED__: 'true',
    __LOCAL_SOURCES__: 'true',
    __SOURCES_BUNDLED__: 'false',
    __DESK__: "''",
    __LOETPLAN__: "''",
  },
  test: { environment: 'node', include: ['tests/**/*.test.ts', 'web/tests/**/*.test.ts'] },
} as never);
