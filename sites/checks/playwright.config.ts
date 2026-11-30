/**
 * @file Playwright configuration for the sites' checks (`pnpm check`, sites/README.md).
 *
 * Serves both builds the way nginx will, with the headers from each site's
 * `nginx/security-headers.conf` (`scripts/serve.mjs`), and runs `sites.spec.ts` against them.
 * Run `pnpm build` first: the checks read the builds, they don't make them.
 * @see https://playwright.dev/docs/test-configuration
 */
import { defineConfig, devices } from '@playwright/test';

/** The ports the two builds are served on while the checks run. */
export const PORTS = { main: 4510, docs: 4520 } as const;

/** Whether this runs in CI, where a stray `test.only` must fail and the report is GitHub's. */
const inCi = process.env.CI !== undefined && process.env.CI !== '';

export default defineConfig({
  testDir: '.',
  outputDir: 'results',
  fullyParallel: true,
  forbidOnly: inCi,
  reporter: inCi ? [['github'], ['list']] : 'list',
  use: { ...devices['Desktop Chrome'] },
  webServer: Object.entries(PORTS).map(([site, port]) => ({
    command: `node scripts/serve.mjs ${site} --port ${port}`,
    cwd: '..',
    url: `http://localhost:${port}/`,
    reuseExistingServer: false,
  })),
});
