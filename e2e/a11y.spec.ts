/**
 * @file Accessibility scans of every page, in light and dark mode, against
 * the WCAG 2.2 A and AA rules, plus a reflow check on a narrow screen (for
 * signed-in pages also while they still show their loading placeholders) and
 * a check that no field is small enough for phones to zoom in on. The
 * signed-in pages are scanned as the staff Admin (a project's Overview also
 * filled with tasks, milestones and its workload graph); the pages that look
 * different to someone at a company (the dashboard, the requests) also as a
 * Client and as a Watcher. The invitation and invite-link pages are scanned
 * with real tokens (stored in `beforeAll`), signed out and signed in.
 * `/setup` is scanned in `setup.spec.ts`, the only place the database is
 * empty.
 */
import { randomUUID } from 'node:crypto';

import { type BrowserContext, type Page } from '@playwright/test';

import { defined } from '../src/lib/defined';
import { LOCALE_COOKIE } from '../src/lib/i18n/locales';
import { LAST_USED_LOGIN_METHOD_COOKIE } from '../src/lib/sign-in/auth-cookies';
import {
  PROVIDER_LINKED_COOKIE,
  PROVIDER_STEP_UP_COOKIE,
  providerLinkedCookieValue,
  providerStepUpCookieValue,
} from '../src/lib/sign-in/oauth-providers';
import { requestLinkPagePath } from '../src/lib/sign-in/request-link';
import { REVERIFY_WRONG_ACCOUNT } from '../src/lib/sign-in/sign-in-refusals';
import expectAccessible from './support/axe';
import {
  backdateMfaConfirmation,
  createCompany,
  archiveStoredSla,
  giveCompanySla,
  removeBundles,
  removeSlas,
  removeFields,
  removeTags,
  removeWebhooks,
  setLoggingTime,
  storeBundle,
  storeSla,
  storeFields,
  storeTags,
  storeWebhookToLookAt,
  addOAuthApp,
  removeOAuthAppsNamed,
  setApi,
  findCompanyId,
  findUserId,
  storeAnswerLink,
  storeAttachment,
  storeAuditEvent,
  storeChecklistItem,
  storeHeldMail,
  storeInvitation,
  storeInviteLink,
  storeLateDeadlines,
  storeMerge,
  setRatings,
  storeRating,
  removeProject,
  setProjects,
  storeProject,
  storeProjectAccess,
  storeProjectMember,
  storeLabel,
  storeMilestone,
  storeTaskLabel,
  storeSubtask,
  storeTask,
  storeTaskAssignee,
  storeTaskAttachment,
  storeTaskLink,
  storeTaskRequestLink,
  storeTaskTime,
  storeOwnRequest,
  storePerson,
  storeRequestLink,
  storeSignInLink,
} from './support/db';
import {
  CLIENT_WATCHER,
  COMPANY_NAME,
  COMPANY_SLUG,
  E2E_BASE_URL,
  OWNED_COMPANY_SLUG,
  PAGING_COMPANY_SLUG,
  PLATFORM_ADMIN,
  REQUESTS_CLIENT,
  SEEDED_REQUESTS,
} from './support/fixtures';
import {
  freshAddress,
  markdownEditor,
  openSetting,
  openSignInLink,
  searchSelect,
  signIn,
  signInAsUser,
  type StorageState,
  storageStateFor,
  toasts,
} from './support/helpers';
import { inOrder } from './support/sequence';
import { signedInOnce } from './support/stored-sign-in';
import { expect, test } from './support/test';

/** Pages that work signed out. */
const PUBLIC_PATHS = [
  '/auth',
  '/auth/forgot-password',
  '/auth/reset-password',
  '/auth/reset-password?token=not-a-real-token',
  '/invite/not-a-real-token',
  '/join/not-a-real-token',
  '/answer/not-a-real-token',
  '/mail/not-a-real-token',
  '/auth/does-not-exist',
  '/auth/two-factor?methods=totp,otp',
  '/auth/email-link?token=not-a-real-token',
  '/auth/email-link',
  '/auth/request-link?token=not-a-real-token',
  '/auth/request-link',
  '/sign-in-error?error=state_mismatch',
  '/sign-in-error',
];

/**
 * Signed-in pages; `{company}` is the seeded company's ID and
 * `{user}` the seeded Watcher's.
 */
const APP_PATHS = [
  '/dashboard',
  '/admin/reports',
  '/requests?status=all&outcome=response-missed&month=2026-11',
  '/admin/companies',
  '/admin/companies?q=no-such-company',
  '/admin/companies/new',
  '/admin/users',
  '/admin/users?filter=not_staff&q=no-such-user',
  '/admin/users/{user}',
  '/admin/users/{user}/companies',
  '/admin/users/{user}/activity',
  '/admin/users/{user}/manage',
  '/admin/users/new',
  '/admin/settings',
  '/admin/settings/staff',
  '/admin/settings/requests',
  '/admin/settings/slas',
  '/admin/settings/integrations',
  '/admin/logs',
  '/admin/logs?group=people&q=no-such-person',
  '/admin/logs/errors',
  '/admin/logs/errors?q=ZZZZ-ZZZZ',
  '/admin/logs/errors?q=not-a-reference',
  '/admin/logs/jobs',
  '/account',
  '/account/preferences',
  '/account/security',
  '/account/activity',
  '/companies/{company}',
  '/companies/{company}/members',
  // More members and invite links than fit on a page: pagination, a sorted column, the last page.
  '/companies/{paging}/members',
  '/companies/{paging}/members?page=2&sort=joined',
  '/companies/{company}/settings',
  // A company's own requests: more than fit on a page, and the last page of them.
  '/companies/{paging}',
  '/companies/{paging}?status=all&sort=raised&page=2',
  // A company's own board, under its header.
  '/companies/{company}/board',
  '/requests',
  // One status instead of a link's group, as a lane of the board links to it.
  '/requests?only=done',
  '/requests?status=all&q=no-such-request',
  // A search found in a seeded request's description: the line that says where, words marked.
  '/requests?status=all&q=toner',
  // More requests than fit on a page: pagination, another sort, the last page.
  `/requests?company=${PAGING_COMPANY_SLUG}&sort=raised&page=2`,
  // The staff's own requests, without a company: "Internal" where the company would be.
  '/requests?status=all&company=_internal',
  // The board: a lane per status, the open ones fuller than they show, and empty ones.
  '/requests/board',
  '/requests/board?q=no-such-request',
  '/requests/board?q=toner',
  '/requests/new',
  // The form with an internal request chosen: its hint, and no "Raise it for".
  '/requests/new?company=_internal',
  // A request with a conversation: replies from both sides, a link, and changes.
  `/requests/AD-${SEEDED_REQUESTS.waiting.number}`,
  // A request written in Markdown: headings, lists, a table, a quotation, an image as a link,
  // a footnote, and highlighted code, whose colours have to be readable in both modes.
  `/requests/AD-${SEEDED_REQUESTS.formatted.number}`,
  // An internal request: "Internal" in its header and Details, and no solution to send.
  `/requests/AD-${SEEDED_REQUESTS.internal.number}`,
  '/companies/does-not-exist',
  '/does-not-exist',
];

/**
 * Pages that look different to someone at a company than to the staff,
 * scanned as a Client: the dashboard with their companies, the requests
 * without priorities (as a list and as a board, with the Move menus a Client
 * gets), the form for a new one without a priority, a request with the
 * company's own controls, and their company's page and board.
 */
const CLIENT_PATHS = [
  '/dashboard',
  '/requests',
  '/requests/board',
  '/requests/new',
  `/requests/AD-${SEEDED_REQUESTS.waiting.number}`,
  `/requests/AD-${SEEDED_REQUESTS.formatted.number}`,
  '/companies/{company}',
  '/companies/{company}/board',
];

/** Pages scanned as a Watcher, who only reads: no form, no controls, no Move menus. */
const WATCHER_PATHS = [
  '/dashboard',
  '/requests/board',
  `/requests/AD-${SEEDED_REQUESTS.waiting.number}`,
];

/** Gives the staff Admin's sign-in cookies, signed in once for the spec. */
const adminCookies = signedInOnce(PLATFORM_ADMIN);

/** Sign-in cookies of a Client of the seeded company, for the scans as someone at a company. */
let clientState: StorageState;

/** Sign-in cookies of the seeded Watcher, for the scans as someone who only reads. */
let watcherState: StorageState;

/** ID of the seeded company. */
let companyId: string;

/** ID of the seeded Watcher. */
let userId: string;

/** ID of the seeded company with more members than fit on a page. */
let pagingCompanyId: string;

/** An invitation to the seeded company for an address without an account. */
let newAddressInvitationPath: string;

/** An invitation to the seeded company for the staff Admin's address. */
let adminInvitationPath: string;

/** An invite link to the seeded company. */
let inviteLinkPath: string;

/**
 * Fills in the IDs in a path.
 *
 * @param path - A path from {@link APP_PATHS}.
 * @returns The URL to open.
 */
const resolvePath = (path: string) =>
  path
    .replace('{company}', companyId)
    .replace('{paging}', pagingCompanyId)
    .replace('{user}', userId);

/**
 * Turns projects on and stores one the seeded Client's company has access
 * to, with the staff Admin among its staff members, for the scans of the
 * project pages; the test's `putBack` removes it and turns projects off
 * again, as every other spec expects them.
 *
 * @param putBack - The test's `putBack`.
 * @param level - The level of the seeded Client's company in it.
 * @returns The project's key and name.
 */
async function storeProjectToLookAt(
  putBack: (step: () => Promise<unknown>) => void,
  level: 'follow' | 'work',
): Promise<{ key: string; name: string }> {
  const key = `A${randomUUID().slice(0, 6).toUpperCase()}`;
  const name = `Adiutor Tests Project ${key}`;
  putBack(() => setProjects(false));
  putBack(() => removeProject(key));
  await setProjects(true);
  await storeProject({
    key,
    name,
    description: 'What the **project** is about, with [a link](https://adiutor.dev).',
  });
  await storeProjectAccess(key, companyId, level);
  await storeProjectMember(key, PLATFORM_ADMIN.email);
  return { key, name };
}

test.beforeAll(async ({ browser }) => {
  companyId = await findCompanyId(COMPANY_SLUG);
  pagingCompanyId = await findCompanyId(PAGING_COMPANY_SLUG);
  // Unique per run: an address may have only one open invitation per company.
  newAddressInvitationPath = await storeInvitation({
    companyId,
    email: freshAddress('a11y'),
    role: 'client',
  });
  adminInvitationPath = await storeInvitation({
    companyId,
    email: PLATFORM_ADMIN.email,
    role: 'client',
  });
  inviteLinkPath = await storeInviteLink({ companyId, role: 'client' });
  // An entry whose line names who acted, whom it was about and the company, each a link.
  await storeAuditEvent({
    action: 'role_changed',
    actorEmail: PLATFORM_ADMIN.email,
    targetEmail: CLIENT_WATCHER.email,
    companyId,
    details: { from: 'client', to: 'watcher' },
  });
  userId = await findUserId(CLIENT_WATCHER.email);
  clientState = await storageStateFor(browser, REQUESTS_CLIENT);
  watcherState = await storageStateFor(browser, CLIENT_WATCHER);
});

/**
 * Checks that the page as it is now doesn't scroll sideways (WCAG 1.4.10
 * Reflow). Wide tables may scroll inside their own container; the page itself
 * must not.
 *
 * @param page - The browser page.
 */
async function expectFitsNow(page: Page): Promise<void> {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
}

/**
 * Checks that no box cuts off content wider than itself, as a card does with a
 * button that runs past its edge: the page doesn't scroll, so
 * {@link expectFitsNow} can't see it. Deliberate truncation (`…`), visually
 * hidden text and areas that scroll on purpose don't count.
 *
 * @param page - The browser page.
 */
