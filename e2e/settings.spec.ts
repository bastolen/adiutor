/**
 * @file End-to-end tests for Settings: the staff's name, the brand colours,
 * the logo and the icon made from it, light and dark mode, the request
 * number prefix, request types, tags, custom fields, where attached files are kept (and the
 * storage chosen kept through confirming it's you), signing in with GitHub, inviting staff, staff
 * roles and the last-Admin guard, confirming it's you before giving a staff
 * role or a company's Admin role, and the addresses of the tabs merged into
 * others. A test that changes a setting puts it back.
 */
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type Page } from '@playwright/test';

import { ADIUTOR_COLOURS, derivePalette, type HexColour, THEME_PALETTE } from '../src/lib/branding';
import { LOCALE_COOKIE } from '../src/lib/i18n/locales';
import { readSettings, writeSettings } from '../src/server/settings';
import expectAccessible from './support/axe';
import {
  attachmentSettingRows,
  backdateMfaConfirmation,
  removeBrandImages,
  removeFields,
  removeTags,
  setForcedTheme,
  restoreAttachmentSettings,
  restoreSmtpSetting,
  setBrandColours,
  setDefaultLocale,
  setDefaultTimeFormat,
  setDefaultTimeZone,
  setRequestPrefix,
  setSignInProvider,
  setStaffName,
  smtpSettingRow,
  withTestDatabase,
} from './support/db';
import {
  COMPANY_SLUG,
  E2E_BASE_URL,
  PLATFORM_ADMIN,
  REQUESTS_CLIENT,
  STAFF_NAME,
} from './support/fixtures';
import {
  confirmWithAuthenticator,
  createAccountFromInvitation,
  createInviteLink,
  freshAddress,
  searchSelect,
  sendInvitation,
  setUpAuthenticator,
  signIn,
  signOut,
  toasts,
  useOwnClientIp,
  invitationForm,
  openSetting,
  settingRow,
} from './support/helpers';
import {
  countEmails,
  linkIn,
  waitForEmail,
  waitForEmailAbout,
  waitForNewEmail,
} from './support/outbox';
import { expect, test } from './support/test';

test('an Admin changes the name shown to users', async ({ page, putBack }) => {
  putBack(() => setStaffName(STAFF_NAME));
  await signIn(page, PLATFORM_ADMIN);
  await page.goto('/admin/settings');
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();

  const row = settingRow(page, 'Name shown to users');
  const name = page.getByRole('textbox', { name: 'Name', exact: true });
  await expect(row).toContainText(STAFF_NAME);
  await openSetting(page, 'Name shown to users');
  await expect(name).toHaveValue(STAFF_NAME);
  await name.fill('Adiutor Tests Support');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(toasts(page)).toContainText('Name saved.');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(row).toContainText('Adiutor Tests Support');
  await page.reload();
  await expect(row).toContainText('Adiutor Tests Support');

  // Put it back for the other tests.
  await openSetting(page, 'Name shown to users');
  await name.fill(STAFF_NAME);
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(toasts(page)).toContainText('Name saved.');

  // Next.js keeps the page alive on navigation, but it shows no message of its own when you come
  // back (the toast goes away on its own).
  const nav = page.getByRole('navigation', { name: 'Main' });
  await nav.getByRole('link', { name: 'Dashboard' }).click();
  await expect(page).toHaveURL('/dashboard');
  await nav.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  await expect(row).toContainText(STAFF_NAME);
  await expect(page.getByRole('main').getByText('Name saved.')).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL('/dashboard');
  await page.goForward();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  await expect(page.getByRole('main').getByText('Name saved.')).toHaveCount(0);
});

/**
 * Reads the colour a token resolves to on the page in one mode, as the
 * browser computes it.
 *
 * @param page - The page.
 * @param token - The custom property, without `--`, e.g. `primary`.
 * @param scheme - The colour scheme to read it in.
 * @returns E.g. `rgb(194, 24, 91)`.
 */
async function shownColour(page: Page, token: string, scheme: 'light' | 'dark'): Promise<string> {
  return page.evaluate(
    ({ name, colourScheme }) => {
      const probe = document.createElement('span');
      probe.style.colorScheme = colourScheme;
      probe.style.color = `var(--${name})`;
      document.body.append(probe);
      const { color } = getComputedStyle(probe);
      probe.remove();
      return color;
    },
    { name: token, colourScheme: scheme },
  );
}

/**
 * Writes a hex colour the way the browser computes colours.
 *
 * @param hex - The colour, as `#rrggbb`.
 * @returns E.g. `rgb(194, 24, 91)`.
 */
function rgbOf(hex: HexColour): string {
  const [r, g, b] = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));
  return `rgb(${String(r)}, ${String(g)}, ${String(b)})`;
}

