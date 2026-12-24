import { defineConfig } from '@playwright/test';

const baseURL = process.env.COURTAI_E2E_URL || 'http://127.0.0.1:3197';
export default defineConfig({
  testDir: './tests/browser',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL,
    actionTimeout: 15_000,
    trace: 'retain-on-failure',
    launchOptions: { executablePath: process.env.COURTAI_E2E_CHROMIUM || undefined },
  },
  webServer: process.env.COURTAI_E2E_URL ? undefined : {
    command: 'npm run dev -- --hostname 127.0.0.1 --port 3197',
    url: baseURL + '/auction-distribution',
    timeout: 120_000,
    reuseExistingServer: false,
  },
});
