/**
 * @file Playwright configuration for the upgrade test (`pnpm test:upgrade`,
 * in `e2e/upgrade/`, decision 0098): the last release fills a database, this
 * code's migrations upgrade it, and the app from this code must still show
 * and change what's in it.
 *
 * The server's command does it in the order an operator does: prepare the
 * database (`e2e/upgrade/prepare.ts`, which ends with `pnpm db:migrate`),
 * and only then start the app. It has a database of its own
 * (`adiutor_upgrade`), a port of its own and a temporary folder, so your
 * `pnpm dev` server, your databases and your files are never touched. In CI
 * the build from the earlier step is started; locally the app is built first,
 * unless nothing the build reads changed (`tests/build/build-state.ts`;
 * `E2E_REBUILD=1` builds anyway).
 * @see https://playwright.dev/docs/test-configuration
 */
import { defineConfig, devices } from '@playwright/test';

import { UPGRADE_BASE_URL, UPGRADE_PORT, upgradeEnvironment } from './e2e/upgrade/settings';
import { buildIsCurrent } from './tests/build/build-state';

/** Whether the test runs in CI (GitHub Actions sets `CI=true`). */
const isCI = Boolean(process.env.CI);

/** Whether to start the last production build without building first. */
const reuseBuild = isCI || (!process.env.E2E_REBUILD && buildIsCurrent());

/** What starts the server: the build when it's needed, the upgrade, then the app. */
const command = [
  ...(reuseBuild ? [] : ['pnpm build']),
  'node --import tsx e2e/upgrade/prepare.ts',
  // Only on the loopback address: the seeded accounts' passwords are in the repository.
  `pnpm start --hostname 127.0.0.1 --port ${UPGRADE_PORT}`,
].join(' && ');

export default defineConfig({
  testDir: './e2e/upgrade',
  outputDir: './test-results/upgrade',
  globalTeardown: './e2e/upgrade/teardown.ts',
  /** The tests share one database, so they run one at a time. */
  fullyParallel: false,
  workers: 1,
  /** Fail the CI run if a `test.only` was left in the code. */
  forbidOnly: isCI,
  /** Once more in CI, where every pull request needs this run; a fault in the data fails again. */
  retries: isCI ? 1 : 0,
  /** Annotate GitHub pull requests in CI. */
  reporter: isCI ? [['github'], ['list']] : 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: UPGRADE_BASE_URL,
    /** The seeded accounts are found by the texts of English (US), the source language. */
    locale: 'en-US',
    timezoneId: 'Europe/Amsterdam',
    /** What the page did, kept for a failed test: CI's database is gone afterwards. */
    trace: 'retain-on-failure',
  },
  webServer: {
    command,
    /** Its health check: healthy only once every migration is applied. */
    url: `${UPGRADE_BASE_URL}/api/health`,
    reuseExistingServer: false,
    /** Installing the last release, filling its database and, locally, a build. */
    timeout: 600_000,
    /** Shows which release is upgraded, and why a migration failed. */
    stdout: 'pipe',
    env: upgradeEnvironment(),
  },
});
