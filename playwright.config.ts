import { defineConfig } from '@playwright/test'
const url = process.env.E2E_URL || 'http://127.0.0.1:3141'
export default defineConfig({
  testDir: 'tests/e2e',
  workers: 1,
  timeout: 30000,
  use: { baseURL: url, channel: process.env.BROWSER_CHANNEL, trace: 'retain-on-failure' },
  webServer: process.env.E2E_URL
    ? undefined
    : {
        command: 'node --env-file-if-exists=.env backend/server.ts',
        url: url + '/api/health',
        env: { PORT: '3141' },
      },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1366, height: 850 } } },
    { name: 'mobile', use: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true } },
  ],
})
