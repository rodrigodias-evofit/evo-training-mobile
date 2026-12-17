import { defineConfig, devices } from '@playwright/test';

// Roda contra a exportação web e a API de mentira. Um navegador por vez.
export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  use: { ...devices['Pixel 7'], baseURL: 'http://127.0.0.1:4313', locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' },
  webServer: [
    { command: 'node e2e/mock-api.mjs', url: 'http://127.0.0.1:4316/healthz', reuseExistingServer: false },
    { command: 'node e2e/serve-dist.mjs', url: 'http://127.0.0.1:4313', reuseExistingServer: false },
  ],
});
