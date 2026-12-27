import { defineConfig, devices } from '@playwright/test';

// Against a running app, such as the live one: E2E_URL=https://your-app npm run e2e
const url = process.env.E2E_URL?.replace(/\/$/, '');
const local = 'http://127.0.0.1:3300';

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.e2e.ts',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  forbidOnly: !!process.env.CI,
  workers: 2,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: { baseURL: url ?? local, trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: devices['Desktop Chrome'] },
    { name: 'phone', use: devices['Pixel 7'] },
  ],
  webServer: url ? undefined : {
    command: 'node dist/server.js',
    url: `${local}/api/health`,
    env: { PORT: '3300', NODE_ENV: 'production', JWT_SECRET: 'e2e', ADMIN_EMAIL: 'admin@example.com', ADMIN_PASSWORD: 'e2e-admin-only', DATABASE_URL: process.env.TEST_DATABASE_URL ?? '' },
    stdout: 'ignore',
  },
});