async function expectNothingClipped(page: Page): Promise<void> {
  const clipped = await page.evaluate(() =>
    [...document.querySelectorAll('body *')]
      .filter((element) => {
        const style = getComputedStyle(element);
        const clips = [style.overflowX, style.overflow].some((value) =>
          ['hidden', 'clip'].includes(value),
        );
        // A field's own text scrolls inside it, so fields don't count.
        if (['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName)) {
          return false;
        }
        // Visually hidden until focused or read out, like the skip link (`sr-only`).
        const visuallyHidden =
          element.classList.contains('sr-only') ||
          style.clip === 'rect(0px, 0px, 0px, 0px)' ||
          style.clipPath === 'inset(50%)';
        return (
          clips &&
          !visuallyHidden &&
          style.textOverflow !== 'ellipsis' &&
          element.getBoundingClientRect().width > 1 &&
          element.scrollWidth > element.clientWidth + 1
        );
      })
      .map((element) => {
        const name = (element.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 60);
        return `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ''} "${name}": ${element.scrollWidth}px of content in ${element.clientWidth}px`;
      }),
  );
  expect(clipped).toEqual([]);
}

/**
 * Checks that every field's placeholder fits inside the field, measured in the
 * field's own font: a longer one is cut off mid-word ("Zoek op naam of e").
 *
 * @param page - The browser page.
 */
async function expectPlaceholdersFit(page: Page): Promise<void> {
  const cutOff = await page.evaluate(() => {
    const canvas = document.createElement('canvas').getContext('2d');
    if (!canvas) {
      return ['no canvas to measure with'];
    }
    return [...document.querySelectorAll('input[placeholder], textarea[placeholder]')]
      .filter((field) => field.getClientRects().length > 0)
      .filter((field) => {
        const style = getComputedStyle(field);
        canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        // From the outer width: browsers differ in whether a field's clientWidth counts padding.
        const room =
          field.getBoundingClientRect().width -
          ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth']
            .map((side) =>
              Number.parseFloat(
                style.getPropertyValue(
                  side.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`),
                ),
              ),
            )
            .reduce((sum, width) => sum + width, 0);
        return canvas.measureText(field.getAttribute('placeholder') ?? '').width > room + 1;
      })
      .map((field) => field.getAttribute('placeholder'));
  });
  expect(cutOff).toEqual([]);
}

/**
 * Checks that the buttons in table rows keep their label on one line: a table
 * gives a column only the width its content needs at least, so a button that
 * may wrap gets squeezed onto two lines ("Sign / out") in a row with room.
 *
 * @param page - The browser page.
 */
async function expectTableButtonsOnOneLine(page: Page): Promise<void> {
  const wrapped = await page.evaluate(() =>
    [...document.querySelectorAll('td [data-button]')]
      .filter((button) => button.getClientRects().length > 0)
      .filter((button) => {
        const style = getComputedStyle(button);
        const frame = ['padding-top', 'padding-bottom', 'border-top-width', 'border-bottom-width']
          .map((side) => Number.parseFloat(style.getPropertyValue(side)))
          .reduce((sum, size) => sum + size, 0);
        const lines =
          (button.getBoundingClientRect().height - frame) / Number.parseFloat(style.lineHeight);
        return Math.round(lines) > 1;
      })
      .map((button) => (button.textContent ?? '').trim()),
  );
  expect(wrapped).toEqual([]);
}

/**
 * Checks that the page doesn't scroll sideways or cut anything off once it
 * has loaded (see {@link expectFitsNow}, {@link expectNothingClipped},
 * {@link expectPlaceholdersFit} and {@link expectTableButtonsOnOneLine}).
 *
 * @param page - The browser page.
 */
async function expectNoSidewaysScroll(page: Page): Promise<void> {
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  await expectFitsNow(page);
  await expectNothingClipped(page);
  await expectPlaceholdersFit(page);
  await expectTableButtonsOnOneLine(page);
}

/**
 * Checks that every field people type in has text of at least 16px: iOS
 * Safari zooms the page in when a field with smaller text gets focus. Hidden
 * fields and those kept from assistive technology (like the native select
 * behind a Radix select) can't get focus, so they don't count.
 *
 * @param page - The browser page, loaded.
 */
async function expectFieldsDontZoom(page: Page): Promise<void> {
  const smallFields = await page.evaluate(() => {
    const notTyped = ['hidden', 'checkbox', 'radio', 'submit', 'button', 'reset', 'file', 'range'];
    return [...document.querySelectorAll('input, textarea, select')]
      .filter(
        (field) =>
          !notTyped.includes(field.getAttribute('type') ?? '') &&
          field.getClientRects().length > 0 &&
          field.closest('[aria-hidden="true"]') === null,
      )
      .map((field) => ({
        field: field.getAttribute('name') ?? field.getAttribute('aria-label') ?? field.id,
        fontSize: getComputedStyle(field).fontSize,
      }))
      .filter(({ fontSize }) => Number.parseFloat(fontSize) < 16);
  });
  expect(smallFields).toEqual([]);
}

/**
 * The sign-in page's button for the other way in, per language: the longest
 * label on the page, which gets the "Last used" badge after a sign-in by link.
 */
const USE_LINK_BUTTON = {
  'en-US': 'Sign in with an email link instead',
  'nl-NL': 'Liever inloggen met een e-maillink',
  'es-ES': 'Usar un enlace por correo',
} as const;

/**
 * Checks the sign-in page fits with its widest buttons: the email link button
 * with the "Last used" badge, then the link form's send button with it. Their
 * labels wrap rather than make the page scroll sideways.
 *
 * @param context - The browser context, which gets the "Last used" cookie.
 * @param page - The browser page.
 * @param locale - The page's language.
 */
async function expectSignInFitsWithLastUsed(
  context: BrowserContext,
  page: Page,
  locale: keyof typeof USE_LINK_BUTTON,
): Promise<void> {
  await context.addCookies([
    { name: LAST_USED_LOGIN_METHOD_COOKIE, value: 'magic-link', url: E2E_BASE_URL },
  ]);
  await page.goto('/auth');
  await expectNoSidewaysScroll(page);
  await page.getByRole('button', { name: USE_LINK_BUTTON[locale] }).click();
  await expect(page.getByRole('button', { name: USE_LINK_BUTTON[locale] })).toHaveCount(0);
  await expectNoSidewaysScroll(page);
}

test.describe('on a 320px wide screen', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('the sign-in page fits with "Last used" on its longest buttons', async ({
    context,
    page,
  }) => {
    await expectSignInFitsWithLastUsed(context, page, 'en-US');
  });

  PUBLIC_PATHS.forEach((path) => {
    test(`${path} fits without sideways scrolling or zooming into its fields`, async ({ page }) => {
      await page.goto(path);
      await expectNoSidewaysScroll(page);
      await expectFieldsDontZoom(page);
    });
  });

  test('a sign-in link page that names the account fits without sideways scrolling', async ({
    page,
  }) => {
    await page.goto(await storeSignInLink(CLIENT_WATCHER.email));
    await expectNoSidewaysScroll(page);
  });

  test('a held mail’s page fits without sideways scrolling or zooming into its fields', async ({
    page,
  }) => {
    // Long names and a long line, which must wrap in the narrow column; the link isn't used.
    const path = await storeHeldMail({
      email: REQUESTS_CLIENT.email,
      title: 'A mail whose title runs on and on to see that it wraps on a narrow screen',
      body: 'See https://adiutor.test/a-very-long-address-without-any-spaces-in-it-at-all',
      files: [{ name: 'a-screenshot-with-a-very-long-name-from-the-phone.png', size: 2048 }],
      leftOut: { files: [{ name: 'an-installer-with-a-long-name.exe', reason: 'type' }], more: 0 },
    });
    await page.goto(path);
    await expect(page.getByRole('button', { name: 'Raise the request' })).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectFieldsDontZoom(page);
  });

  ['/auth', '/sign-in-error?error=state_mismatch'].forEach((path) => {
    test(`${path}: the theme and language button covers no other control`, async ({ page }) => {
      await page.goto(path);
      const covered = await page.evaluate(() => {
        const button = [...document.querySelectorAll('button')].find((element) =>
          element.getAttribute('aria-label')?.startsWith('Theme and language'),
        );
        if (!button) {
          return ['no theme and language button'];
        }
        const box = button.getBoundingClientRect();
        return [...document.querySelectorAll('a[href], button, input, select, textarea')]
          .filter((element) => element !== button)
          .filter((element) => {
            const other = element.getBoundingClientRect();
            return (
              other.width > 0 &&
              other.left < box.right &&
              other.right > box.left &&
              other.top < box.bottom &&
              other.bottom > box.top
            );
          })
          .map((element) => (element.textContent ?? '').trim() || element.tagName);
      });
      expect(covered).toEqual([]);
    });
  });

  test.describe('signed in', () => {
    test.beforeEach(async ({ context }) => {
      await context.addCookies(adminCookies());
    });

    test('the companies list shows each status under the name', async ({ page }) => {
      await page.goto('/admin/companies');
      // Once the list is there: no Status column squeezing the names, the badge sits under the name.
      await expect(page.getByRole('columnheader', { name: 'Company' })).toBeVisible();
      await expect(page.getByRole('columnheader', { name: 'Status' })).toBeHidden();
      const nameCell = page
        .getByRole('row')
        .filter({ hasText: COMPANY_NAME })
        .getByRole('cell')
        .first();
      await expect(
        nameCell.getByText('Active', { exact: true }).filter({ visible: true }),
      ).toHaveCount(1);
    });

    test('the links in an audit log entry’s line of who and which company are 24px tall, apart', async ({
      page,
    }) => {
      await page.goto('/admin/logs');
      const line = page
        .getByRole('row')
        .filter({ hasText: `about ${CLIENT_WATCHER.name}` })
        .first();
      const boxes = await Promise.all(
        [PLATFORM_ADMIN.name, CLIENT_WATCHER.name, COMPANY_NAME].map(async (name) =>
          defined(
            await line.getByRole('link', { name, exact: true }).boundingBox(),
            `the link to ${name}`,
          ),
        ),
      );
      boxes.forEach((box) => expect(box.height).toBeGreaterThanOrEqual(24));
      // On this narrow screen the line wraps: links on different rows don't overlap.
      boxes.forEach((box, index) =>
        boxes.slice(index + 1).forEach((other) => {
          const apart =
            box.x + box.width <= other.x ||
            other.x + other.width <= box.x ||
            box.y + box.height <= other.y ||
            other.y + other.height <= box.y;
          expect(apart).toBe(true);
        }),
      );
    });

    test('the Sort menu keeps clear of the screen edges', async ({ page }) => {
      await page.goto('/admin/users');
      await page.getByRole('button', { name: /^Sort users/ }).click();
      const box = defined(await page.getByRole('menu').boundingBox(), 'the menu');
      expect(box.x).toBeGreaterThanOrEqual(16);
      expect(box.x + box.width).toBeLessThanOrEqual(320 - 16);
    });

    APP_PATHS.forEach((path) => {
      test(`${path} fits without sideways scrolling or zooming into its fields`, async ({
        page,
      }) => {
        await page.goto(resolvePath(path));
        await expectNoSidewaysScroll(page);
        await expectFieldsDontZoom(page);
      });
    });

    test.describe('while it loads', () => {
      // Without JavaScript the streamed content never replaces the Suspense placeholders, so the
      // page stays as it looks while it loads.
      test.use({ javaScriptEnabled: false });

      APP_PATHS.forEach((path) => {
        test(`${path} fits without sideways scrolling while it loads`, async ({ page }) => {
          await page.goto(resolvePath(path));
          await expectFitsNow(page);
        });
      });
    });
  });

  test.describe('signed in as someone at a company', () => {
    CLIENT_PATHS.forEach((path) => {
      test(`${path} fits without sideways scrolling or zooming into its fields, as a Client`, async ({
        context,
        page,
      }) => {
        await context.addCookies(clientState.cookies);
        await page.goto(resolvePath(path));
        await expectNoSidewaysScroll(page);
        await expectFieldsDontZoom(page);
      });
    });

    WATCHER_PATHS.forEach((path) => {
      test(`${path} fits without sideways scrolling, as a Watcher`, async ({ context, page }) => {
        await context.addCookies(watcherState.cookies);
        await page.goto(resolvePath(path));
        await expectNoSidewaysScroll(page);
      });
    });

    test('the board’s lanes are stacked, each folding away with its count', async ({
      context,
      page,
    }) => {
      await context.addCookies(clientState.cookies);
      await page.goto('/requests/board');
      // Stacked, so the row doesn't scroll and isn't a stop for the keyboard.
      const lanes = page.getByRole('group', { name: 'Lanes' });
      await expect(lanes).not.toHaveAttribute('tabindex');
      const open = page.getByRole('button', { name: /^Open, \d+ requests?$/ });
      await expect(open).toHaveAttribute('aria-expanded', 'true');
      const cards = page.locator('[data-lane="open"] ul');
      await expect(cards).toBeVisible();
      await open.click();
      await expect(open).toHaveAttribute('aria-expanded', 'false');
      await expect(cards).toBeHidden();
      await expectNoSidewaysScroll(page);
    });
  });
});

test.describe('in forced-colours mode', () => {
  // Windows High Contrast and other contrast themes: system colours, no fills or shadows.
  test.use({ forcedColors: 'active' });

  test.beforeEach(async ({ context }) => {
    await context.addCookies(adminCookies());
  });

  /**
   * Each visible current item on the page (`aria-current`): its name, its
   * outline, and the outlines of the other links in its list.
   *
   * @param page - The browser page, loaded.
   * @returns The current items.
   */
  const currentItems = (page: Page) =>
    page.locator('a[aria-current]').evaluateAll((links) => {
      /**
       * Whether an element takes up room on the page (the sidebar on a narrow screen doesn't).
       *
       * @param element - The element.
       * @returns Whether it's shown.
       */
      const visible = (element: Element) => element.getBoundingClientRect().width > 0;
      return links.filter(visible).map((link) => {
        const style = getComputedStyle(link);
        const list = link.closest('ul') ?? link.parentElement;
        const others = [...(list?.querySelectorAll('a:not([aria-current])') ?? [])]
          .filter(visible)
          .map((other) => getComputedStyle(other).outlineStyle);
        return {
          name: (link.textContent ?? '').trim(),
          outline: `${style.outlineStyle} ${style.outlineWidth}`,
          others,
        };
      });
    });

  test('the current page, tab, filter, page number and rows per page stand out, not by colour', async ({
    page,
  }) => {
    await page.goto('/requests');
    await expect(page.getByRole('heading', { level: 1, name: 'Requests' })).toBeVisible();
    const onRequests = await currentItems(page);
    // The sidebar's link and the Active filter.
    expect(onRequests.map(({ name }) => name)).toEqual(
      expect.arrayContaining(['Requests', 'Active']),
    );

    await page.goto(resolvePath('/companies/{paging}/members'));
    await expect(page.getByRole('navigation', { name: /^Pages of/ })).toBeVisible();
    const onMembers = await currentItems(page);
    // The company's Members tab, page 1 and the rows per page.
    expect(onMembers.map(({ name }) => name)).toEqual(
      expect.arrayContaining([
        'Members',
        expect.stringMatching(/1$/),
        expect.stringMatching(/^25/),
      ]),
    );

    [...onRequests, ...onMembers].forEach(({ name, outline, others }) => {
      expect(outline, `the outline of ${name}`).toBe('solid 2px');
      expect(others, `the outlines next to ${name}`).not.toContain('solid');
    });
  });
});

(['light', 'dark'] as const).forEach((colorScheme) => {
  test.describe(`${colorScheme} mode`, () => {
    // Overlays animate in; with reduced motion they appear at once, so axe sees final colours.
    test.use({ colorScheme, reducedMotion: 'reduce' });

    PUBLIC_PATHS.forEach((path) => {
      test(`${path} signed out`, async ({ page }) => {
        await page.goto(path);
        await expectAccessible(page);
      });
    });

    test('an invitation’s account form, signed out', async ({ page }) => {
      await page.goto(newAddressInvitationPath);
      await expect(page.getByLabel('Your name')).toBeVisible();
      await expectAccessible(page);
    });

    test('an invite link’s email form, signed out', async ({ page }) => {
      await page.goto(inviteLinkPath);
      await expect(page.getByRole('button', { name: 'Continue' })).toBeVisible();
      await expectAccessible(page);
    });

    test('an email’s answer link that asks for a button press, signed out', async ({ page }) => {
      // A request of the test's own, waiting for the client's approval; the link isn't used.
      const number = await storeOwnRequest({
        title: 'A solution to answer by email',
        status: 'proposed',
      });
      const path = await storeAnswerLink({ requestNumber: number, email: REQUESTS_CLIENT.email });
      await page.goto(`${path}?answer=approve`);
      await expect(page.getByRole('button', { name: 'Approve' })).toBeVisible();
      await expectAccessible(page);
    });

    test('a held mail’s page that asks to raise it, signed out', async ({ page }) => {
      // A mail of the test's own, held for the requests Client, with a file kept and one left
      // out; the link isn't used.
      const path = await storeHeldMail({
        email: REQUESTS_CLIENT.email,
        title: 'A mail to raise as a request',
        body: 'The printer on the second floor jams on every page\\.',
        files: [{ name: 'printer-jam.png', size: 2048 }],
        leftOut: { files: [{ name: 'driver.exe', reason: 'type' }], more: 0 },
      });
      await page.goto(path);
      await expect(page.getByRole('button', { name: 'Raise the request' })).toBeVisible();
      await expectAccessible(page);
    });

    test('a held mail’s page that asks to add it as a reply, signed out', async ({ page }) => {
      // A request of the test's own, and a mail held for the requests Client as a reply to it,
      // with a file kept and one left out; the link isn't used.
      const number = await storeOwnRequest({ title: 'A request to reply to by email' });
      const path = await storeHeldMail({
        email: REQUESTS_CLIENT.email,
        title: `Re: AD-${number} A request to reply to by email`,
        body: 'The new toner fixed it\\.',
        files: [{ name: 'test-page.png', size: 2048 }],
        leftOut: { files: [{ name: 'driver.exe', reason: 'type' }], more: 0 },
        requestNumber: number,
      });
      await page.goto(path);
      await expect(page.getByRole('button', { name: 'Add the reply' })).toBeVisible();
      await expectAccessible(page);
    });

    test('the theme menu, signed out', async ({ page }) => {
      await page.goto('/auth');
      await page.getByRole('button', { name: /^Theme and language:/ }).click();
      await expect(page.getByRole('menu')).toBeVisible();
      await expectAccessible(page, '[role="menu"]');
    });

    test('the page of the link in an email about a request, naming the account', async ({
      page,
    }) => {
      const token = await storeRequestLink(CLIENT_WATCHER.email, SEEDED_REQUESTS.open.number);
      // As after its Continue came back (`retry`), so it waits for a click instead of going on.
      await page.goto(requestLinkPagePath(token, { retry: true }));
      await expect(page.getByText(CLIENT_WATCHER.name, { exact: true })).toBeVisible();
      await expectAccessible(page);
    });

    test('a sign-in link page that names the account, signed out', async ({ page }) => {
      await page.goto(await storeSignInLink(CLIENT_WATCHER.email));
      await expect(page.getByText(CLIENT_WATCHER.name, { exact: true })).toBeVisible();
      await expectAccessible(page);
    });

    // Only reachable signed in without a recent second step, so it can't be in APP_PATHS: the
    // Admin signs in with an email link, which doesn't count as one.
    test('the step-up page, after signing in with an email link', async ({ page }) => {
      await openSignInLink(page, await storeSignInLink(PLATFORM_ADMIN.email));
      await expect(page).toHaveURL(/\/auth\/verify\?callbackURL=%2Fdashboard/);
      await expect(page.getByRole('heading', { name: /^Confirm it.s you$/ })).toBeVisible();
      await expectAccessible(page);
    });

    test('the step-up page, after "Confirm with GitHub" didn’t confirm the session', async ({
      context,
      page,
    }) => {
      await openSignInLink(page, await storeSignInLink(PLATFORM_ADMIN.email));
      await expect(page).toHaveURL(/\/auth\/verify\?callbackURL=%2Fdashboard/);
      // GitHub isn't configured in these tests: the browser gets the cookie its callback leaves.
      await context.addCookies([
        {
          name: PROVIDER_STEP_UP_COOKIE,
          value: encodeURIComponent(providerStepUpCookieValue('github', 'mfa-off')),
          url: page.url(),
        },
      ]);
      await page.reload();
      await expect(page.getByRole('region', { name: 'GitHub confirmation' })).toBeVisible();
      await expectAccessible(page);
    });

    test('the step-up page, after "Confirm with GitHub" signed in with a different GitHub account', async ({
      page,
    }) => {
      await openSignInLink(page, await storeSignInLink(PLATFORM_ADMIN.email));
      await expect(page).toHaveURL(/\/auth\/verify\?callbackURL=%2Fdashboard/);
      // GitHub isn't configured in these tests: the browser comes back as the refusal sends it.
      await page.goto(
        `/auth/verify?${new URLSearchParams({
          callbackURL: '/dashboard',
          provider: 'github',
          error: REVERIFY_WRONG_ACCOUNT.code,
        })}`,
      );
      await expect(
        page.getByRole('alert').filter({ hasText: "GitHub couldn't confirm it's you" }),
      ).toBeVisible();
      await expectAccessible(page);
    });

    // A session of its own: signing in as someone changes what the shared Admin session shows.
    test('while signed in as a user: the banner, and their account pages', async ({ page }) => {
      await signIn(page, PLATFORM_ADMIN);
      await signInAsUser(page, CLIENT_WATCHER.name);
      await expectAccessible(page);
      await page.goto('/account/security');
      await expect(page.getByRole('main')).toContainText('account pages as they see them');
      await expectAccessible(page);
    });

    test.describe('signed in', () => {
      test.beforeEach(async ({ context }) => {
        await context.addCookies(adminCookies());
      });

      APP_PATHS.forEach((path) => {
        test(path, async ({ page }) => {
          await page.goto(resolvePath(path));
          await expectAccessible(page);
        });
      });

      test('an invitation addressed to the signed-in user, and an invite link', async ({
        page,
      }) => {
        await page.goto(adminInvitationPath);
        await expect(page.getByRole('button', { name: 'Accept invitation' })).toBeVisible();
        await expectAccessible(page);
        await page.goto(inviteLinkPath);
        await expect(page.getByRole('button', { name: 'Join', exact: true })).toBeVisible();
        await expectAccessible(page);
      });

      test('a request’s open filter menu, status select and dialogs', async ({ page, putBack }) => {
        await page.goto('/requests');
        await page.getByRole('button', { name: 'Type', exact: true }).click();
        await expect(page.getByRole('menu')).toBeVisible();
        await expectAccessible(page, '[role="menu"]');
        await page.keyboard.press('Escape');

        // The Tags filter's checkboxes, one ticked so its Clear link shows; on no request.
        const tagKeys = await storeTags('E2E filter look');
        putBack(() => removeTags(tagKeys));
        await page.goto(`/requests?tags=${tagKeys[0] ?? ''}`);
        await page.getByRole('button', { name: /^Tags: / }).click();
        await expect(page.getByRole('menuitem', { name: 'Clear tags' })).toBeVisible();
        await expectAccessible(page, '[role="menu"]');
        await page.keyboard.press('Escape');

        // The seeded request, which nothing here changes: the menus are only opened.
        await page.goto(`/requests/AD-${SEEDED_REQUESTS.waiting.number}`);
        await page.getByRole('combobox', { name: 'Status' }).click();
        // The open list is named by the select's label, so a screen reader says which list it is.
        await expect(page.getByRole('listbox', { name: 'Status' })).toBeVisible();
        await expectAccessible(page, '[role="listbox"]');
        await page.keyboard.press('Escape');

        // What the activity shows, with the notes ticked along with Replies, and its order.
        await page.getByRole('button', { name: 'Show: Everything' }).click();
        await expect(page.getByRole('menuitemcheckbox', { name: 'Internal notes' })).toBeVisible();
        await expectAccessible(page, '[role="menu"]');
        await page.keyboard.press('Escape');
        await page.getByRole('button', { name: 'Oldest first' }).click();
        await expect(page.getByRole('menuitemradio', { name: 'Newest first' })).toBeVisible();
        await expectAccessible(page, '[role="menu"]');
        await page.keyboard.press('Escape');

        await page.getByRole('button', { name: 'Edit details' }).click();
        await expect(page.getByRole('dialog')).toBeVisible();
        await expectAccessible(page, '[role="dialog"]');
        await page.keyboard.press('Escape');

        // Everyone who can be subscribed, in their two groups; closed again without saving.
        await page.getByRole('button', { name: 'Change subscribers' }).click();
        await expect(page.getByRole('dialog', { name: 'Change who’s subscribed' })).toBeVisible();
        await expectAccessible(page, '[role="dialog"]');
        await page.keyboard.press('Escape');

        // The subscribers' names, behind their avatars: a panel next to the page, not over it.
        await page.getByRole('button', { name: /^Show the \d+ subscribers?$/ }).click();
        await expect(page.getByRole('dialog', { name: 'Subscribers' })).toBeVisible();
        await expectAccessible(page);
      });

      test('a request’s Change tags dialog, with its list open and a tag chosen', async ({
        putBack,
        page,
      }) => {
        // Stored for this scan and removed after it: the dialog is never saved.
        const keys = await storeTags('E2E look');
        putBack(() => removeTags(keys));
        await page.goto(`/requests/AD-${SEEDED_REQUESTS.waiting.number}`);
        await page.getByRole('button', { name: 'Change tags' }).click();
        const dialog = page.getByRole('dialog', { name: 'Change this request’s tags' });
        await expect(dialog).toBeVisible();
        await expectAccessible(page, '[role="dialog"]');
        await dialog.getByRole('combobox', { name: 'Tags' }).click();
        await page.getByRole('option', { name: 'E2E look purple' }).click();
        await expect(dialog.getByRole('list', { name: 'Tags' })).toContainText('E2E look purple');
        await expect(page.getByRole('listbox', { name: 'Tags' })).toBeVisible();
        await expectAccessible(page);
      });

      test('a request’s fields, and its Edit fields dialog with an input of every kind', async ({
        putBack,
        page,
      }) => {
        // Stored for this scan and removed after it: the dialog is never saved.
        const keys = await storeFields('E2E look fields', { everyKind: true });
        putBack(() => removeFields(keys));
        await page.goto(`/requests/AD-${SEEDED_REQUESTS.waiting.number}`);
        await expect(page.getByRole('region', { name: 'Fields', exact: true })).toContainText(
          'E2E look fields notes',
        );
        await expectAccessible(page);
        await page
          .getByRole('region', { name: 'Details' })
          .getByRole('button', { name: 'Edit fields' })
          .click();
        const dialog = page.getByRole('dialog', { name: 'Edit this request’s fields' });
        await expect(dialog.getByRole('group', { name: 'E2E look fields urgent' })).toBeVisible();
        await expectAccessible(page, '[role="dialog"]');
        await dialog.getByRole('combobox', { name: 'E2E look fields choice' }).click();
        await expect(page.getByRole('listbox', { name: 'E2E look fields choice' })).toBeVisible();
        await expectAccessible(page, '[role="listbox"]');
        await page.keyboard.press('Escape');
      });

      test('a request’s reply, with the list of people at @ open', async ({ page }) => {
        // The seeded request, which nothing here changes: nothing is sent.
        await page.goto(`/requests/AD-${SEEDED_REQUESTS.waiting.number}`);
        const reply = page.getByRole('textbox', { name: 'Your reply' });
        await expect(reply).toHaveAttribute('contenteditable', 'true');
        await reply.click();
        await page.keyboard.type('@e2e');
        await expect(page.getByRole('listbox', { name: 'People to mention' })).toBeVisible();
        await expectAccessible(page);
      });

      test('a request’s reply, with its editor opened large', async ({ page }) => {
        // The seeded request, which nothing here changes: nothing is written or sent.
        await page.goto(`/requests/AD-${SEEDED_REQUESTS.waiting.number}`);
        const large = page.getByRole('button', { name: 'Large view' });
        // The button waits for the editor to load.
        await expect(large).toBeEnabled();
        await large.click();
        await expect(page.getByRole('dialog', { name: 'Your reply' })).toBeVisible();
        await expectAccessible(page, '[role="dialog"]');
      });

      test('a description being edited, and the earlier versions of an edited one', async ({
        page,
      }) => {
        // A request of the test's own: the description is edited and saved.
        const number = await storeOwnRequest({
          title: 'A description edited for the scan',
          description: 'As it was first written.',
        });
        await page.goto(`/requests/AD-${number}`);
        const description = page.getByRole('region', { name: 'Description' });
        await description.getByRole('button', { name: 'Edit description' }).click();
        const editor = await markdownEditor(page, 'Description');
        await expect(editor).toBeFocused();
        await page.keyboard.type(' And as it was changed.');
        await expectAccessible(page);

        await description.getByRole('button', { name: 'Save' }).click();
        await expect(toasts(page)).toContainText('Changes saved.');
        await description.getByRole('button', { name: 'Edited' }).click();
        await expect(page.getByRole('dialog', { name: 'Earlier versions' })).toBeVisible();
        await expectAccessible(page, '[role="dialog"]');
      });

      test('the tab an internal note is written on, and a conversation with a note', async ({
        page,
      }) => {
        // A request of the test's own: a note is added to it.
        const number = await storeOwnRequest({ title: 'A note added for the scan' });
        await page.goto(`/requests/AD-${number}`);
        await page
          .getByRole('tablist', { name: 'Write' })
          .getByRole('tab', { name: 'Internal note' })
          .click();
        const note = await markdownEditor(page, 'Your note');
        await note.click();
        await page.keyboard.type('Probably the toner.');
        await page.getByRole('button', { name: 'Add note' }).click();
        await expect(toasts(page)).toContainText('Note added.');
        await expect(page.getByRole('region', { name: 'Conversation' })).toContainText(
          'Internal note',
        );
        await expectAccessible(page);
      });

      test('a request with attachments, previews among them', async ({ page }) => {
        const number = await storeOwnRequest({ title: 'Attachments for the scan' });
        // A one-pixel WebP, as a preview the server drew.
        const preview = Uint8Array.from(
          atob('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA=='),
          (character) => character.charCodeAt(0),
        );
        await storeAttachment(number, {
          name: 'error.png',
          contentType: 'image/png',
          bytes: Uint8Array.from(
            atob(
              'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
            ),
            (character) => character.charCodeAt(0),
          ),
          preview,
        });
        await storeAttachment(number, {
          name: 'invoice.pdf',
          contentType: 'application/pdf',
          bytes: new TextEncoder().encode('%PDF-1.7'),
          preview,
        });
        // A video's frame carries a play mark.
        await storeAttachment(number, {
          name: 'demo.webm',
          contentType: 'video/webm',
          bytes: new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]),
          preview,
        });
        await storeAttachment(number, {
          name: 'printer.log',
          contentType: 'text/plain',
          bytes: new TextEncoder().encode('printer offline'),
        });
        await page.goto(`/requests/AD-${number}`);
        const description = page.getByRole('region', { name: 'Description' });
        await expect(description.getByRole('list', { name: '4 attachments' })).toBeVisible();
        await expect(description.locator('svg.lucide-play')).toBeVisible();
        await expect(page.getByRole('region', { name: 'Files (4)' })).toBeVisible();
        await expectAccessible(page);

        // The viewer, open on the PDF, then on the video and the log's text.
        await description.getByRole('button', { name: /^Open invoice\.pdf/ }).click();
        await expect(page.getByRole('dialog', { name: 'invoice.pdf' })).toBeVisible();
        await expectAccessible(page);
        await page.getByRole('button', { name: 'Next file' }).click();
        await expect(page.getByRole('dialog', { name: 'demo.webm' })).toBeVisible();
        await expectAccessible(page);
        await page.getByRole('button', { name: 'Next file' }).click();
        await expect(page.getByRole('region', { name: 'printer.log, as text' })).toBeVisible();
        await expectAccessible(page);
      });

      test('a request’s Files card, with all of its files shown', async ({ page }) => {
        const number = await storeOwnRequest({ title: 'Seven files for the scan' });
        for (const n of [1, 2, 3, 4, 5, 6, 7]) {
          // eslint-disable-next-line no-await-in-loop -- In order, so the card lists them in that order.
          await storeAttachment(number, {
            name: `part-${n}.log`,
            contentType: 'text/plain',
            bytes: new TextEncoder().encode(`part ${n}`),
          });
        }
        await page.goto(`/requests/AD-${number}`);
        const card = page.getByRole('region', { name: 'Files (7)' });
        await card.getByRole('button', { name: 'Show all 7 files' }).click();
        await expect(card.getByRole('listitem')).toHaveCount(7);
        await expectAccessible(page);
      });

      test('a reply with files waiting to be sent, an image among them', async ({ page }) => {
        const number = await storeOwnRequest({ title: 'Files waiting for the scan' });
        await page.goto(`/requests/AD-${number}`);
        const chooser = page.waitForEvent('filechooser');
        await page.getByRole('button', { name: 'Attach files' }).click();
        await (
          await chooser
        ).setFiles([
          {
            name: 'error.png',
            mimeType: 'image/png',
            buffer: Buffer.from(
              'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
              'base64',
            ),
          },
          { name: 'printer.log', mimeType: 'text/plain', buffer: Buffer.from('printer offline') },
        ]);
        await expect(page.getByRole('list', { name: '2 files to send' })).toBeVisible();
        await expect(page.getByText('Wait until the files are uploaded to send.')).toBeHidden();
        await expectAccessible(page);
      });

      test('the fields of an SFTP server on the Requests tab of Settings', async ({ page }) => {
        // Only chosen in the select: nothing is saved. Opening it needs a recent second step.
        await backdateMfaConfirmation(PLATFORM_ADMIN.email, 0);
        await page.goto('/admin/settings/requests');
        const dialog = await openSetting(page, 'Where files are kept');
        await dialog.getByRole('combobox', { name: 'Storage' }).click();
        await page.getByRole('option', { name: /A folder on another server/ }).click();
        await expect(dialog.getByRole('textbox', { name: 'Host key fingerprint' })).toBeVisible();
        await expectAccessible(page);
      });

      test('the dialog that adds a request type', async ({ page }) => {
        // Only opened and closed: nothing is added.
        await page.goto('/admin/settings/requests');
        await page
          .getByRole('region', { name: 'Request types' })
          .getByRole('button', { name: 'Add type' })
          .click();
        const dialog = page.getByRole('dialog', { name: 'Add a request type' });
        await expect(dialog).toBeVisible();
        await expectAccessible(page, '[role="dialog"]');
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
      });

      test('the Tags card with a tag in every tone, and the dialog that edits one', async ({
        putBack,
        page,
      }) => {
        // Stored for this scan and removed after it; the dialog is only opened and closed.
        const keys = await storeTags('E2E tone');
        putBack(() => removeTags(keys));
        await page.goto('/admin/settings/requests');
        const card = page.getByRole('region', { name: 'Tags' });
        await expect(card.getByRole('list', { name: 'Tags' })).toContainText('E2E tone purple');
        await expectAccessible(page);
        await card.getByRole('button', { name: 'Edit E2E tone blue' }).click();
        const dialog = page.getByRole('dialog', { name: 'Edit E2E tone blue' });
        await expect(dialog.getByRole('radio', { name: 'Blue' })).toBeChecked();
        await expectAccessible(page, '[role="dialog"]');
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
      });

      test('the Fields card, and the dialogs that add and edit a field with its options', async ({
        putBack,
        page,
      }) => {
        // Stored for this scan and removed after it; the dialogs are only opened and closed.
        const keys = await storeFields('E2E look');
        putBack(() => removeFields(keys));
        await page.goto('/admin/settings/requests');
        const card = page.getByRole('region', { name: 'Fields' });
        await expect(card.getByRole('list', { name: 'Fields' })).toContainText('E2E look notes');
        await expectAccessible(page);
        await card.getByRole('button', { name: 'Add field' }).click();
        const add = page.getByRole('dialog', { name: 'Add a field' });
        await add.getByRole('combobox', { name: 'Kind' }).click();
        await page.getByRole('option', { name: 'Choice' }).click();
        await expect(add.getByRole('group', { name: 'Options' })).toBeVisible();
        await expectAccessible(page, '[role="dialog"]');
        await page.keyboard.press('Escape');
        await expect(add).toHaveCount(0);
        await card.getByRole('button', { name: 'Edit E2E look choice' }).click();
        const edit = page.getByRole('dialog', { name: 'Edit E2E look choice' });
        await expect(edit.getByRole('button', { name: 'Restore option 2' })).toBeVisible();
        await expectAccessible(page, '[role="dialog"]');
        await page.keyboard.press('Escape');
        await expect(edit).toHaveCount(0);
      });

      test('the dialog that adds a shared reply, with its placeholder menu', async ({ page }) => {
        // Only opened and closed: nothing is added.
        await page.goto('/admin/settings/requests');
        await page
          .getByRole('region', { name: 'Shared replies' })
          .getByRole('button', { name: 'Add reply' })
          .click();
        const dialog = page.getByRole('dialog', { name: 'Add a shared reply' });
        await expect(dialog.getByRole('textbox', { name: 'Text' })).toHaveAttribute(
          'contenteditable',
          'true',
        );
        await expectAccessible(page, '[role="dialog"]');
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
      });

      test('the list of saved replies in a reply', async ({ page }) => {
        // Only opened and closed: nothing is put in.
        await page.goto(
          `/requests/AD-${await storeOwnRequest({ title: 'Saved replies, checked' })}`,
        );
        await expect(page.getByRole('textbox', { name: 'Your reply' })).toHaveAttribute(
          'contenteditable',
          'true',
        );
        await page.getByRole('button', { name: 'Saved replies' }).click();
        const dialog = page.getByRole('dialog', { name: 'Saved replies' });
        await expect(dialog.getByRole('button', { name: 'Save as a reply' })).toBeVisible();
        await expect(dialog.getByRole('status')).toHaveCount(0);
        await expectAccessible(page, '[role="dialog"]');
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
      });

      test('the dialogs of the mail server, incoming mail, a sign-in provider and inviting staff', async ({
        page,
      }) => {
        // Only opened and closed: nothing is saved. Opening them needs a recent second step.
        await backdateMfaConfirmation(PLATFORM_ADMIN.email, 0);
        await page.goto('/admin/settings');
        for (const name of ['Mail server', 'Incoming mail']) {
          // eslint-disable-next-line no-await-in-loop -- One dialog is open at a time.
          const dialog = await openSetting(page, name);
          // eslint-disable-next-line no-await-in-loop -- One dialog is open at a time.
          await expectAccessible(page, '[role="dialog"]');
          // eslint-disable-next-line no-await-in-loop -- One dialog is open at a time.
          await page.keyboard.press('Escape');
          // eslint-disable-next-line no-await-in-loop -- One dialog is open at a time.
          await expect(dialog).toHaveCount(0);
        }
        // The dialog of a sign-in provider has a title of its own, and Microsoft's more fields.
        for (const name of ['GitHub', 'Microsoft']) {
          // eslint-disable-next-line no-await-in-loop -- One dialog is open at a time.
          await page.getByRole('button', { name: `Set up ${name}` }).click();
          const provider = page.getByRole('dialog', { name: `Sign in with ${name}` });
          // eslint-disable-next-line no-await-in-loop -- One dialog is open at a time.
          await expect(provider).toBeVisible();
          // eslint-disable-next-line no-await-in-loop -- One dialog is open at a time.
          await expectAccessible(page, '[role="dialog"]');
          // eslint-disable-next-line no-await-in-loop -- One dialog is open at a time.
          await page.keyboard.press('Escape');
          // eslint-disable-next-line no-await-in-loop -- One dialog is open at a time.
          await expect(provider).toHaveCount(0);
        }
        await page.goto('/admin/settings/staff');
        await page.getByRole('button', { name: 'Invite', exact: true }).click();
        await expect(page.getByRole('dialog', { name: 'Invite by email' })).toBeVisible();
        await expectAccessible(page, '[role="dialog"]');
      });

      test('the dialogs of a company that invite people, and the invite link shown once', async ({
        page,
      }) => {
        await page.goto(`/companies/${COMPANY_SLUG}/members`);
        await page.getByRole('button', { name: 'Invite', exact: true }).click();
        const invite = page.getByRole('dialog', { name: 'Invite by email' });
        await expect(invite.getByRole('textbox', { name: 'Email addresses' })).toBeVisible();
        await expectAccessible(page, '[role="dialog"]');
        await page.keyboard.press('Escape');
        await expect(invite).toHaveCount(0);

        await page.getByRole('button', { name: 'Create invite link' }).click();
        const link = page.getByRole('dialog', { name: 'Create invite link' });
        await expect(link.getByRole('combobox', { name: 'Valid for' })).toBeVisible();
        await expectAccessible(page, '[role="dialog"]');

        // Creating it adds one single-use link to the company, which nothing else counts.
        await link.getByRole('button', { name: 'Create invite link' }).click();
        await expect(link.getByRole('textbox', { name: 'Invite link' })).toBeVisible();
        await expectAccessible(page, '[role="dialog"]');
        await link.getByRole('button', { name: 'Done' }).click();
        await expect(link).toHaveCount(0);
      });

      test('the dialog that adds a webhook', async ({ page }) => {
        // Only opened and closed: nothing is added. Opening it needs a recent second step.
        await backdateMfaConfirmation(PLATFORM_ADMIN.email, 0);
        await page.goto('/admin/settings/integrations');
        await page
          .getByRole('region', { name: 'Webhooks' })
          .getByRole('button', { name: 'Add webhook' })
          .click();
        const dialog = page.getByRole('dialog', { name: 'Add a webhook' });
        await expect(dialog).toBeVisible();
        await dialog.getByRole('radio', { name: 'Chosen types' }).check();
        await expectAccessible(page, '[role="dialog"]');
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
      });

      test('the dialog that edits an SLA, with its times', async ({ page, putBack }) => {
        // Only opened and closed: nothing is saved.
        const name = 'E2E SLA looked at';
        putBack(() => removeSlas([name]));
        await storeSla(name);
        await page.goto('/admin/settings/slas');
        await page.getByRole('button', { name: `Edit ${name}` }).click();
        const dialog = page.getByRole('dialog', { name: `Edit ${name}` });
        await expect(dialog.getByRole('group', { name: 'Hotfix' })).toBeVisible();
        await expectAccessible(page, '[role="dialog"]');
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
        // The SLAs tab of Reports, there once there is an SLA.
        await page.goto('/admin/reports/slas');
        await expect(page.getByRole('region', { name: 'Deadlines met and missed' })).toBeVisible();
        await expectAccessible(page);
      });

      test('the companies table with its SLA column', async ({ page, putBack }) => {
        const kept = 'E2E SLA table, kept';
        const old = 'E2E SLA table, archived';
        putBack(() => removeSlas([kept, old]));
        await giveCompanySla(COMPANY_SLUG, await storeSla(kept));
        const archived = await storeSla(old);
        await giveCompanySla(OWNED_COMPANY_SLUG, archived);
        await archiveStoredSla(archived);
        // Companies with an SLA and without one ("No SLA").
        await page.goto('/admin/companies');
        const table = page.getByRole('main').getByRole('table');
        await expect(table.getByRole('columnheader', { name: 'SLA', exact: true })).toBeVisible();
        await expect(
          table.getByRole('cell', { name: 'No SLA', exact: true }).first(),
        ).toBeVisible();
        await expectAccessible(page);
        // A company whose SLA is archived.
        await page.goto(`/admin/companies?q=${OWNED_COMPANY_SLUG}`);
        await expect(table.getByRole('row').filter({ hasText: OWNED_COMPANY_SLUG })).toContainText(
          old,
        );
        await expect(table.getByRole('cell', { name: `${old} Archived` })).toBeVisible();
        await expectAccessible(page);
      });

      test('a company’s SLA tab, with its times and the SLA choice', async ({ page, putBack }) => {
        const name = 'E2E SLA tab, staff';
        putBack(() => removeSlas([name]));
        await giveCompanySla(COMPANY_SLUG, await storeSla(name));
        await page.goto(`/companies/${COMPANY_SLUG}/sla`);
        await expect(page.getByRole('region', { name: 'SLA' })).toContainText(name);
        await expect(page.getByRole('list', { name: 'Times by request type' })).toBeVisible();
        await expectAccessible(page);
        // The dialog that chooses it, opened with what's saved and closed again.
        await page.getByRole('button', { name: 'Edit Current SLA' }).click();
        const dialog = page.getByRole('dialog', { name: 'Current SLA' });
        await expect(dialog.getByRole('combobox', { name: 'SLA' })).toHaveText(name);
        await expectAccessible(page, '[role="dialog"]');
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
      });

      test('a company’s Hours tab, with a bundle of reserved hours', async ({ page, putBack }) => {
        putBack(() => setLoggingTime(false));
        putBack(() => removeBundles(COMPANY_SLUG));
        await setLoggingTime(true, 15);
        await storeBundle(COMPANY_SLUG, {
          minutes: 600,
          startsOn: '2026-01-01',
          reference: 'INV-E2E-A11Y',
        });
        await page.goto(`/companies/${COMPANY_SLUG}/hours`);
        await expect(page.getByRole('region', { name: 'Bundles' })).toContainText('INV-E2E-A11Y');
        await expectAccessible(page);
      });

      test('a company’s Data tab, without copies', async ({ page }) => {
        await page.goto(`/companies/${COMPANY_SLUG}/data`);
        await expect(page.getByRole('button', { name: 'Make a copy' })).toBeVisible();
        await expectAccessible(page);
      });

      test('a company’s Apps tab and an app’s page, with someone connected', async ({
        page,
        putBack,
      }) => {
        const name = 'E2E App looked at';
        putBack(() => setApi(false));
        putBack(() => removeOAuthAppsNamed(name));
        await setApi(true);
        const id = await addOAuthApp(name, 'http://127.0.0.1/callback', {
          company: COMPANY_SLUG,
          connectedBy: CLIENT_WATCHER.email,
        });
        await page.goto(`/companies/${COMPANY_SLUG}/apps`);
        await expect(page.getByRole('link', { name })).toBeVisible();
        await expectAccessible(page);
        await page.goto(`/companies/${COMPANY_SLUG}/apps/${id}`);
        await expect(page.getByRole('region', { name: 'Connected people' })).toContainText(
          CLIENT_WATCHER.name,
        );
        await expectAccessible(page);
      });

      test('the hours report, with a bundle of reserved hours', async ({ page, putBack }) => {
        putBack(() => setLoggingTime(false));
        putBack(() => removeBundles(COMPANY_SLUG));
        await setLoggingTime(true, 15);
        await storeBundle(COMPANY_SLUG, {
          minutes: 600,
          startsOn: '2026-01-01',
          reference: 'INV-E2E-A11Y',
        });
        await page.goto('/admin/reports/hours');
        await expect(
          page.getByRole('region', { name: 'Reserved hours left', exact: true }),
        ).toBeVisible();
        await expectAccessible(page);
        // With the rules of how it's counted open.
        await page.getByText('How this is counted').click();
        await expect(page.getByText('Removed time and removed bundles')).toBeVisible();
        await expectAccessible(page);
      });

      test('the Preferences tab, with the emails about reserved hours', async ({
        page,
        putBack,
      }) => {
        putBack(() => setLoggingTime(false));
        await setLoggingTime(true, 15);
        await page.goto('/account/preferences');
        await expect(
          page.getByRole('button', { name: 'Turn on Emails about reserved hours' }),
        ).toBeVisible();
        await expectAccessible(page);
      });

      test('a merged request, with its notice and the merge in both histories', async ({
        page,
      }) => {
        const original = await storeOwnRequest({ title: 'The original of a merge, for the scan' });
        const duplicate = await storeOwnRequest({ title: 'A duplicate, for the scan' });
        await storeMerge(duplicate, original, PLATFORM_ADMIN.email);
        await page.goto(`/requests/AD-${String(duplicate)}`);
        await expect(page.getByRole('main')).toContainText('This request was merged into');
        await expectAccessible(page);
        await page.goto(`/requests/AD-${String(original)}`);
        await expect(page.getByRole('region', { name: 'Conversation' })).toContainText(
          'into this request.',
        );
        await expectAccessible(page);
      });

      test('a rated request, and the Ratings card of the report', async ({ page, putBack }) => {
        putBack(() => setRatings(false));
        await setRatings(true);
        const number = await storeOwnRequest({ title: 'A rated request', status: 'done' });
        await storeRating(number, REQUESTS_CLIENT.email, 4, 'Quick and clear.');
        await page.goto(`/requests/AD-${number}`);
        const details = page.getByRole('region', { name: 'Details' });
        await expect(details.getByRole('img', { name: '4 of 5 stars' })).toBeVisible();
        await expectAccessible(page);
        await page.goto('/admin/reports');
        await expect(page.getByRole('region', { name: 'Latest ratings' })).toContainText(
          'Quick and clear.',
        );
        await expectAccessible(page);
      });

      test('a request’s deadlines in its details, and their labels in the list', async ({
        putBack,
        page,
      }) => {
        const name = 'E2E SLA deadlines';
        putBack(() => removeSlas([name]));
        const number = await storeOwnRequest({ title: 'A request with late deadlines' });
        await storeLateDeadlines(number, await storeSla(name));
        await page.goto(`/requests/AD-${number}`);
        const details = page.getByRole('region', { name: 'Details' });
        await expect(details).toContainText('Overdue');
        await expect(page.getByRole('region', { name: 'Dates and deadlines' })).toContainText(
          'Paused',
        );
        await expectAccessible(page);
        await page.goto('/requests');
        await expect(
          page
            .getByRole('main')
            .getByRole('row')
            .filter({ hasText: `AD-${number}` }),
        ).toContainText('Response overdue');
        await expectAccessible(page);
      });

      test('the dialogs of the SLAs tab', async ({ page }) => {
        // Only opened and closed: nothing is saved. The working time shows before the first SLA too.
        await page.goto('/admin/settings/slas');
        await inOrder(
          [
            ['Add SLA', 'Add an SLA'],
            ['Edit Business hours', 'Business hours'],
            ['Add closed day', 'Add a closed day'],
          ] as const,
          async ([button, title]) => {
            await page.getByRole('button', { name: button }).click();
            const dialog = page.getByRole('dialog', { name: title });
            await expect(dialog).toBeVisible();
            await expectAccessible(page, '[role="dialog"]');
            await page.keyboard.press('Escape');
            await expect(dialog).toHaveCount(0);
          },
        );
      });

      test('the dialogs of the request settings, and the question before ratings go off', async ({
        putBack,
        page,
      }) => {
        // Only opened and closed: nothing is saved.
        await setRatings(true);
        putBack(() => setRatings(false));
        await page.goto('/admin/settings/requests');
        await inOrder(
          ['Request numbers', 'Requests raised by email', 'Time and reserved hours'] as const,
          async (name) => {
            const dialog = await openSetting(page, name);
            await expectAccessible(page, '[role="dialog"]');
            await dialog.getByRole('button', { name: 'Cancel' }).click();
            await expect(dialog).toHaveCount(0);
          },
        );
        await page.getByRole('button', { name: 'Turn off Ratings' }).click();
        const question = page.getByRole('alertdialog', { name: 'Turn off ratings?' });
        await expect(question).toBeVisible();
        await expectAccessible(page, '[role="alertdialog"]');
        await question.getByRole('button', { name: 'Cancel' }).click();
      });

      test('a webhook’s page, turned off, with its deliveries', async ({ page, putBack }) => {
        const name = 'E2E Looked at';
        putBack(() => removeWebhooks([name]));
        await page.goto(`/admin/settings/webhooks/${await storeWebhookToLookAt(name)}`);
        await expect(page.getByRole('region', { name })).toContainText('Off: kept failing');
        await expect(page.getByRole('table', { name: /^Deliveries/ })).toBeVisible();
        await expectAccessible(page);
      });

      test('an app’s page', async ({ page, putBack }) => {
        const name = 'E2E App looked at';
        putBack(() => removeOAuthAppsNamed(name));
        await page.goto(`/admin/settings/apps/${await addOAuthApp(name, 'http://127.0.0.1/cb')}`);
        await expect(page.getByRole('main')).toContainText('http://127.0.0.1/cb');
        await expectAccessible(page);
      });

      test('the time zone select, open, searched and with nothing found', async ({ page }) => {
        // Only opened and searched: nothing is saved.
        await page.goto('/account/preferences');
        await page.getByRole('button', { name: 'Edit Time zone' }).click();
        const field = page
          .getByRole('dialog', { name: 'Time zone' })
          .getByRole('combobox', { name: 'Time zone' });
        const panel = await searchSelect(field, 'am');
        await expect(panel.getByRole('group', { name: 'Americas' })).toBeVisible();
        // Not a modal layer: the page around it stays reachable, so it's scanned too.
        await expectAccessible(page);

        await page.keyboard.type('xyz');
        await expect(panel).toContainText('No options match your search.');
        await expectAccessible(page);
      });

      test('the dialogs of the general settings', async ({ page }) => {
        // Only opened: nothing is saved.
        await page.goto('/admin/settings');
        await inOrder(
          [
            'Name shown to users',
            'Languages',
            'Default time zone',
            'Default time format',
            'Light and dark mode',
            'Logo',
            'Browser tab icon',
            'Brand colours',
          ],
          async (name) => {
            const dialog = await openSetting(page, name);
            await expectAccessible(page, '[role="dialog"]');
            await page.keyboard.press('Escape');
            await expect(dialog).toHaveCount(0);
          },
        );
      });

      test('a toast', async ({ page }) => {
        // Saving the staff name unchanged changes nothing, but shows its toast.
        await page.goto('/admin/settings');
        await openSetting(page, 'Name shown to users');
        await page.getByRole('button', { name: 'Save name' }).click();
        await expect(toasts(page)).toContainText('Name saved.');
        await expectAccessible(page);
      });

      test('a sign-in link page for another account', async ({ page }) => {
        await page.goto(await storeSignInLink(CLIENT_WATCHER.email));
        await expect(page.getByRole('status')).toBeVisible();
        await expectAccessible(page);
      });

      test('the notice after a provider was connected at sign-in', async ({ context, page }) => {
        await page.goto('/dashboard');
        await context.addCookies([
          {
            name: PROVIDER_LINKED_COOKIE,
            value: encodeURIComponent(providerLinkedCookieValue('github', 'adiutor-tests')),
            url: page.url(),
          },
        ]);
        await page.reload();
        await expect(page.getByRole('region', { name: 'GitHub connected' })).toBeVisible();
        await expectAccessible(page);
      });

      test('open menus, selects and dialogs', async ({ page }) => {
        await page.goto(`/companies/${companyId}/members`);

        await page.getByRole('button', { name: /^Account menu/ }).click();
        await expect(page.getByRole('menu')).toBeVisible();
        await expectAccessible(page, '[role="menu"]');
        await page.keyboard.press('Escape');

        await page.getByRole('combobox', { name: `Role of ${CLIENT_WATCHER.name}` }).click();
        await expect(page.getByRole('listbox')).toBeVisible();
        await expectAccessible(page, '[role="listbox"]');
        await page.keyboard.press('Escape');

        await page.getByRole('button', { name: `Remove ${CLIENT_WATCHER.name}` }).click();
        await expect(page.getByRole('alertdialog')).toBeVisible();
        await expectAccessible(page, '[role="alertdialog"]');
        await page.getByRole('button', { name: 'Cancel' }).click();
      });

      test('the projects: the list, the new form, a project and its settings, with each dialog', async ({
        page,
        putBack,
      }) => {
        const { key, name } = await storeProjectToLookAt(putBack, 'work');

        await page.goto('/projects');
        await expect(page.getByRole('link', { name })).toBeVisible();
        await expectAccessible(page);
        await page.goto('/projects?filter=archived');
        await expect(page.getByRole('link', { name: 'Archived', exact: true })).toHaveAttribute(
          'aria-current',
          'page',
        );
        await expectAccessible(page);
        await page.goto('/projects/new');
        await markdownEditor(page, 'Description (optional)');
        await expectAccessible(page);
        await page.goto(`/projects/${key}`);
        await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
        await expectAccessible(page);

        await page.goto(`/projects/${key}/settings`);
        await expect(page.getByRole('region', { name: 'Details' })).toBeVisible();
        await expectAccessible(page);
        await inOrder(['Name', 'Description', 'Lead'], async (setting) => {
          const dialog = await openSetting(page, setting);
          if (setting === 'Description') {
            await markdownEditor(page, 'Description');
          }
          await expectAccessible(page, '[role="dialog"]');
          await page.keyboard.press('Escape');
          await expect(dialog).toBeHidden();
        });
        await inOrder(['Add member', 'Give access'], async (button) => {
          await page.getByRole('button', { name: button }).click();
          await expect(page.getByRole('dialog')).toBeVisible();
          await expectAccessible(page, '[role="dialog"]');
          await page.keyboard.press('Escape');
          await expect(page.getByRole('dialog')).toBeHidden();
        });
        await page.getByRole('combobox', { name: `Level of ${COMPANY_NAME}` }).click();
        await expect(page.getByRole('listbox')).toBeVisible();
        await expectAccessible(page, '[role="listbox"]');
        await page.keyboard.press('Escape');
        await inOrder(
          [`Remove ${PLATFORM_ADMIN.name}`, `Remove ${COMPANY_NAME}`, 'Archive project'],
          async (button) => {
            await page.getByRole('button', { name: button }).click();
            await expect(page.getByRole('alertdialog')).toBeVisible();
            await expectAccessible(page, '[role="alertdialog"]');
            await page.getByRole('button', { name: 'Cancel' }).click();
            await expect(page.getByRole('alertdialog')).toBeHidden();
          },
        );
      });

      test('a project’s filled Overview: tasks per status, overdue tasks, milestones and the workload graph', async ({
        page,
        putBack,
      }) => {
        const { key } = await storeProjectToLookAt(putBack, 'work');
        // An open milestone past due with progress, one still ahead and a closed one.
        const launch = await storeMilestone(key, { name: 'Launch', dueOn: '2026-02-01' });
        await storeMilestone(key, { name: 'Beta', dueOn: '2099-01-01' });
        const kickoff = await storeMilestone(key, { name: 'Kickoff', closed: true });
        const overdue = await storeTask(key, {
          title: 'Draft the brief',
          status: 'in_progress',
          dueOn: '2026-01-06',
          milestoneId: launch,
        });
        await storeTask(key, { title: 'Ship the logo', status: 'done', milestoneId: launch });
        await storeTask(key, { title: 'Hold the kickoff', status: 'done', milestoneId: kickoff });
        await storeTask(key, { title: 'Review the page', status: 'in_review' });
        await storeTask(key, { title: 'Drop the video', status: 'cancelled' });
        await storeSubtask(key, overdue, { title: 'Outline the brief', status: 'todo' });
        await storeTaskAssignee(overdue, PLATFORM_ADMIN.email);

        await page.goto(`/projects/${key}`);
        const workload = page.getByRole('region', { name: 'Workload' });
        await expect(workload.locator('.recharts-wrapper .recharts-surface')).toBeVisible();
        await expect(page.getByRole('region', { name: 'Overdue' })).toContainText(overdue);
        await page
          .getByRole('region', { name: 'Milestones' })
          .getByRole('button', { name: /^Closed milestones/ })
          .click();
        await expect(page.getByRole('link', { name: 'Kickoff' })).toBeVisible();
        await expectAccessible(page);
      });

      test('a project’s milestones and labels: the Settings cards with their dialogs, the list’s filter menus and a task’s dialogs', async ({
        page,
        putBack,
      }) => {
        const { key } = await storeProjectToLookAt(putBack, 'work');
        const launch = await storeMilestone(key, {
          name: 'Launch',
          description: 'The website goes live.',
          dueOn: '2030-03-01',
        });
        await storeMilestone(key, { name: 'Handover', closed: true });
        // A second open one, so the task's menu can change its milestone.
        await storeMilestone(key, { name: 'Follow-up' });
        const design = await storeLabel(key, 'Design', 'blue');
        await storeLabel(key, 'Needs review', 'red');
        const reference = await storeTask(key, { milestoneId: launch });
        await storeTaskLabel(reference, design);

        await page.goto(`/projects/${key}/settings`);
        await expect(page.getByRole('region', { name: 'Milestones' })).toContainText('Launch');
        await expect(page.getByRole('region', { name: 'Labels' })).toContainText('Design');
        await expectAccessible(page);
        await inOrder(
          ['Add milestone', 'Edit Launch', 'Add label', 'Edit Design'],
          async (button) => {
            await page.getByRole('button', { name: button, exact: true }).click();
            await expect(page.getByRole('dialog')).toBeVisible();
            await expectAccessible(page, '[role="dialog"]');
            await page.keyboard.press('Escape');
            await expect(page.getByRole('dialog')).toBeHidden();
          },
        );
        await inOrder(['Close Launch', 'Archive Design'], async (button) => {
          await page.getByRole('button', { name: button }).click();
          await expect(page.getByRole('alertdialog')).toBeVisible();
          await expectAccessible(page, '[role="alertdialog"]');
          await page.getByRole('button', { name: 'Cancel' }).click();
          await expect(page.getByRole('alertdialog')).toBeHidden();
        });

        // The list with the filters applied, and each filter menu open.
        await page.goto(`/projects/${key}/tasks?milestone=${launch}&labels=design`);
        await expect(page.getByRole('link', { name: 'Replace the hero image' })).toBeVisible();
        await expectAccessible(page);
        await inOrder(['Milestone', 'Labels'], async (filter) => {
          await page.getByRole('button', { name: new RegExp(`^${filter}`) }).click();
          await expect(page.getByRole('menu')).toBeVisible();
          await expectAccessible(page, '[role="menu"]');
          await page.keyboard.press('Escape');
          await expect(page.getByRole('menu')).toBeHidden();
        });
        await page.goto(`/projects/${key}/board`);
        await expect(page.getByRole('link', { name: 'Replace the hero image' })).toBeVisible();
        await expectAccessible(page);

        // The task's page with both set, and the two dialogs from the "⋯" menus.
        await page.goto(`/tasks/${reference}`);
        await expect(page.getByRole('region', { name: 'Details' })).toContainText('Launch');
        await expectAccessible(page);
        await inOrder(
          [
            ['Actions for the milestone', 'Change milestone…'],
            ['Actions for the labels', 'Change labels…'],
          ],
          async ([menu, item]) => {
            await page.getByRole('button', { name: menu }).click();
            await expect(page.getByRole('menu')).toBeVisible();
            await expectAccessible(page, '[role="menu"]');
            await page.getByRole('menuitem', { name: item }).click();
            await expect(page.getByRole('dialog')).toBeVisible();
            await expectAccessible(page, '[role="dialog"]');
            await page.keyboard.press('Escape');
            await expect(page.getByRole('dialog')).toBeHidden();
          },
        );
      });

      test('the tasks: the table, the board, the new form, My tasks and a task’s page, with its people, files, checklist, subtasks, dialogs and versions', async ({
        page,
        putBack,
      }) => {
        const { key } = await storeProjectToLookAt(putBack, 'work');
        const reference = await storeTask(key, {
          description: 'What the **task** is about, with [a link](https://adiutor.dev).',
          priority: 'high',
          dueOn: '2026-01-05',
          estimateMinutes: 120,
        });
        await storeTask(key, { title: 'Check the contact form', status: 'in_review' });
        // Assigned to the staff Admin: the Tasks table's Assigned to column, My tasks and the
        // task's Details card show them.
        await storeTaskAssignee(reference, PLATFORM_ADMIN.email);
        // A file on the description: its tile under it, and the Files card.
        await storeTaskAttachment(reference, {
          name: 'brief.txt',
          contentType: 'text/plain',
          bytes: new TextEncoder().encode('the brief'),
        });
        // A subtask, done and assigned, and a checklist with an item ticked: both sections show.
        const subtask = await storeSubtask(key, reference, {
          title: 'Pick the photos',
          status: 'done',
          dueOn: '2026-01-04',
        });
        await storeTaskAssignee(subtask, PLATFORM_ADMIN.email);
        await storeChecklistItem(reference, 'Check the contrast', PLATFORM_ADMIN.email);
        await storeChecklistItem(reference, 'Test on phones');
        // An estimate and two time entries, past it together: the Time section and the
        // Details card's Time row show them.
        await storeTaskTime(reference, PLATFORM_ADMIN.email);
        await storeTaskTime(reference, PLATFORM_ADMIN.email, {
          workedOn: '2026-01-04',
          minutes: 45,
          description: 'Tested it on phones',
        });
        // A task it blocks and one it's related to, and a request linked to it: the Linked tasks
        // section and the Requests card show them.
        const blocked = await storeTask(key, { title: 'Publish the site', status: 'in_progress' });
        await storeTaskAssignee(blocked, PLATFORM_ADMIN.email);
        await storeTaskLink(reference, 'blocks', blocked);
        await storeTaskLink(
          reference,
          'related',
          await storeTask(key, { title: 'Plan the launch' }),
        );
        await storeTaskRequestLink(
          reference,
          await storeOwnRequest({ title: 'A request a task is linked to' }),
        );

        await page.goto(`/projects/${key}/tasks`);
        await expect(page.getByRole('link', { name: 'Replace the hero image' })).toBeVisible();
        await expectAccessible(page);
        await page.goto(`/projects/${key}/tasks?status=all&q=hero`);
        await expect(page.getByRole('link', { name: 'Replace the hero image' })).toBeVisible();
        await expectAccessible(page);
        // The board, with a card's Move menu open.
        await page.goto(`/projects/${key}/board`);
        await expect(page.getByRole('link', { name: 'Replace the hero image' })).toBeVisible();
        await expectAccessible(page);
        await page.getByRole('button', { name: `Move ${reference}` }).click();
        await expect(page.getByRole('menu')).toBeVisible();
        await expectAccessible(page, '[role="menu"]');
        await page.keyboard.press('Escape');
        await expect(page.getByRole('menu')).toBeHidden();
        await page.goto(`/projects/${key}/tasks/new`);
        await markdownEditor(page, 'Description (optional)');
        await expectAccessible(page);
        // The form for a subtask, and the subtask's page with its parent.
        await page.goto(`/projects/${key}/tasks/new?parent=${reference}`);
        await markdownEditor(page, 'Description (optional)');
        await expect(page.getByRole('heading', { name: 'New subtask' })).toBeVisible();
        await expectAccessible(page);
        await page.goto(`/tasks/${subtask}`);
        await expect(page.getByRole('link', { name: `Back to ${reference}` })).toBeVisible();
        await expectAccessible(page);
        // My tasks, with the task assigned to the staff Admin, and empty.
        await page.goto('/tasks');
        await expect(page.getByRole('link', { name: 'Replace the hero image' })).toBeVisible();
        await expectAccessible(page);
        await page.goto('/tasks?status=cancelled');
        await expect(page.getByText('No tasks match')).toBeVisible();
        await expectAccessible(page);

        // A task with a comment, a change and an edited description.
        await page.goto(`/tasks/${reference}`);
        const comment = await markdownEditor(page, 'Your comment');
        await comment.click();
        await page.keyboard.type('A comment to look at.');
        await page.getByRole('button', { name: 'Add comment' }).click();
        await expect(page.getByRole('region', { name: 'Activity' })).toContainText(
          'A comment to look at.',
        );
        await page.getByRole('combobox', { name: 'Status' }).click();
        await page.getByRole('option', { name: 'In progress' }).click();
        await expect(page.getByRole('region', { name: 'Activity' })).toContainText('In progress');
        await page.getByRole('button', { name: 'Edit description' }).click();
        const description = await markdownEditor(page, 'Description');
        await description.click();
        await page.keyboard.type(' More.');
        await page.getByRole('button', { name: 'Save', exact: true }).click();
        await expect(page.getByRole('button', { name: 'Edited' })).toBeVisible();
        await expectAccessible(page);

        await page.getByRole('button', { name: 'Edited' }).click();
        await expect(page.getByRole('dialog')).toBeVisible();
        await expectAccessible(page, '[role="dialog"]');
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toBeHidden();
        await page.getByRole('button', { name: 'Edit details' }).click();
        await expect(page.getByRole('dialog')).toBeVisible();
        await expectAccessible(page, '[role="dialog"]');
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toBeHidden();

        // The sections in the Description card: the checklist folded and open again, its form
        // open, a line's menu open, and the question and the dialog that menu opens. The
        // subtasks section starts folded, all its subtasks being done.
        const checklist = page.getByRole('group', { name: 'Checklist' });
        const subtasks = page.getByRole('group', { name: 'Subtasks' });
        await expect(subtasks.getByRole('button', { name: /^Subtasks/ })).toHaveAttribute(
          'aria-expanded',
          'false',
        );
        const checklistHeading = checklist.getByRole('button', { name: /^Checklist/ });
        await checklistHeading.click();
        await expect(checklistHeading).toHaveAttribute('aria-expanded', 'false');
        await expectAccessible(page);
        await checklistHeading.click();
        await expect(checklistHeading).toHaveAttribute('aria-expanded', 'true');
        await checklist.getByRole('button', { name: 'Add item' }).click();
        await expect(checklist.getByRole('textbox', { name: 'New item' })).toBeFocused();
        await expectAccessible(page);
        await checklist.getByRole('button', { name: 'Cancel' }).click();
        await expect(checklist.getByRole('textbox', { name: 'New item' })).toHaveCount(0);

        const lineMenu = checklist.getByRole('button', { name: 'Actions for “Test on phones”' });
        await lineMenu.click();
        await expect(page.getByRole('menu')).toBeVisible();
        await expectAccessible(page, '[role="menu"]');
        await page.getByRole('menuitem', { name: 'Remove' }).click();
        await expect(page.getByRole('alertdialog')).toBeVisible();
        await expectAccessible(page, '[role="alertdialog"]');
        await page.keyboard.press('Escape');
        await expect(page.getByRole('alertdialog')).toBeHidden();
        await lineMenu.click();
        await page.getByRole('menuitem', { name: 'Edit' }).click();
        await expect(page.getByRole('dialog', { name: 'Edit item' })).toBeVisible();
        await expectAccessible(page, '[role="dialog"]');
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toBeHidden();

        // The Add menu open, and its dialog for an existing task.
        await page.getByRole('button', { name: 'Add', exact: true }).click();
        await expect(page.getByRole('menu')).toBeVisible();
        await expectAccessible(page, '[role="menu"]');
        await page.getByRole('menuitem', { name: 'Existing task as a subtask…' }).click();
        await expect(page.getByRole('dialog', { name: 'Add an existing task' })).toBeVisible();
        await expectAccessible(page, '[role="dialog"]');
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toBeHidden();

        // The dialogs that change who's assigned and who's subscribed and that link a task (from
        // the Linked tasks section) and a request, and the subscribers' names (the staff Admin, who
        // commented).
        await inOrder(
          ['Change assignees', 'Change subscribers', 'Link task', 'Link a request'],
          async (button) => {
            await page.getByRole('button', { name: button }).click();
            await expect(page.getByRole('dialog')).toBeVisible();
            await expectAccessible(page, '[role="dialog"]');
            await page.keyboard.press('Escape');
            await expect(page.getByRole('dialog')).toBeHidden();
          },
        );
        await page.getByRole('button', { name: 'Show the 1 subscriber' }).click();
        await expect(page.getByRole('dialog', { name: 'Subscribers' })).toBeVisible();
        await expectAccessible(page, '[role="dialog"]');
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toBeHidden();

        // Removing the description's file asks first.
        await page.getByRole('button', { name: 'Remove brief.txt' }).click();
        await expect(page.getByRole('alertdialog')).toBeVisible();
        await expectAccessible(page, '[role="alertdialog"]');
        await page.getByRole('button', { name: 'Cancel' }).click();
        await expect(page.getByRole('alertdialog')).toBeHidden();
        // The section and the card with their links, as the dialogs left them.
        await expect(page.getByRole('group', { name: 'Linked tasks' })).toContainText(
          'Publish the site',
        );
        await expect(page.getByRole('region', { name: 'Requests', exact: true })).toContainText(
          'A request a task is linked to',
        );
      });

      test('a request’s Tasks card with a linked task, and its Turn into a task menu', async ({
        page,
        putBack,
      }) => {
        const { key } = await storeProjectToLookAt(putBack, 'work');
        const task = await storeTask(key, { title: 'Fix what the request is about' });
        const number = await storeOwnRequest({ title: 'A request with a task' });
        await storeTaskRequestLink(task, number);
        await page.goto(`/requests/AD-${number}`);
        const tasks = page.getByRole('region', { name: 'Tasks', exact: true });
        await expect(tasks).toContainText('Fix what the request is about');
        await expectAccessible(page);
        await tasks.getByRole('button', { name: 'Turn into a task' }).click();
        await expect(page.getByRole('menu')).toBeVisible();
        await expectAccessible(page, '[role="menu"]');
        await page.keyboard.press('Escape');
        await expect(page.getByRole('menu')).toBeHidden();
        await tasks.getByRole('button', { name: 'Link a task' }).click();
        await expect(page.getByRole('dialog', { name: 'Link a task' })).toBeVisible();
        await expectAccessible(page, '[role="dialog"]');
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toBeHidden();
      });

      test('the board with its row of buttons that jumps to a lane', async ({ page }) => {
        // Narrower than the five columns side by side, so the row shows.
        await page.setViewportSize({ width: 1100, height: 900 });
        await page.goto('/requests/board');
        await expect(page.getByRole('navigation', { name: 'Jump to a lane' })).toBeVisible();
        await expectAccessible(page);
      });

      test.describe('on a phone', () => {
        test.use({ viewport: { width: 375, height: 812 } });

        test('the sort menu', async ({ page }) => {
          await page.goto(resolvePath('/companies/{paging}/members'));

          await page.getByRole('button', { name: 'Sort members' }).click();
          await expect(page.getByRole('menu')).toBeVisible();
          await expectAccessible(page, '[role="menu"]');
        });

        test('the mobile menu', async ({ page }) => {
          await page.goto('/dashboard');
          await expectAccessible(page);

          await page.getByRole('button', { name: 'Open menu' }).click();
          const menu = page.getByRole('dialog', { name: 'Menu' });
          await expect(menu).toBeVisible();
          await expectAccessible(page, '[role="dialog"]');

          await menu.getByRole('button', { name: /^Account menu/ }).click();
          await expect(page.getByRole('menu')).toBeVisible();
          await expectAccessible(page, '[role="menu"]');
        });
      });
    });

    test.describe('signed in as someone at a company', () => {
      test('the dashboard of a Watcher without requests, and of someone in no company', async ({
        browser,
      }) => {
        const companyOfOwn = await createCompany({
          name: 'Adiutor Tests Quiet',
          slug: `quiet-${randomUUID().slice(0, 8)}`,
        });
        await inOrder([companyOfOwn, null], async (company) => {
          const person = {
            name: 'Quiet Watcher',
            email: freshAddress('a11y-quiet'),
            password: 'e2e-a11y-password',
          };
          await storePerson(person, company, 'watcher');
          const { cookies } = await storageStateFor(browser, person);
          const context = await browser.newContext({ colorScheme });
          await context.addCookies(cookies);
          const page = await context.newPage();
          await page.goto('/dashboard');
          await expect(page.getByRole('heading', { level: 1 })).toHaveText('Welcome, Quiet');
          await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link')).toHaveText(
            ['Dashboard'],
          );
          await expectAccessible(page);
          await context.close();
        });
      });

      test('their company’s SLA tab, as a Client', async ({ context, page, putBack }) => {
        const name = 'E2E SLA tab, company';
        putBack(() => removeSlas([name]));
        await giveCompanySla(COMPANY_SLUG, await storeSla(name));
        await context.addCookies(clientState.cookies);
        await page.goto(`/companies/${COMPANY_SLUG}/sla`);
        await expect(page.getByRole('region', { name: 'SLA' })).toContainText(name);
        await expectAccessible(page);
      });

      test('the consent page that connects an app, and the one that refuses it, as a Client', async ({
        context,
        page,
        putBack,
      }) => {
        const name = 'E2E App to allow';
        putBack(() => removeOAuthAppsNamed(name));
        putBack(() => setApi(false));
        await setApi(true);
        const query = new URLSearchParams({
          response_type: 'code',
          client_id: await addOAuthApp(name, 'http://127.0.0.1/cb'),
          redirect_uri: 'http://127.0.0.1:51234/cb',
          code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
          code_challenge_method: 'S256',
        });
        await context.addCookies(clientState.cookies);
        await page.goto(`/oauth/authorize?${query}`);
        await expect(
          page.getByRole('heading', { name: `${name} wants to use your account` }),
        ).toBeVisible();
        await expectAccessible(page);
        query.set('redirect_uri', 'https://adiutor.test/elsewhere');
        await page.goto(`/oauth/authorize?${query}`);
        await expect(page.getByRole('heading', { name: 'This app can’t connect' })).toBeVisible();
        await expectAccessible(page);
      });

      test('the projects list, a project’s page, its tasks, its board and a task, as a Client', async ({
        context,
        page,
        putBack,
      }) => {
        const { key, name } = await storeProjectToLookAt(putBack, 'follow');
        const reference = await storeTask(key, { description: 'What the **task** is about.' });
        await storeTaskAttachment(reference, {
          name: 'brief.txt',
          contentType: 'text/plain',
          bytes: new TextEncoder().encode('the brief'),
        });
        await context.addCookies(clientState.cookies);
        await page.goto('/projects');
        await expect(page.getByRole('link', { name })).toBeVisible();
        await expectAccessible(page);
        await page.goto(`/projects/${key}`);
        await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
        // Its numbers too: the one task is open and assigned to nobody.
        await expect(page.getByRole('region', { name: 'Workload' })).toContainText('Not assigned');
        await expectAccessible(page);
        await page.goto(`/projects/${key}/tasks`);
        await expect(page.getByRole('link', { name: 'Replace the hero image' })).toBeVisible();
        await expectAccessible(page);
        // The board, which they only read.
        await page.goto(`/projects/${key}/board`);
        await expect(page.getByRole('link', { name: 'Replace the hero image' })).toBeVisible();
        await expectAccessible(page);
        await page.goto(`/tasks/${reference}`);
        await expect(
          page.getByRole('heading', { level: 1, name: 'Replace the hero image' }),
        ).toBeVisible();
        await expect(page.getByRole('heading', { name: 'Files (1)' })).toBeVisible();
        await expectAccessible(page);
      });

      CLIENT_PATHS.forEach((path) => {
        test(`${path} as a Client`, async ({ context, page }) => {
          await context.addCookies(clientState.cookies);
          await page.goto(resolvePath(path));
          await expectAccessible(page);
        });
      });

      WATCHER_PATHS.forEach((path) => {
        test(`${path} as a Watcher`, async ({ context, page }) => {
          await context.addCookies(watcherState.cookies);
          await page.goto(resolvePath(path));
          await expectAccessible(page);
        });
      });

      test('a card’s Move menu on the board, and the question before cancelling, as a Client', async ({
        context,
        page,
      }) => {
        await context.addCookies(clientState.cookies);
        // The seeded open request, which stays as it is: the menu and the dialog are only opened.
        await page.goto(`/requests/board?q=${encodeURIComponent(SEEDED_REQUESTS.open.title)}`);
        await page.getByRole('button', { name: `Move AD-${SEEDED_REQUESTS.open.number}` }).click();
        const menu = page.getByRole('menu');
        // A Client closes a request or cancels it; the other lanes are the staff's.
        await expect(menu.getByRole('menuitem')).toHaveText(['Done', 'Cancelled']);
        await expectAccessible(page, '[role="menu"]');
        await menu.getByRole('menuitem', { name: 'Cancelled' }).click();
        await expect(page.getByRole('alertdialog')).toBeVisible();
        await expectAccessible(page, '[role="alertdialog"]');
        await page.keyboard.press('Escape');
        await expect(page.getByRole('alertdialog')).toBeHidden();
      });

      test('the editor of a reply, with formatted text in it', async ({ context, page }) => {
        await context.addCookies(clientState.cookies);
        // The seeded open request, which stays as it is: the reply is typed, never sent.
        await page.goto(`/requests/AD-${SEEDED_REQUESTS.open.number}`);
        const editor = await markdownEditor(page, 'Your reply');
        await editor.click();
        await page.keyboard.type('## A heading');
        await page.keyboard.press('Enter');
        await page.keyboard.type('With **bold**, `code` and https://adiutor.test/docs in it.');
        await page.keyboard.press('Enter');
        await page.keyboard.type('[ ] a thing to do');
        await page.keyboard.press('Enter');
        await page.keyboard.press('Enter');
        await page.keyboard.type('> a quotation');
        await page.keyboard.press('Enter');
        await page.keyboard.press('Enter');
        await page.keyboard.type('```ts ');
        await page.keyboard.type('const a = 1;');
        await expect(editor.getByRole('checkbox', { name: 'To do: a thing to do' })).toBeVisible();
        await expect(editor.locator('pre')).toHaveText('const a = 1;');
        await expectAccessible(page);

        // The toolbar's layers: the language menu of the block of code the cursor is in, the
        // heading menu, and the dialog for a link.
        const toolbar = page.getByRole('toolbar', { name: 'Formatting' });
        await expect(editor.locator('figcaption')).toHaveText('TypeScript');
        await expectAccessible(page);
        await toolbar.getByRole('button', { name: 'Language: TypeScript' }).click();
        await expect(page.getByRole('menu')).toBeVisible();
        await expectAccessible(page, '[role="menu"]');
        await page.keyboard.press('Escape');
        await toolbar.getByRole('button', { name: 'Heading' }).click();
        await expect(page.getByRole('menu')).toBeVisible();
        await expectAccessible(page, '[role="menu"]');
        await page.keyboard.press('Escape');
        await toolbar.getByRole('button', { name: 'Link' }).click();
        const dialog = page.getByRole('dialog', { name: 'Link' });
        await expect(dialog).toBeVisible();
        await dialog.getByRole('button', { name: 'Save link' }).click();
        await expect(dialog.getByRole('alert')).toBeVisible();
        await expectAccessible(page, '[role="dialog"]');
      });

      test('a solution that waits for the client’s approval, and the dialog that denies it', async ({
        context,
        page,
      }) => {
        await context.addCookies(clientState.cookies);
        // A request of the test's own, waiting for approval: the dialog is closed without answering.
        const number = await storeOwnRequest({
          title: 'A solution for the scan',
          status: 'proposed',
        });
        await page.goto(`/requests/AD-${number}`);
        await expect(
          page.getByRole('region', { name: 'The staff proposed a solution' }),
        ).toBeVisible();
        await expectAccessible(page);
        await page.getByRole('button', { name: 'Deny' }).click();
        const dialog = page.getByRole('dialog', { name: 'Doesn’t it solve your request?' });
        await expect(dialog).toBeVisible();
        await expectAccessible(page, '[role="dialog"]');
      });

      test('the dialog that asks before a request is cancelled', async ({ context, page }) => {
        await context.addCookies(clientState.cookies);
        // The seeded open request, which stays as it is: the dialog is closed with "Keep request".
        await page.goto(`/requests/AD-${SEEDED_REQUESTS.open.number}`);
        await page.getByRole('button', { name: 'Cancel request' }).click();
        const dialog = page.getByRole('alertdialog', { name: 'Cancel this request?' });
        await expect(dialog).toBeVisible();
        await expectAccessible(page, '[role="alertdialog"]');
        await dialog.getByRole('button', { name: 'Keep request' }).click();
        await expect(dialog).toHaveCount(0);
      });
    });
  });
});

/**
 * Dutch and Spanish run about a third longer than English, so every page is
 * scanned in both, on a 320px wide screen where longer words would overflow
 * first. Colours don't depend on the language, so light mode covers it.
 */
(['nl-NL', 'es-ES'] as const).forEach((locale) => {
  test.describe(`in ${locale}, on a 320px wide screen`, () => {
    test.use({ viewport: { width: 320, height: 640 }, reducedMotion: 'reduce' });

    /** The language cookie, which every page reads its language from. */
    const languageCookie = { name: LOCALE_COOKIE, value: locale, url: E2E_BASE_URL };

    PUBLIC_PATHS.forEach((path) => {
      test(`${path} signed out`, async ({ context, page }) => {
        await context.addCookies([languageCookie]);
        await page.goto(path);
        await expect(page.locator('html')).toHaveAttribute('lang', locale);
        await expectNoSidewaysScroll(page);
        await expectAccessible(page);
      });
    });

    test.describe('signed in', () => {
      test.beforeEach(async ({ context }) => {
        // The Admin is on Adiutor's default language, so their sign-in has no language cookie of its
        // own: this one is what the pages read.
        await context.addCookies([...adminCookies(), languageCookie]);
      });

      APP_PATHS.forEach((path) => {
        test(path, async ({ page }) => {
          await page.goto(resolvePath(path));
          await expect(page.locator('html')).toHaveAttribute('lang', locale);
          await expectNoSidewaysScroll(page);
          await expectAccessible(page);
        });
      });
    });

    test('the sign-in page fits with "Last used" on its longest buttons', async ({
      context,
      page,
    }) => {
      await context.addCookies([languageCookie]);
      await expectSignInFitsWithLastUsed(context, page, locale);
    });

    test('the theme and language menu, signed out', async ({ context, page }) => {
      await context.addCookies([languageCookie]);
      await page.goto('/auth');
      await page.getByRole('button', { name: /^(Thema en taal|Tema e idioma):/ }).click();
      await expect(page.getByRole('menu')).toBeVisible();
      await expectAccessible(page, '[role="menu"]');
    });
  });
});
