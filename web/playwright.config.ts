import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  outputDir: 'test-results',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    // Tanpa E2E_BROWSER dipakai Chromium milik Playwright (npx playwright install chromium).
    launchOptions: { executablePath: process.env.E2E_BROWSER },
  },
  projects: [360, 1280].flatMap((width) =>
    (['light', 'dark'] as const).map((colorScheme) => ({
      name: `${width}-${colorScheme}`,
      use: { viewport: { width, height: width === 360 ? 640 : 800 }, colorScheme, hasTouch: width === 360 },
    })),
  ),
  webServer: { command: 'npx vite preview --host 127.0.0.1 --port 4173 --strictPort', url: 'http://127.0.0.1:4173', reuseExistingServer: false },
})