test('an Admin chooses the brand colours, which every page shows', async ({
  page,
  browser,
  putBack,
}) => {
  const chosen = { accent: '#c2185b', accentDark: null, tint: '#2e7d32' } as const;
  const palette = derivePalette(chosen);
  putBack(() => setBrandColours());
  // Without the dialog's fade-in, which axe would measure the contrast in.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signIn(page, PLATFORM_ADMIN);
  await page.goto('/admin/settings');
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  const accent = page.getByRole('textbox', { name: 'Accent', exact: true });
  const accentDark = page.getByRole('textbox', { name: 'Accent in dark mode', exact: true });
  const tint = page.getByRole('textbox', { name: 'Tint', exact: true });
  await openSetting(page, 'Brand colours');
  // The fields show Adiutor's own colours, and the dark accent follows the accent.
  await expect(accent).toHaveValue(ADIUTOR_COLOURS.accent);
  await expect(accentDark).toHaveValue(ADIUTOR_COLOURS.accentDark);
  await expect(tint).toHaveValue(ADIUTOR_COLOURS.tint);
  expect(await shownColour(page, 'primary', 'light')).toBe(rgbOf(THEME_PALETTE.light.primary));
  await accent.fill('#1d63dc');
  await expect(accentDark).toHaveValue('#1d63dc');
  await accent.fill(ADIUTOR_COLOURS.accent);
  await expect(accentDark).toHaveValue(ADIUTOR_COLOURS.accentDark);

  // A dark accent on its own changes dark mode only.
  const darkOnly = derivePalette({ accent: null, accentDark: '#ff80ab', tint: null });
  await accentDark.fill('#ff80ab');
  await page.getByRole('button', { name: 'Save colours' }).click();
  await expect(toasts(page)).toContainText('Colours saved.');
  await expect
    .poll(() => shownColour(page, 'primary', 'dark'))
    .toBe(rgbOf(darkOnly.palette.dark.primary));
  expect(await shownColour(page, 'primary', 'light')).toBe(rgbOf(THEME_PALETTE.light.primary));
  await openSetting(page, 'Brand colours');
  await expect(accent).toHaveValue(ADIUTOR_COLOURS.accent);
  await expect(accentDark).toHaveValue('#ff80ab');

  // Emptied, the dark accent follows the accent again once saved.
  await accentDark.fill('');
  await accent.fill('C2185B');
  await tint.fill(chosen.tint);
  await page.getByRole('button', { name: 'Save colours' }).click();
  await expect(toasts(page)).toContainText('Colours saved.');
  await openSetting(page, 'Brand colours');
  await expect(accent).toHaveValue(chosen.accent);
  await expect(accentDark).toHaveValue(chosen.accent);
  await expectAccessible(page, '[role="dialog"]');
  await page.keyboard.press('Escape');

  // This page shows them at once, in both modes, and so does every other page.
  await expect
    .poll(() => shownColour(page, 'primary', 'light'))
    .toBe(rgbOf(palette.palette.light.primary));
  expect(await shownColour(page, 'primary', 'dark')).toBe(rgbOf(palette.palette.dark.primary));
  expect(await shownColour(page, 'surface', 'dark')).toBe(rgbOf(palette.palette.dark.surface));
  await expectAccessible(page);
  await page.goto('/dashboard');
  expect(await shownColour(page, 'background', 'light')).toBe(
    rgbOf(palette.palette.light.background),
  );
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expectAccessible(page);

  // Signed out too, the brand panel included.
  const signedOut = await browser.newPage();
  try {
    await signedOut.goto('/auth');
    expect(await shownColour(signedOut, 'primary', 'light')).toBe(
      rgbOf(palette.palette.light.primary),
    );
    expect(await shownColour(signedOut, 'brand-panel', 'light')).toBe(
      rgbOf(palette.panel.background),
    );
  } finally {
    await signedOut.close();
  }

  // Back to Adiutor's own: the page has no colours of its own any more.
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/admin/settings');
  await openSetting(page, 'Brand colours');
  await page.getByRole('button', { name: 'Use Adiutor’s colours' }).click();
  await expect(accent).toHaveValue(ADIUTOR_COLOURS.accent);
  await expect(accentDark).toHaveValue(ADIUTOR_COLOURS.accentDark);
  await expect(tint).toHaveValue(ADIUTOR_COLOURS.tint);
  await page.getByRole('button', { name: 'Save colours' }).click();
  await expect(toasts(page)).toContainText('Colours saved.');
  await expect
    .poll(() => shownColour(page, 'primary', 'light'))
    .toBe(rgbOf(THEME_PALETTE.light.primary));
  await expect(page.locator('head style', { hasText: ':root:root' })).toHaveCount(0);
});

