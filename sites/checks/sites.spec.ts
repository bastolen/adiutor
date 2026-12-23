/**
 * @file The sites' checks: every page of both builds, in light and dark, must pass axe's WCAG 2.2
 * A and AA rules, as the app's pages do (`e2e/support/axe.ts`), and load without a single
 * Content Security Policy violation or console error, served with the headers nginx will send.
 *
 * The pages come from each build's sitemap, plus its 404 page, so a new page is checked without
 * touching this file.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

import { PORTS } from './playwright.config.ts';

/** The WCAG 2.2 A and AA rules (axe tags each rule with the version that added it). */
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

/**
 * Findings left out on purpose, each with its reason: the rule, and what identifies the element in
 * axe's selector for it. Anything else axe finds fails the check.
 */
const ACCEPTED_FINDINGS = [
  {
    /**
     * The guide's search button (Starlight's) shows "Search" and the "⌘K" or "Ctrl K" hint, while
     * its name is "Search": the hint is the button's keyboard shortcut, which it also gives
     * assistive technology (`aria-keyshortcuts`), not part of what to say to press it.
     */
    rule: 'label-content-name-mismatch',
    element: 'button[data-open-modal',
  },
];

/** An address no build has, which gets the site's 404 page. */
const NOT_FOUND_PATH = '/this-page-does-not-exist';

/** The sites folder, where the builds are. */
const SITES_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * The paths of a build's pages: those in its sitemap, plus an address that doesn't exist, which
 * gets the 404 page.
 *
 * @param site - `main` or `docs`.
 * @returns The paths, such as `/` and `/using/files/`.
 */
function pagesOf(site: keyof typeof PORTS): string[] {
  const sitemap = readFileSync(path.join(SITES_DIR, site, 'dist', 'sitemap-0.xml'), 'utf8');
  const paths = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(
    ([, location = '']) => new URL(location).pathname,
  );
  return [...paths, NOT_FOUND_PATH];
}

/**
 * Collects what the browser reports on a page from now on: console errors (CSP violations among
 * them) and uncaught errors. On the page for an address that doesn't exist, the 404 of that
 * address is expected; any other failed request is a problem everywhere.
 *
 * @param page - The browser page, before it loads anything.
 * @returns The problems, filled in as they happen.
 */
function watchProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (message) => {
    const missingPage =
      message.text().includes('status of 404') &&
      new URL(message.location().url || 'http://localhost/').pathname === NOT_FOUND_PATH;
    if (message.type() === 'error' && !missingPage) {
      problems.push(message.text());
    }
  });
  page.on('pageerror', (error) => problems.push(error.message));
  return problems;
}

for (const site of Object.keys(PORTS) as (keyof typeof PORTS)[]) {
  for (const pagePath of pagesOf(site)) {
    for (const colorScheme of ['light', 'dark'] as const) {
      test(`${site} ${pagePath} (${colorScheme})`, async ({ page }) => {
        const problems = watchProblems(page);
        // Without motion, the website's example request shows how it ends, every entry and chip in
        // full, so axe checks what visitors see once the animation is over, and never half-faded.
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
        await page.goto(`http://localhost:${PORTS[site]}${pagePath}`, {
          waitUntil: 'networkidle',
        });
        // The guide's code blocks (Expressive Code) are made focusable when they scroll sideways by a
        // script that runs once the browser is idle, which can be after the network is: wait for it,
        // so axe sees them as visitors' keyboards do.
        await page.waitForFunction(() =>
          [...document.querySelectorAll('.expressive-code pre')].every(
            (pre) => pre.scrollWidth <= pre.clientWidth || pre.hasAttribute('tabindex'),
          ),
        );

        const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
        const summary = violations
          .map((violation) => ({
            rule: violation.id,
            impact: violation.impact,
            help: violation.help,
            elements: violation.nodes
              .map((node) => node.target.join(' '))
              .filter(
                (element) =>
                  !ACCEPTED_FINDINGS.some(
                    (accepted) =>
                      accepted.rule === violation.id && element.includes(accepted.element),
                  ),
              ),
          }))
          .filter((violation) => violation.elements.length > 0);
        expect(summary).toEqual([]);
        expect(problems).toEqual([]);
      });
    }
  }
}

/**
 * The guide's search runs only once it's used: Pagefind's script, its WebAssembly and the index's
 * files load when the dialog opens and a word is typed. They're why the guide's CSP allows
 * `'wasm-unsafe-eval'` and `connect-src 'self'`, so a search must find pages without a violation.
 */
test('docs search finds pages within the CSP', async ({ page }) => {
  const problems = watchProblems(page);
  await page.goto(`http://localhost:${PORTS.docs}/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByRole('dialog', { name: 'Search' })).toBeVisible();
  await page.keyboard.type('request');
  await expect(page.locator('.pagefind-ui__result').first()).toBeVisible();
  expect(problems).toEqual([]);
});

test('the website’s carousel works with its buttons and the keyboard', async ({ page }) => {
  const problems = watchProblems(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`http://localhost:${PORTS.main}/`, { waitUntil: 'networkidle' });
  const carousel = page.getByRole('group', { name: 'Pictures of Adiutor' });
  const current = carousel.locator('button[aria-current="true"]');
  await expect(current).toHaveText('A request');

  await carousel.getByRole('button', { name: 'Reports' }).click();
  await expect(current).toHaveText('Reports');
  await expect(carousel.getByRole('img', { name: /^The requests report/ })).toBeInViewport();

  await carousel.getByRole('button', { name: 'Next picture' }).press('Enter');
  await carousel.getByRole('button', { name: 'Next picture' }).press('Enter');
  await expect(current).toHaveText('A request');
  await expect(carousel.getByText('1 of 4')).toBeVisible();

  await carousel.getByRole('region').focus();
  await page.keyboard.press('ArrowRight');
  await expect(current).toHaveText('The board');
  expect(problems).toEqual([]);
});
