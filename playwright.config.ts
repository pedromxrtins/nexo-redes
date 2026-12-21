import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'
const installedChrome =
  process.platform === 'win32' && existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe')
export default defineConfig({
  testDir: './tests/browser',
  timeout: 35000,
  expect: { timeout: 5500 },
  workers: 2,
  reporter: 'list',
  use: {
    channel: installedChrome ? 'chrome' : undefined,
    headless: true,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    viewport: { width: 1366, height: 860 },
    actionTimeout: 5500,
    screenshot: 'only-on-failure',
    trace: 'off',
  },
})