test('an Admin uploads a logo, which every page and email shows, with an icon made from it', async ({
  putBack,
  page,
  browser,
  request,
}) => {
  const visitor = await browser.newPage();
  putBack(() => removeBrandImages());
  try {
    await signIn(page, PLATFORM_ADMIN);
    await page.goto('/admin/settings');
    // The file input itself: the "Choose image" button opens it.
    const logoField = page.getByLabel('Logo image', { exact: true }).and(page.locator('input'));
    const upload = page.getByRole('button', { name: 'Upload logo' });
    const dialog = await openSetting(page, 'Logo');
    await expect(page.getByTestId('logo-light').locator('img')).toHaveAttribute(
      'src',
      '/brand/logo.svg',
    );

    // An SVG never reaches the server.
    await logoField.setInputFiles({
      name: 'logo.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
    });
    await upload.click();
    await expect(dialog.getByRole('alert')).toContainText('Choose a PNG or JPEG image.');

    // A wordmark: the logo every page shows, and the staff's initials as the tab's icon.
    await logoField.setInputFiles('public/brand/logo.png');
    await upload.click();
    await expect(toasts(page)).toContainText('Logo uploaded.');
    const row = settingRow(page, 'Logo');
    const shown = row.locator('img').first();
    await expect(shown).toHaveAttribute('src', /^\/branding\/logo\?v=/);
    const logoSrc = (await shown.getAttribute('src')) ?? '';
    await expect(
      page.getByRole('link', { name: 'Go to the dashboard' }).first().locator('img'),
    ).toHaveAttribute('src', logoSrc);
    await expect(
      page.getByText(`The initials of ${STAFF_NAME} on the accent colour, as the logo is wide.`),
    ).toBeVisible();
    await expectAccessible(page);

    // Served to anyone as a PNG that runs nothing, kept for a year at its version.
    const logo = await request.get(logoSrc);
    expect(logo.status()).toBe(200);
    expect(logo.headers()).toMatchObject({
      'content-type': 'image/png',
      'cache-control': 'public, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
      'content-security-policy':
        "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
    });
    const iconHref = await page.locator('link[rel="icon"]').getAttribute('href');
    expect(iconHref).toMatch(/^\/branding\/icon\?v=/);
    const icon = await request.get(iconHref ?? '');
    expect(icon.headers()['content-type']).toBe('image/png');
    const touchHref = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
    const touchIcon = await (await request.get(touchHref ?? '')).body();
    // `/favicon.ico` follows: one 32-pixel picture now.
    const favicon = await request.get('/favicon.ico', { maxRedirects: 0 });
    expect(favicon.status()).toBe(200);
    expect(favicon.headers()['content-type']).toBe('image/x-icon');
    expect([...(await favicon.body()).subarray(0, 8)]).toEqual([0, 0, 1, 0, 1, 0, 32, 32]);

    // Signed out, and in the emails sent from there.
    await visitor.goto('/auth');
    await expect(visitor.getByRole('banner').locator('img')).toHaveAttribute('src', logoSrc);
    await visitor.getByRole('button', { name: 'Sign in with an email link instead' }).click();
    await visitor.getByLabel('Email').fill(REQUESTS_CLIENT.email);
    const before = await countEmails(REQUESTS_CLIENT.email);
    await visitor.getByRole('button', { name: 'Email me a sign-in link' }).click();
    const email = await waitForNewEmail(REQUESTS_CLIENT.email, before);
    expect(email.html).toContain(`src="${E2E_BASE_URL}${logoSrc}"`);

    // An own icon replaces the one made from the logo, and goes again.
    await openSetting(page, 'Browser tab icon');
    await page.getByLabel('Own icon', { exact: true }).and(page.locator('input')).setInputFiles({
      name: 'icon.png',
      mimeType: 'image/png',
      buffer: touchIcon,
    });
    await page.getByRole('button', { name: 'Upload icon' }).click();
    await expect(toasts(page)).toContainText('Icon uploaded.');
    await expect(page.getByText('The uploaded icon.')).toBeVisible();
    await page.getByRole('button', { name: 'Remove uploaded icon' }).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Remove uploaded icon' })
      .click();
    await expect(toasts(page)).toContainText('Uploaded icon removed.');
    await expect(page.getByText(`The initials of ${STAFF_NAME}`, { exact: false })).toBeVisible();

    // Removing the logo brings Adiutor's logo and icon back.
    await page.getByRole('button', { name: 'Remove logo' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Remove logo' }).click();
    await expect(toasts(page)).toContainText('Logo removed.');
    await expect(row).toContainText('Adiutor’s logo');
    await expect(page.getByRole('button', { name: 'Remove logo' })).toHaveCount(0);
    expect((await request.get(logoSrc)).status()).toBe(404);
    expect((await request.get('/favicon.ico', { maxRedirects: 0 })).status()).toBe(307);
  } finally {
    await visitor.close();
  }
});

test('an Admin keeps every page in light mode, which hides the dark accent, and lets people choose again', async ({
  putBack,
  page,
}) => {
  putBack(() => setForcedTheme());
  await page.emulateMedia({ colorScheme: 'dark' });
  await signIn(page, PLATFORM_ADMIN);
  await page.goto('/admin/settings');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  const row = settingRow(page, 'Light and dark mode');
  await openSetting(page, 'Light and dark mode');
  await expect(page.getByRole('radio', { name: /^Light and dark mode/ })).toBeChecked();

  await page.getByRole('radio', { name: /^Light mode only/ }).check();
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(toasts(page)).toContainText('Light and dark mode saved.');

  // Light on a dark system, with nothing to choose and no dark accent to set.
  await expect(html).toHaveAttribute('data-theme', 'light');
  await expect(row).toContainText('Light mode only');
  await openSetting(page, 'Brand colours');
  await expect(page.getByRole('textbox', { name: 'Accent in dark mode', exact: true })).toHaveCount(
    0,
  );
  await expect(page.getByTestId('preview-dark')).toHaveCount(0);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: /^Account menu/ }).click();
  await expect(page.getByRole('group', { name: 'Theme' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expectAccessible(page);

  // Both modes again: the system's dark, and the dark accent, are back.
  await openSetting(page, 'Light and dark mode');
  await page.getByRole('radio', { name: /^Light and dark mode/ }).check();
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(toasts(page)).toContainText('Light and dark mode saved.');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await openSetting(page, 'Brand colours');
  await expect(
    page.getByRole('textbox', { name: 'Accent in dark mode', exact: true }),
  ).toBeVisible();
});

test('the staff’s name shows instead of Adiutor everywhere, with Powered by Adiutor', async ({
  putBack,
  page,
  browser,
}) => {
  const name = 'Adiutor Tests Support';
  const visitor = await browser.newPage();
  putBack(() => setStaffName(STAFF_NAME));
  try {
    await setStaffName(name);
    await signIn(page, PLATFORM_ADMIN);
    await page.goto('/admin/settings');
    await expect(page).toHaveTitle(new RegExp(`· ${name}$`));
    // With the release's version or the development build's commit, which a staff Admin sees
    // (decision 0067).
    await expect(
      page.getByText(/^Powered by Adiutor (?:\d+\.\d+\.\d+|[0-9a-f]{7})$/),
    ).toBeVisible();

    // Signed out, and in the emails sent from there.
    await visitor.goto('/auth');
    await expect(visitor.getByRole('heading', { name: `Sign in to ${name}` })).toBeVisible();
    await expect(visitor.getByText('Powered by Adiutor', { exact: true })).toBeVisible();
    await visitor.getByRole('button', { name: 'Sign in with an email link instead' }).click();
    await visitor.getByLabel('Email').fill(REQUESTS_CLIENT.email);
    const before = await countEmails(REQUESTS_CLIENT.email);
    await visitor.getByRole('button', { name: 'Email me a sign-in link' }).click();
    const email = await waitForNewEmail(REQUESTS_CLIENT.email, before);
    expect(email.subject).toBe(`Your sign-in link for ${name}`);
    expect(email.text).toContain('Powered by Adiutor');

    // With Adiutor's own name, nothing says it twice.
    await setStaffName('Adiutor');
    await visitor.goto('/auth');
    await expect(visitor.getByRole('heading', { name: 'Sign in to Adiutor' })).toBeVisible();
    await expect(visitor.getByText('Powered by Adiutor', { exact: true })).toHaveCount(0);
  } finally {
    await visitor.close();
  }
});

test('an Admin chooses the prefix request numbers are shown with', async ({ page, putBack }) => {
  // Put back for the other tests, even if a step fails or the test times out: every other test
  // reads "AD".
  putBack(() => setRequestPrefix('AD'));
  await signIn(page, PLATFORM_ADMIN);
  await page.goto('/admin/settings/requests');

  const row = settingRow(page, 'Request numbers');
  await expect(row).toContainText('Requests are shown as AD-142.');

  // Anything but letters and digits is refused, and what was typed stays.
  const dialog = await openSetting(page, 'Request numbers');
  const prefix = dialog.getByRole('textbox', { name: 'Prefix' });
  await expect(prefix).toHaveValue('AD');
  await prefix.fill('a-d');
  await dialog.getByRole('button', { name: 'Save prefix' }).click();
  await expect(dialog.getByRole('alert')).toContainText(
    'Use one to five letters or digits for the prefix',
  );
  await expect(prefix).toHaveValue('a-d');

  // Typed in lower case, saved in capitals.
  await prefix.fill('help');
  await dialog.getByRole('button', { name: 'Save prefix' }).click();
  await expect(toasts(page)).toContainText('Prefix saved.');
  await expect(dialog).toHaveCount(0);
  await expect(row).toContainText('Requests are shown as HELP-142.');
  await page.reload();
  await expect(row).toContainText('Requests are shown as HELP-142.');
});

test('an Admin chooses the type requests raised by email get', async ({ page, putBack }) => {
  const chosenBefore = await withTestDatabase((db) => readSettings(db, ['requests.email_type']));
  putBack(() => withTestDatabase((db) => db.transaction((tx) => writeSettings(tx, chosenBefore))));
  await signIn(page, PLATFORM_ADMIN);
  await page.goto('/admin/settings/requests');

  const dialog = await openSetting(page, 'Requests raised by email');
  await dialog.getByRole('combobox', { name: 'Type' }).click();
  await page.getByRole('option', { name: 'Bug', exact: true }).click();
  await dialog.getByRole('button', { name: 'Save type' }).click();
  await expect(toasts(page)).toContainText('Type saved.');
  const row = settingRow(page, 'Requests raised by email');
  await expect(row).toContainText('Bug');

  // It's kept.
  await page.reload();
  await expect(row).toContainText('Bug');
});

test('an Admin chooses a folder for attached files, which is tried first, turns attaching on and chooses the largest file', async ({
  putBack,
  page,
}) => {
  const before = await attachmentSettingRows();
  const folder = await mkdtemp(join(tmpdir(), 'adiutor-e2e-files-'));
  putBack(() => rm(folder, { recursive: true, force: true }));
  putBack(() => restoreAttachmentSettings(before));
  await restoreAttachmentSettings([]);
  await signIn(page, PLATFORM_ADMIN);
  await page.goto('/admin/settings/requests');
  const storage = settingRow(page, 'Where files are kept');
  await expect(storage).toContainText('No storage is chosen yet, so nobody can attach files.');
  // Attaching can only be turned on once there's a storage.
  const attaching = settingRow(page, 'Attaching files');
  await expect(attaching).toContainText('First choose where files are kept, below.');
  await expect(attaching.getByRole('button')).toHaveCount(0);

  const dialog = await openSetting(page, 'Where files are kept');
  await dialog.getByRole('combobox', { name: 'Storage' }).click();
  await page.getByRole('option', { name: /A folder on this server/ }).click();
  const dir = dialog.getByRole('textbox', { name: 'Folder' });

  // A folder that isn't there fails its test, and what was typed stays.
  await dir.fill(join(folder, 'missing'));
  await dialog.getByRole('button', { name: 'Test and save storage' }).click();
  await expect(dialog.getByRole('alert')).toContainText(
    "The bucket or the folder doesn't exist. Create it first.",
  );
  await expect(dir).toHaveValue(join(folder, 'missing'));

  await dir.fill(folder);
  await dialog.getByRole('button', { name: 'Test and save storage' }).click();
  await expect(toasts(page)).toContainText('Storage saved.');
  await expect(dialog).toHaveCount(0);
  await expect(storage).toContainText(folder);
  // The test file is gone; the marker stays.
  expect(await readdir(folder)).toContain('.adiutor-attachments');

  await page.getByRole('button', { name: 'Turn on Attaching files' }).click();
  await expect(toasts(page)).toContainText('People can attach files now.');

  const size = await openSetting(page, 'Largest file');
  const megabytes = size.getByRole('spinbutton', { name: 'Megabytes' });
  await expect(megabytes).toHaveAccessibleDescription('From 1 to 50.');
  await megabytes.fill('20');
  await size.getByRole('button', { name: 'Save size' }).click();
  await expect(toasts(page)).toContainText('Largest file saved.');
  await page.reload();
  await expect(settingRow(page, 'Largest file')).toContainText('20 MB');
  await expect(page.getByRole('button', { name: 'Turn off Attaching files' })).toBeVisible();
});

test('an Admin who confirmed long ago confirms it’s them before choosing a storage, and comes back to the card', async ({
  putBack,
  page,
}) => {
  const before = await attachmentSettingRows();
  putBack(() => restoreAttachmentSettings(before));
  await restoreAttachmentSettings([]);
  await signIn(page, PLATFORM_ADMIN);
  // Signed in 20 minutes ago, as far as the confirmation window goes.
  await backdateMfaConfirmation(PLATFORM_ADMIN.email, 20);
  await page.goto('/admin/settings/requests');

  // Saving needs a recent confirmation, so it's asked before anything is typed.
  const setUp = page.getByRole('button', { name: 'Set up Where files are kept' });
  await setUp.click();
  await expect(page).toHaveURL(
    '/auth/verify?callbackURL=%2Fadmin%2Fsettings%2Frequests%23attachments&for=change',
  );
  await confirmWithAuthenticator(page, PLATFORM_ADMIN.totpSecret);

  // Back on the Attachments card, where the dialog opens now.
  await expect(page).toHaveURL('/admin/settings/requests#attachments', { timeout: 15_000 });
  await expect(page.getByRole('heading', { name: 'Attachments' })).toBeFocused();
  const dialog = await openSetting(page, 'Where files are kept');
  await expect(dialog.getByRole('button', { name: 'Test and save storage' })).toBeEnabled();
});

test('an Admin sets up the mail server, which is tried with a test email first', async ({
  putBack,
  page,
}) => {
  const before = await smtpSettingRow();
  putBack(() => restoreSmtpSetting(before));
  await restoreSmtpSetting(null);
  await signIn(page, PLATFORM_ADMIN);
  await page.goto('/admin/settings');
  // The tests' server runs in production, where a missing mail server means no sign-in links.
  await expect(
    page.getByText(
      'No mail server is set up yet: until one is, nobody gets sign-in links, password resets or invitations.',
    ),
  ).toBeVisible();

  const dialog = await openSetting(page, 'Mail server');
  const host = dialog.getByRole('textbox', { name: 'Server' });
  await host.fill('smtp.adiutor.test');
  await dialog.getByRole('combobox', { name: 'Security' }).click();
  await page.getByRole('option', { name: /^None/ }).click();
  await dialog.getByRole('textbox', { name: 'Username' }).fill('mailer@adiutor.test');
  await dialog.getByLabel('Password').fill('e2e-mail-password');
  await dialog.getByRole('textbox', { name: 'Sender name' }).fill('Adiutor Tests');
  await dialog.getByRole('textbox', { name: 'Sender address' }).fill('no-reply@adiutor.test');

  // Without TLS to another computer, production refuses it, and what was typed stays.
  await dialog.getByRole('button', { name: 'Test and save mail server' }).click();
  await expect(dialog.getByRole('alert')).toContainText(
    'Use TLS or STARTTLS: without them, the emails and the sign-in links in them would travel unencrypted.',
  );
  await expect(host).toHaveValue('smtp.adiutor.test');

  await dialog.getByRole('combobox', { name: 'Security' }).click();
  await page.getByRole('option', { name: /^STARTTLS/ }).click();
  await dialog.getByRole('button', { name: 'Test and save mail server' }).click();
  await expect(toasts(page)).toContainText(
    'Mail server saved. A test email reached you through it.',
  );

  // The test email went to the Admin (the tests' outbox stands in for the mail server), and so
  // did the notice every staff Admin gets, the one who saved it too.
  const testEmail = await waitForEmailAbout(
    PLATFORM_ADMIN.email,
    `${STAFF_NAME} can send email through this mail server`,
  );
  expect(testEmail.text).toContain('smtp.adiutor.test:587');
  const notice = await waitForEmailAbout(
    PLATFORM_ADMIN.email,
    `${STAFF_NAME} sends email through another mail server`,
  );
  expect(notice.text).toContain('smtp.adiutor.test:587');

  // The row shows the server; the password is never shown again.
  await page.reload();
  await expect(settingRow(page, 'Mail server')).toContainText('smtp.adiutor.test');
  await openSetting(page, 'Mail server');
  await expect(host).toHaveValue('smtp.adiutor.test');
  await expect(dialog.getByRole('spinbutton', { name: 'Port' })).toHaveValue('587');
  const password = dialog.getByLabel('Password');
  await expect(password).toHaveValue('');
  await expect(password).toHaveAccessibleDescription(
    'A password is saved. Leave this empty to keep it while the server, port and username stay the same.',
  );
  await expect(page.getByText('No mail server is set up yet')).toBeHidden();
});

test('an Admin sees GitHub sign-in set up, and turns it off knowing whose second step goes', async ({
  browser,
  page,
  putBack,
}) => {
  putBack(() => setSignInProvider('github', null));
  await signIn(page, PLATFORM_ADMIN);
  await page.goto('/admin/settings');
  const row = settingRow(page, 'GitHub');
  await expect(row).toContainText('Off');
  await page.getByRole('button', { name: 'Set up GitHub' }).click();
  const dialog = page.getByRole('dialog', { name: 'Sign in with GitHub' });
  await expect(dialog.getByRole('group', { name: 'Callback address' })).toContainText(
    `${E2E_BASE_URL}/api/auth/callback/github`,
  );
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  // Saving asks GitHub itself, so the credentials are stored as Settings keeps them.
  await setSignInProvider('github', 'adiutor-tests-client');
  const visitor = await browser.newContext();
  const signInPage = await visitor.newPage();
  const continueWithGitHub = signInPage.getByRole('button', { name: 'Continue with GitHub' });
  await signInPage.goto('/sign-in');
  await expect(continueWithGitHub).toBeVisible();

  await page.reload();
  await expect(row).toContainText('Client ID adiutor-tests-client');
  await page.getByRole('button', { name: 'Edit GitHub' }).click();
  await expect(dialog.getByRole('textbox', { name: 'Client ID' })).toHaveValue(
    'adiutor-tests-client',
  );
  await expect(dialog.getByLabel('Client secret')).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  // One seeded Manager signs in only with GitHub, which is their second step.
  await page.getByRole('button', { name: 'Turn off GitHub' }).click();
  const question = page.getByRole('alertdialog', { name: 'Turn off sign-in with GitHub?' });
  await expect(question).toContainText(
    '1 person has no other second step while their role requires one',
  );
  await question.getByRole('button', { name: 'Turn off GitHub' }).click();
  await expect(toasts(page)).toContainText('Sign-in with GitHub turned off.');
  await expect(row).toContainText('Off');
  await expect(page.getByRole('button', { name: 'Set up GitHub' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Turn off GitHub' })).toHaveCount(0);
  // The button that was pressed is gone, so the keyboard goes on from its card.
  await expect(page.getByRole('heading', { name: 'Sign in with GitHub or Google' })).toBeFocused();
  await waitForEmailAbout(
    PLATFORM_ADMIN.email,
    `Signing in with GitHub was turned off on ${STAFF_NAME}`,
  );

  await signInPage.reload();
  await expect(signInPage.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(continueWithGitHub).toHaveCount(0);
  await visitor.close();
});

test('an Admin adds a request type, which a company raises requests with until it’s archived', async ({
  page,
}) => {
  // A name of this run's own: types are never deleted, so a run that's retried adds another.
  const run = randomUUID().slice(0, 6);
  const added = `Label printers ${run}`;
  const renamed = `Labels ${run}`;
  const card = page.getByRole('region', { name: 'Request types' });
  const types = card.getByRole('list', { name: 'Request types' }).getByRole('listitem');

  await signIn(page, PLATFORM_ADMIN);
  await page.goto('/admin/settings/requests');
  await card.getByRole('button', { name: 'Add type' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a request type' });
  await dialog.getByRole('textbox', { name: 'Name' }).fill(added);
  await dialog.getByRole('textbox', { name: 'What it’s for' }).fill('A label printer acts up.');
  await dialog.getByRole('combobox', { name: 'Starting priority' }).click();
  await page.getByRole('option', { name: 'High' }).click();
  await dialog.getByRole('button', { name: 'Add type' }).click();
  await expect(toasts(page)).toContainText('Type added.');
  // At the end, with what it's for and its starting priority.
  await expect(types.last()).toContainText(added);
  await expect(types.last()).toContainText('A label printer acts up.');
  await expect(types.last()).toContainText('High priority');

  // A new name keeps the type; moving it swaps it with its neighbour, and back.
  await card.getByRole('button', { name: `Edit ${added}` }).click();
  const edit = page.getByRole('dialog', { name: `Edit ${added}` });
  await edit.getByRole('textbox', { name: 'Name' }).fill(renamed);
  await edit.getByRole('button', { name: 'Save type' }).click();
  await expect(toasts(page)).toContainText('Type saved.');
  await expect(types.last()).toContainText(renamed);
  await card.getByRole('button', { name: `Move ${renamed} up` }).click();
  await expect(types.last()).not.toContainText(renamed);
  await expect(types.nth(-2)).toContainText(renamed);
  await card.getByRole('button', { name: `Move ${renamed} down` }).click();
  await expect(types.last()).toContainText(renamed);
  // The last type can't go down: the button is off, and keeps focus.
  await expect(card.getByRole('button', { name: `Move ${renamed} down` })).toBeFocused();
  await expect(card.getByRole('button', { name: `Move ${renamed} down` })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await signOut(page);

  // Someone at a company raises a request with it, and sees what it's for.
  await signIn(page, REQUESTS_CLIENT);
  await page.goto('/requests/new');
  await page.getByRole('textbox', { name: 'Title' }).fill(`The label printer ${run} jams`);
  await page.getByRole('textbox', { name: 'Description' }).fill('Every third label.');
  await page.getByRole('combobox', { name: 'Type' }).click();
  await expect(page.getByRole('option', { name: renamed })).toContainText(
    'A label printer acts up.',
  );
  await page.getByRole('option', { name: renamed }).click();
  await page.getByRole('button', { name: 'Raise request' }).click();
  await expect(toasts(page)).toContainText('Request raised.');
  const requestUrl = page.url();
  const details = page.getByRole('region', { name: 'Details' });
  await expect(details).toContainText(renamed);
  await signOut(page);

  // Archived, it's no longer offered; the request keeps it.
  await signIn(page, PLATFORM_ADMIN);
  await page.goto('/admin/settings/requests');
  await card.getByRole('button', { name: `Archive ${renamed}` }).click();
  const confirm = page.getByRole('alertdialog', { name: `Archive ${renamed}?` });
  await confirm.getByRole('button', { name: 'Archive type' }).click();
  await expect(toasts(page)).toContainText(`${renamed} archived.`);
  await expect(types.last()).toContainText('Archived');
  await expect(card.getByRole('button', { name: `Restore ${renamed}` })).toBeVisible();
  await signOut(page);

  await signIn(page, REQUESTS_CLIENT);
  await page.goto('/requests/new');
  await page.getByRole('combobox', { name: 'Type' }).click();
  await expect(page.getByRole('option', { name: /^Bug/ })).toBeVisible();
  await expect(page.getByRole('option', { name: renamed })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.goto(requestUrl);
  await expect(details).toContainText(renamed);
});

test('an Admin adds a tag, edits it, archives it and restores it', async ({ page, putBack }) => {
  // A name of this run's own, and its key; the tag is removed after the test.
  const run = randomUUID().slice(0, 6);
  const added = `Billing ${run}`;
  const renamed = `Invoices ${run}`;
  const card = page.getByRole('region', { name: 'Tags' });
  const tag = card.getByRole('list', { name: 'Tags' }).getByRole('listitem').filter({
    hasText: run,
  });

  putBack(() => removeTags([`billing_${run}`]));
  await signIn(page, PLATFORM_ADMIN);
  await page.goto('/admin/settings/requests');
  await card.getByRole('button', { name: 'Add tag' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a tag' });
  await dialog.getByRole('textbox', { name: 'Name' }).fill(added);
  await dialog.getByRole('radio', { name: 'Blue' }).check();
  await dialog.getByRole('button', { name: 'Add tag' }).click();
  await expect(toasts(page)).toContainText('Tag added.');
  await expect(tag).toContainText(added);

  // Another tag can't have the name, in any capitals; the dialog keeps what was typed.
  await card.getByRole('button', { name: 'Add tag' }).click();
  await dialog.getByRole('textbox', { name: 'Name' }).fill(added.toUpperCase());
  await dialog.getByRole('button', { name: 'Add tag' }).click();
  await expect(dialog.getByRole('alert')).toContainText(
    'Another tag already has that name. Choose another one.',
  );
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  // A new name and tone keep the tag.
  await card.getByRole('button', { name: `Edit ${added}` }).click();
  const edit = page.getByRole('dialog', { name: `Edit ${added}` });
  await expect(edit.getByRole('radio', { name: 'Blue' })).toBeChecked();
  await edit.getByRole('textbox', { name: 'Name' }).fill(renamed);
  await edit.getByRole('radio', { name: 'Purple' }).check();
  await edit.getByRole('button', { name: 'Save tag' }).click();
  await expect(toasts(page)).toContainText('Tag saved.');
  await expect(tag).toContainText(renamed);

  // Archived after a confirmation, it's marked and can be restored.
  await card.getByRole('button', { name: `Archive ${renamed}` }).click();
  const confirm = page.getByRole('alertdialog', { name: `Archive ${renamed}?` });
  await confirm.getByRole('button', { name: 'Archive tag' }).click();
  await expect(toasts(page)).toContainText(`${renamed} archived.`);
  await expect(tag).toContainText('Archived');
  await card.getByRole('button', { name: `Restore ${renamed}` }).click();
  await expect(toasts(page)).toContainText(`${renamed} restored.`);
  await expect(tag).not.toContainText('Archived');
});

test('an Admin adds a choice field, edits its options, archives it and restores it', async ({
  putBack,
  page,
}) => {
  // A name of this run's own, and its key; the field is removed after the test.
  const run = randomUUID().slice(0, 6);
  const added = `Environment ${run}`;
  const renamed = `Platform ${run}`;
  const card = page.getByRole('region', { name: 'Fields' });
  const row = card.getByRole('list', { name: 'Fields' }).getByRole('listitem').filter({
    hasText: run,
  });

  putBack(() => removeFields([`environment_${run}`]));
  await signIn(page, PLATFORM_ADMIN);
  await page.goto('/admin/settings/requests');
  await card.getByRole('button', { name: 'Add field' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a field' });
  await dialog.getByRole('textbox', { name: 'Name' }).fill(added);
  await dialog.getByRole('combobox', { name: 'Kind' }).click();
  await page.getByRole('option', { name: 'Choice' }).click();
  const options = dialog.getByRole('group', { name: 'Options' });
  await options.getByRole('textbox', { name: 'Option 1' }).fill('Production');
  await options.getByRole('button', { name: 'Add option' }).click();
  await options.getByRole('textbox', { name: 'Option 2' }).fill('Staging');
  await dialog.getByRole('checkbox', { name: /^Required when raising/ }).check();
  await dialog.getByRole('button', { name: 'Add field' }).click();
  await expect(toasts(page)).toContainText('Field added.');
  await expect(row).toContainText(`${added}ChoiceRequired`);

  // Another field can't have the name, in any capitals; the dialog keeps what was typed.
  await card.getByRole('button', { name: 'Add field' }).click();
  await dialog.getByRole('textbox', { name: 'Name' }).fill(added.toUpperCase());
  await dialog.getByRole('button', { name: 'Add field' }).click();
  await expect(dialog.getByRole('alert')).toContainText(
    'Another field already has that name. Choose another one.',
  );
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  // The edit dialog shows what's fixed; options are renamed, moved, added and archived.
  await card.getByRole('button', { name: `Edit ${added}` }).click();
  const edit = page.getByRole('dialog', { name: `Edit ${added}` });
  await expect(edit.getByRole('combobox', { name: 'Kind' })).toHaveCount(0);
  await edit.getByRole('textbox', { name: 'Name' }).fill(renamed);
  const editOptions = edit.getByRole('group', { name: 'Options' });
  await editOptions.getByRole('button', { name: 'Move option 2 up' }).click();
  await editOptions.getByRole('button', { name: 'Archive option 2' }).click();
  await editOptions.getByRole('button', { name: 'Add option' }).click();
  await editOptions.getByRole('textbox', { name: 'Option 3' }).fill('Test');
  await edit.getByRole('radio', { name: /^In the Fields card/ }).check();
  await edit.getByRole('button', { name: 'Save field' }).click();
  await expect(toasts(page)).toContainText('Field saved.');
  await expect(row).toContainText(renamed);

  // The options come back in their new order, the archived one marked.
  await card.getByRole('button', { name: `Edit ${renamed}` }).click();
  const again = page.getByRole('dialog', { name: `Edit ${renamed}` });
  const optionNames = again.getByRole('group', { name: 'Options' }).getByRole('textbox');
  await expect(optionNames).toHaveCount(3);
  expect(
    await optionNames.evaluateAll((inputs) =>
      inputs.map((input) => (input as HTMLInputElement).value),
    ),
  ).toEqual(['Staging', 'Production', 'Test']);
  await expect(again.getByRole('textbox', { name: /^Option 2/ })).toHaveAccessibleDescription(
    'Archived: it can’t be chosen any more.',
  );
  await expect(again.getByRole('radio', { name: /^In the Fields card/ })).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(again).toHaveCount(0);

  // Archived after a confirmation, it's marked and can be restored.
  await card.getByRole('button', { name: `Archive ${renamed}` }).click();
  const confirm = page.getByRole('alertdialog', { name: `Archive ${renamed}?` });
  await confirm.getByRole('button', { name: 'Archive field' }).click();
  await expect(toasts(page)).toContainText(`${renamed} archived.`);
  await expect(row).toContainText('Archived');
  await card.getByRole('button', { name: `Restore ${renamed}` }).click();
  await expect(toasts(page)).toContainText(`${renamed} restored.`);
  await expect(row).not.toContainText('Archived');
});

test("an Admin changes Adiutor's default language, which visitors without a choice get", async ({
  putBack,
  browser,
  page,
}) => {
  await signIn(page, PLATFORM_ADMIN);
  await page.goto('/admin/settings');
  // Put it back for the other tests, even if a step fails or the test times out.
  putBack(() => setDefaultLocale('en-US'));
  await openSetting(page, 'Languages');
  const select = page.getByRole('combobox', { name: 'Default language' });
  await expect(select).toHaveText('English (US)');
  await select.click();
  await page.getByRole('option', { name: 'Español' }).click();
  await page.getByRole('button', { name: 'Save languages' }).click();
  await expect(toasts(page)).toContainText('Languages saved.');
  // The Admin hasn't chosen a language of their own (they're on Default), so they follow it too.
  await expect(page.locator('html')).toHaveAttribute('lang', 'es-ES');
  // The row shows the language just saved as the default.
  await expect(settingRow(page, 'Idiomas')).toContainText('EspañolPredeterminado');

  // Someone without a choice gets Spanish, whatever their browser asks for.
  const visitor = await browser.newContext({ locale: 'nl-NL' });
  try {
    const other = await visitor.newPage();
    await other.goto('/auth');
    await expect(other.locator('html')).toHaveAttribute('lang', 'es-ES');
    await expect(
      other.getByRole('button', { name: 'Tema e idioma: Sistema, Español' }),
    ).toBeVisible();
  } finally {
    await visitor.close();
  }
});

test("an Admin changes Adiutor's default time zone", async ({ page, putBack }) => {
  await signIn(page, PLATFORM_ADMIN);
  await page.goto('/admin/settings');
  // Put it back for the other tests, even if a step fails or the test times out.
  putBack(() => setDefaultTimeZone('UTC'));
  const row = settingRow(page, 'Default time zone');
  await expect(row).toContainText('UTC');
  await openSetting(page, 'Default time zone');
  const select = page.getByRole('combobox', { name: 'Default time zone' });
  await searchSelect(select, 'tokyo');
  await page.keyboard.press('Enter');
  await expect(select).toContainText('Tokyo');
  await page.getByRole('button', { name: 'Save default time zone' }).click();
  await expect(toasts(page)).toContainText('Default time zone saved.');
  await expect(row).toContainText('Tokyo');
  await page.reload();
  await expect(row).toContainText('Tokyo');
});

test('an Admin changes the default time format, which every page shows at once', async ({
  page,
  putBack,
}) => {
  await signIn(page, PLATFORM_ADMIN);
  await page.goto('/admin/settings');
  // Put it back for the other tests, even if a step fails or the test times out.
  putBack(() => setDefaultTimeFormat('24h'));
  const row = settingRow(page, 'Default time format');
  await expect(row).toContainText('24-hour');

  const dialog = await openSetting(page, 'Default time format');
  await dialog.getByRole('radio', { name: '12-hour' }).check();
  await dialog.getByRole('button', { name: 'Save default time format' }).click();

  await expect(toasts(page)).toContainText('Default time format saved.');
  await expect(row).toContainText('12-hour');
  await page.goto('/admin/settings/slas');
  await expect(settingRow(page, 'Business hours')).toContainText('AM to');
});

test('an Admin turns languages off, which nobody is offered or gets until they’re on again', async ({
  putBack,
  browser,
  page,
}) => {
  await signIn(page, PLATFORM_ADMIN);
  await page.goto('/admin/settings');
  // Someone who chose Spanish on the sign-in page.
  const visitor = await browser.newContext({ locale: 'en-US' });
  await visitor.addCookies([{ name: LOCALE_COOKIE, value: 'es-ES', url: E2E_BASE_URL }]);
  /**
   * Saves the Languages dialog, and waits until the save is through.
   */
  const save = async () => {
    const saved = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' && response.url().includes('/admin/settings'),
    );
    await page.getByRole('button', { name: 'Save languages' }).click();
    await saved;
    await expect(toasts(page)).toContainText('Languages saved.');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  };
  // Put them back for the other tests, even if a step fails or the test times out.
  putBack(() => setDefaultLocale('en-US'));
  try {
    const other = await visitor.newPage();
    await other.goto('/auth');
    await expect(other.locator('html')).toHaveAttribute('lang', 'es-ES');

    await openSetting(page, 'Languages');
    await page.getByRole('checkbox', { name: 'Español' }).uncheck();
    await save();
    // Their choice now counts as Default: the default language, and Spanish isn't offered.
    await other.reload();
    await expect(other.locator('html')).toHaveAttribute('lang', 'en-US');
    await other.getByRole('button', { name: 'Theme and language: System, English (US)' }).click();
    await expect(other.getByRole('menuitemradio', { name: 'Default' })).toBeChecked();
    await expect(other.getByRole('menuitemradio', { name: 'Español' })).toHaveCount(0);
    await other.keyboard.press('Escape');

    // With only English left, there's no language to choose.
    await openSetting(page, 'Languages');
    await expect(page.getByRole('checkbox', { name: 'English (US)' })).toBeDisabled();
    await page.getByRole('checkbox', { name: 'Nederlands' }).uncheck();
    await save();
    await other.reload();
    await other.getByRole('button', { name: 'Theme: System' }).click();
    await expect(other.getByRole('menuitemradio', { name: 'English (US)' })).toHaveCount(0);
    await other.keyboard.press('Escape');

    // Back on, their choice counts again.
    await openSetting(page, 'Languages');
    await page.getByRole('checkbox', { name: 'Español' }).check();
    await save();
    await other.reload();
    await expect(other.locator('html')).toHaveAttribute('lang', 'es-ES');
  } finally {
    await visitor.close();
  }
});

test('an Admin invites a Manager by email, changes their role, and keeps an Admin', async ({
  page,
  browser,
}) => {
  const email = freshAddress('new.manager');
  await signIn(page, PLATFORM_ADMIN);
  await page.goto('/admin/settings/staff');

  await sendInvitation(page, email, 'Manager');
  await expect(toasts(page)).toContainText(`Invitation sent to ${email}.`);

  // They accept with a new account and land on setting up MFA, as Managers must.
  const invited = await (await browser.newContext()).newPage();
  const invitation = await waitForEmail(email);
  expect(invitation.subject).toBe(`E2E Admin invited you to join ${STAFF_NAME}`);
  await invited.goto(linkIn(invitation));
  await expect(invited.getByRole('heading', { name: `Join ${STAFF_NAME}` })).toBeVisible();
  await createAccountFromInvitation(
    invited,
    'New Manager',
    'new-manager-password',
    '/account/security?setup=required',
  );
  await invited.context().close();

  // The Admin sees them on the staff and makes them Finance.
  await page.reload();
  const row = page.getByRole('row').filter({ hasText: email });
  await row.getByRole('combobox', { name: 'Role of New Manager' }).click();
  await page.getByRole('option', { name: 'Finance' }).click();
  await expect(toasts(page)).toContainText('Staff role saved.');

  // The only Admin can't step down: asked first, then refused.
  const adminRow = page.getByRole('row').filter({ hasText: PLATFORM_ADMIN.email });
  await adminRow.getByRole('combobox', { name: `Role of ${PLATFORM_ADMIN.name}` }).click();
  await page.getByRole('option', { name: 'Manager' }).click();
  await page
    .getByRole('alertdialog', { name: 'Step down to Manager?' })
    .getByRole('button', { name: 'Step down' })
    .click();
  await expect(adminRow.getByRole('alert')).toHaveText(
    'There must always be at least one staff Admin. Make someone else an Admin first.',
  );
});

test('a second staff Admin steps down after a confirmation, and lands on the dashboard', async ({
  page,
  browser,
}) => {
  const email = freshAddress('second.admin');
  await signIn(page, PLATFORM_ADMIN);
  await page.goto('/admin/settings/staff');
  await sendInvitation(page, email, 'Admin');
  await expect(toasts(page)).toContainText(`Invitation sent to ${email}.`);

  // They join and set up MFA, as staff Admins must.
  const admin = await (await browser.newContext()).newPage();
  // Its own client IP, so its sign-in doesn't count towards the limits of the page's.
  await useOwnClientIp(admin);
  await admin.goto(linkIn(await waitForEmail(email)));
  await createAccountFromInvitation(
    admin,
    'Second Admin',
    'second-admin-password',
    '/account/security?setup=required',
  );
  await setUpAuthenticator(admin, 'second-admin-password');

  // On their own row, the select asks first, in their own words.
  await admin.goto('/admin/settings/staff');
  const ownRow = admin.getByRole('row').filter({ has: admin.getByText('You', { exact: true }) });
  await expect(ownRow.getByRole('button', { name: 'Leave the staff' })).toBeVisible();
  await ownRow.getByRole('combobox', { name: 'Role of Second Admin' }).click();
  await admin.getByRole('option', { name: 'Manager' }).click();
  const dialog = admin.getByRole('alertdialog', { name: 'Step down to Manager?' });
  await expect(dialog).toContainText("You can't raise your own role again");
  await dialog.getByRole('button', { name: 'Step down' }).click();

  // Not the staff settings' 404: the dashboard, saying what happened.
  await expect(admin).toHaveURL('/dashboard?notice=stepped-down');
  await expect(
    admin.getByRole('status').filter({ hasText: 'You stepped down from staff Admin.' }),
  ).toBeVisible();
  await admin.goto('/admin/settings/staff');
  await expect(admin.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await admin.context().close();
});

test('an Admin creates a staff invite link that someone uses', async ({ page, browser }) => {
  await signIn(page, PLATFORM_ADMIN);
  await page.goto('/admin/settings/staff');

  const inviteLink = await createInviteLink(page, 'Support');
  expect(inviteLink).toMatch(/\/join\/[A-Za-z0-9_-]{43}$/);

  const email = freshAddress('linked.staff');
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(inviteLink);
  await expect(visitor.getByRole('heading', { name: `Join ${STAFF_NAME}` })).toBeVisible();
  await visitor.getByLabel('Email').fill(email);
  await visitor.getByRole('button', { name: 'Continue' }).click();
  await expect(visitor.getByRole('status')).toContainText(`we've sent an email to ${email}`);
  expect((await waitForEmail(email)).subject).toContain(`join ${STAFF_NAME}`);
  await visitor.context().close();
});

test('an Admin who confirmed long ago confirms it’s them before giving staff or Admin roles', async ({
  page,
}) => {
  await signIn(page, PLATFORM_ADMIN);
  const confirm = /^Confirm it.s you$/;

  // Confirmed just now: invite someone to the staff, to resend once the confirmation is old.
  const email = freshAddress('resend.support');
  await page.goto('/admin/settings/staff');
  await sendInvitation(page, email, 'Support');
  await expect(toasts(page)).toContainText(`Invitation sent to ${email}.`);

  // Signed in 20 minutes ago, as far as the confirmation window goes.
  await backdateMfaConfirmation(PLATFORM_ADMIN.email, 20);

  // Every staff role needs it: Invite asks before its dialog opens, and the step-up page comes
  // back to the card it's on.
  await page.goto('/admin/settings/staff');
  await page.getByRole('button', { name: 'Invite', exact: true }).click();
  await expect(page).toHaveURL(
    '/auth/verify?callbackURL=%2Fadmin%2Fsettings%2Fstaff%23people&for=change',
  );

  // So does Create invite link, coming back to the card of the invite links.
  await page.goto('/admin/settings/staff');
  await page.getByRole('button', { name: 'Create invite link' }).click();
  await expect(page).toHaveURL(
    '/auth/verify?callbackURL=%2Fadmin%2Fsettings%2Fstaff%23invite-links&for=change',
  );

  // In a company only the Admin role does: Client and Watcher invitations can be sent.
  // At the address the app links to (its URL name), which the step-up page returns to.
  const membersPath = `/companies/${COMPANY_SLUG}/members`;
  await page.goto(membersPath);
  await page.getByRole('button', { name: 'Invite', exact: true }).click();
  const companyInvite = invitationForm(page);
  await expect(companyInvite.getByRole('button', { name: 'Send invitations' })).toBeVisible();
  await companyInvite.getByRole('combobox', { name: 'Role', exact: true }).click();
  await page.getByRole('option', { name: /^Admin/ }).click();
  await expect(companyInvite.getByRole('button', { name: 'Send invitations' })).toHaveCount(0);

  // The step-up page, in change mode, coming back to the Members card, which holds the Invite button.
  await companyInvite.getByRole('link', { name: confirm }).click();
  await expect(page).toHaveURL(
    `/auth/verify?callbackURL=${encodeURIComponent(`${membersPath}#members`)}&for=change`,
  );
  await expect(page.getByRole('heading', { name: confirm })).toBeVisible();

  // "Resend" asks only once the service refuses, and still comes back to the open invitations.
  await page.goto('/admin/settings/staff');
  const resend = page.getByRole('button', { name: `Resend invitation to ${email}` });
  await resend.click();
  await expect(page).toHaveURL(
    '/auth/verify?callbackURL=%2Fadmin%2Fsettings%2Fstaff%23invitations&for=change',
  );
  await confirmWithAuthenticator(page, PLATFORM_ADMIN.totpSecret);

  // Back on the card where they clicked: scrolled to, with focus on its heading.
  await expect(page).toHaveURL('/admin/settings/staff#invitations', { timeout: 15_000 });
  const invitations = page.getByRole('heading', { name: 'Open invitations' });
  await expect(invitations).toBeFocused();
  await expect(invitations).toBeInViewport();
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);

  // Confirmed just now, it goes ahead.
  await resend.click();
  await expect(toasts(page)).toContainText(`Invitation sent to ${email} again.`);
});
