import { defineConfig } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dataDir = mkdtempSync(join(tmpdir(), 'studyos-e2e-'));
process.env.STUDYOS_E2E_DATA = dataDir;

export default defineConfig({
  testDir: '../e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  globalTeardown: './e2e-teardown.ts',
  use: {
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    baseURL: 'http://127.0.0.1:18765',
    timezoneId: 'Europe/Bratislava',
    locale: 'ru-RU',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: '../.venv/bin/python tests/fake_ollama.py',
      cwd: '../backend',
      url: 'http://127.0.0.1:18766/control',
      reuseExistingServer: false,
      timeout: 10_000,
    },
    {
      command: '../.venv/bin/python -m app.run',
      cwd: '../backend',
      env: {
        DATA_DIR: dataDir,
        APP_PORT: '18765',
        APP_HOST: '127.0.0.1',
        OLLAMA_BASE_URL: 'http://127.0.0.1:18766',
        AUTO_EMBED: 'false',
      },
      url: 'http://127.0.0.1:18765/api/v1/health',
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
});
