/**
 * @file Playwright configuration for the documentation's screenshots
 * (`pnpm sites:screenshots`, specs in `e2e/screenshots/`): the pictures in
 * the README, on adiutor.dev and in the guide.
 *
 * The global setup fills a database of its own (`adiutor_docs`) with the docs
 * flavour of the development seed, and the app runs against it on 127.0.0.1:3200,
 * from the same production build as the e2e tests (built first unless nothing
 * the build reads changed, `tests/build/build-state.ts`). Your `pnpm dev`
 * server and the development and test databases are never touched. Not run
 * in CI: the pictures are taken when the screens change, and committed.
 * @see https://playwright.dev/docs/test-configuration
 */
import { defineConfig, devices } from '@playwright/test';

import {
  SCREENSHOTS_BASE_URL,
  SCREENSHOTS_PORT,
  screenshotsEnvironment,
} from './e2e/screenshots/settings';
import { buildIsCurrent } from './tests/build/build-state';

/** Whether to start the last production build without building first (`E2E_REBUILD=1` builds anyway). */
const reuseBuild = !process.env.E2E_REBUILD && buildIsCurrent();

export default defineConfig({
  testDir: './e2e/screenshots',
  outputDir: './test-results/screenshots',
  globalSetup: './e2e/screenshots/global-setup.ts',
  /** The specs share the seeded database and may change it, so they run one at a time. */
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: SCREENSHOTS_BASE_URL,
    /** The pictures are in English (US), the source language. */
    locale: 'en-US',
    timezoneId: 'Europe/Amsterdam',
  },
  /**
   * Two runs, one after the other: first every spec that only looks, then the ones that change
   * the seeded data (`*.changes.spec.ts`, such as sending a solution), so no picture shows what
   * another spec changed.
   */
  projects: [
    { name: 'pictures', testIgnore: /\.changes\.spec\.ts$/ },
    {
      name: 'pictures-after-changes',
      testMatch: /\.changes\.spec\.ts$/,
      dependencies: ['pictures'],
    },
  ],
  webServer: {
    /** Only on the loopback address: the seeded accounts' passwords are in the repository. */
    command: reuseBuild
      ? `pnpm start --hostname 127.0.0.1 --port ${SCREENSHOTS_PORT}`
      : `pnpm build && pnpm start --hostname 127.0.0.1 --port ${SCREENSHOTS_PORT}`,
    url: SCREENSHOTS_BASE_URL,
    reuseExistingServer: false,
    timeout: 300_000,
    env: screenshotsEnvironment(),
  },
});
