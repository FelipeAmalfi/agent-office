import { defineConfig, devices } from '@playwright/test';
import { resolve } from 'node:path';

const cwd = resolve(import.meta.dirname, '..');
export default defineConfig({
  testDir: './space',
  workers: 1,
  timeout: 45000,
  globalTimeout: 120000,
  forbidOnly: true,
  retries: 0,
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  webServer: [4174, 4175].map((port) => ({
    cwd,
    command: `npm run dev -- --port ${String(port)} --strictPort`,
    url: `http://127.0.0.1:${String(port)}/e2e/harness/space-session.html`,
    reuseExistingServer: false,
    timeout: 15000,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 3000 },
    stdout: 'ignore',
    stderr: 'ignore',
  })),
});
