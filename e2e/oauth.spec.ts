/**
 * @file End-to-end tests for apps that connect through OAuth (decision 0086):
 * a staff Admin adds an app on Settings › Integrations and copies its secret
 * from where it's shown once; a Client allows an app on the consent page,
 * which sends them back to it with a code that the app exchanges for the
 * API's tokens, refreshes, and loses on a Disconnect from the Security page;
 * a refresh token used twice ends the connection. A company's Admin adds an
 * app of the company's own (decision 0106), which a colleague connects, an
 * outsider can't, and the Admin disconnects again. The API is off again after
 * each test, as on a fresh install, and every app a test adds is removed.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';

import type { APIRequestContext, Page } from '@playwright/test';

import { defined } from '../src/lib/defined';
import expectAccessible from './support/axe';
import {
  addOAuthApp,
  backdateMfaConfirmation,
  createCompany,
  removeOAuthAppsNamed,
  setApi,
  storePerson,
} from './support/db';
import { PLATFORM_ADMIN, REQUESTS_CLIENT } from './support/fixtures';
import {
  createFreshAccount,
  freshAddress,
  setUpAuthenticator,
  signIn,
  toasts,
  useOwnClientIp,
} from './support/helpers';
import { expect, test } from './support/test';

/** Where the test's app on a device listens, which the browser never reaches. */
const REDIRECT_URI = 'http://127.0.0.1:51234/callback';

test.afterEach(async () => {
  await setApi(false);
});

/**
 * Asks the token endpoint for tokens, as an app on a device does.
 *
 * @param request - Playwright's request context, without a session.
 * @param form - The form's fields besides `client_id`.
 * @param clientId - The app's client ID.
 * @returns The response's status and body.
 */
async function askToken(
  request: APIRequestContext,
  form: Record<string, string>,
  clientId: string,
): Promise<{ status: number; body: Record<string, string> }> {
  const response = await request.post('/api/oauth/token', {
    form: { client_id: clientId, ...form },
  });
  return { status: response.status(), body: await response.json() };
}

/**
 * Allows the app on the consent page, for as long as chosen, and catches the
 * code the browser is sent back with.
 *
 * @param page - The Client's page.
 * @param clientId - The app's client ID.
 * @param lifetime - The option to choose, e.g. "30 days".
 * @returns The code and the PKCE verifier it was asked with.
 */
async function allow(
  page: Page,
  clientId: string,
  lifetime: string,
): Promise<{ code: string; verifier: string }> {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const state = randomUUID();
  let reached: URL | undefined;
  await page.route(`${REDIRECT_URI}**`, async (route) => {
    reached = new URL(route.request().url());
    await route.fulfill({ status: 200, contentType: 'text/plain', body: 'Connected.' });
  });
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    scope: 'read write',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  await page.goto(`/oauth/authorize?${query}`);
  await page.getByRole('combobox', { name: 'Stays connected' }).click();
  await page.getByRole('option', { name: lifetime }).click();
  await page.getByRole('button', { name: 'Allow' }).click();
  await expect.poll(() => reached?.searchParams.get('state')).toBe(state);
  const code = reached?.searchParams.get('code');
  expect(code).toBeTruthy();
  expect(reached?.searchParams.get('iss')).toBeTruthy();
  return { code: code ?? '', verifier };
}

test('a staff Admin adds an app and copies its secret, shown once', async ({ page, putBack }) => {
  const name = `Adiutor Tests Sync ${randomUUID().slice(0, 8)}`;
  putBack(() => removeOAuthAppsNamed(name));
  await signIn(page, PLATFORM_ADMIN);
  await page.goto('/admin/settings/integrations');
  const card = page.getByRole('region', { name: 'Apps' });
  // The API is off, so the card says apps can't connect yet.
  await expect(card).toContainText('Apps can’t connect until access tokens are turned on');

  await card.getByRole('button', { name: 'Add app' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add an app' });
  await dialog.getByRole('textbox', { name: 'Name' }).fill(name);
  await dialog.getByRole('radio', { name: 'Only the staff' }).check();
  await dialog.getByRole('radio', { name: 'Runs on a server, with a secret' }).check();
  await dialog.getByRole('radio', { name: 'Read and write' }).check();
  await dialog.getByRole('textbox', { name: 'Redirect addresses' }).fill('https://adiutor.test/cb');
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Add app' }).click();

  const secret = dialog.getByRole('textbox', { name: 'Client secret' });
  await expect(secret).toHaveValue(/^ads_[\w-]{43}$/);
  await expect(dialog.getByRole('button', { name: 'Copy secret' })).toBeVisible();
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(toasts(page)).toContainText('App added.');

  await card.getByRole('link', { name }).click();
  await expect(page).toHaveURL(/\/admin\/settings\/apps\/[\w-]+$/);
  await expect(page.getByRole('main')).toContainText('https://adiutor.test/cb');
  await expect(page.getByRole('main')).toContainText('Staff only');
  await expectAccessible(page);
});

test('a Client allows an app, which uses the API until they disconnect it', async ({
  page,
  putBack,
  request,
}) => {
  await setApi(true);
  const name = `Adiutor Tests Sync ${randomUUID().slice(0, 8)}`;
  putBack(() => removeOAuthAppsNamed(name));
  const clientId = await addOAuthApp(name, REDIRECT_URI);
  await signIn(page, REQUESTS_CLIENT);

  const { code, verifier } = await allow(page, clientId, '30 days');
  const exchanged = await askToken(
    request,
    { grant_type: 'authorization_code', code, redirect_uri: REDIRECT_URI, code_verifier: verifier },
    clientId,
  );
  expect(exchanged.status).toBe(200);
  expect(exchanged.body).toMatchObject({ token_type: 'Bearer', scope: 'read write' });

  // The API reads as the person who allowed it, and names the app.
  const me = await request.get('/api/v1/me', {
    headers: { Authorization: `Bearer ${exchanged.body.access_token}` },
  });
  expect(me.status()).toBe(200);
  expect((await me.json()).data).toMatchObject({
    user: { name: REQUESTS_CLIENT.name },
    token: { app: { name } },
  });

  const refreshed = await askToken(
    request,
    {
      grant_type: 'refresh_token',
      refresh_token: defined(exchanged.body.refresh_token, 'the refresh token'),
    },
    clientId,
  );
  expect(refreshed.status).toBe(200);

  // Disconnected on the Security page: neither token works from then on.
  await page.goto('/account/security');
  const card = page.getByRole('region', { name: 'Apps' });
  await expect(card).toContainText(name);
  await card.getByRole('button', { name: `Disconnect ${name}` }).click();
  await page
    .getByRole('alertdialog', { name: `Disconnect ${name}?` })
    .getByRole('button', { name: 'Disconnect' })
    .click();
  await expect(toasts(page)).toContainText(`${name} is disconnected.`);
  await expect(card).not.toContainText(name);
  const refused = await request.get('/api/v1/me', {
    headers: { Authorization: `Bearer ${refreshed.body.access_token}` },
  });
  expect(refused.status()).toBe(401);
  const again = await askToken(
    request,
    {
      grant_type: 'refresh_token',
      refresh_token: defined(refreshed.body.refresh_token, 'the refresh token'),
    },
    clientId,
  );
  expect(again).toMatchObject({ status: 400, body: { error: 'invalid_grant' } });
});

test('a refresh token used twice ends the connection', async ({ page, putBack, request }) => {
  await setApi(true);
  const name = `Adiutor Tests Sync ${randomUUID().slice(0, 8)}`;
  putBack(() => removeOAuthAppsNamed(name));
  const clientId = await addOAuthApp(name, REDIRECT_URI);
  await signIn(page, REQUESTS_CLIENT);

  const { code, verifier } = await allow(page, clientId, 'Until you disconnect it');
  const first = await askToken(
    request,
    { grant_type: 'authorization_code', code, redirect_uri: REDIRECT_URI, code_verifier: verifier },
    clientId,
  );
  const second = await askToken(
    request,
    {
      grant_type: 'refresh_token',
      refresh_token: defined(first.body.refresh_token, 'the refresh token'),
    },
    clientId,
  );
  expect(second.status).toBe(200);

  // The old one again: someone else may hold it, so the whole connection ends.
  const reused = await askToken(
    request,
    {
      grant_type: 'refresh_token',
      refresh_token: defined(first.body.refresh_token, 'the refresh token'),
    },
    clientId,
  );
  expect(reused).toMatchObject({ status: 400, body: { error: 'invalid_grant' } });
  const refused = await request.get('/api/v1/me', {
    headers: { Authorization: `Bearer ${second.body.access_token}` },
  });
  expect(refused.status()).toBe(401);
  await page.goto('/account/security');
  await expect(page.getByRole('region', { name: 'Apps' })).not.toContainText(name);
});

test('a company’s Admin adds an app that a colleague can connect, and an outsider can’t', async ({
  browser,
  page,
  putBack,
  request,
}) => {
  // Three people, one of them with a new authenticator: room beyond the 30-second default on CI.
  test.setTimeout(90_000);
  await setApi(true);
  const id = randomUUID().slice(0, 8);
  const name = `Adiutor Tests Desk ${id}`;
  const slug = `adiutor-tests-apps-${id}`;
  putBack(() => removeOAuthAppsNamed(name));
  const companyId = await createCompany({ name: 'Adiutor Tests Apps', slug });
  const colleague = {
    name: 'Apps Colleague Tester',
    email: freshAddress('apps-colleague'),
    password: 'apps-colleague-password',
  };
  await storePerson(colleague, companyId);
  const adminEmail = freshAddress('apps-admin');
  await createFreshAccount(page, {
    companyId,
    email: adminEmail,
    name: 'Apps Admin Tester',
    password: 'apps-admin-password',
    role: 'admin',
    landsOn: '/account/security?setup=required',
  });
  await setUpAuthenticator(page, 'apps-admin-password');

  // The Admin adds it on the company's Apps tab.
  await page.goto(`/companies/${slug}`);
  await page
    .getByRole('navigation', { name: 'Company sections' })
    .getByRole('link', { name: 'Apps' })
    .click();
  const card = page.getByRole('region', { name: 'Apps' });
  await expect(card).toContainText('No apps yet');
  await expectAccessible(page);
  await card.getByRole('button', { name: 'Add app' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add an app' });
  await expect(dialog.getByRole('radio', { name: 'Only the staff' })).toHaveCount(0);
  await dialog.getByRole('textbox', { name: 'Name' }).fill(name);
  await dialog.getByRole('radio', { name: 'Runs on a device, without a secret' }).check();
  await dialog.getByRole('radio', { name: 'Read and write' }).check();
  await dialog.getByRole('textbox', { name: 'Redirect addresses' }).fill(REDIRECT_URI);
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Add app' }).click();
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(toasts(page)).toContainText('App added.');
  await card.getByRole('link', { name }).click();
  await expect(page).toHaveURL(new RegExp(`/companies/${slug}/apps/[\\w-]+$`));
  const clientId = new URL(page.url()).pathname.split('/').at(-1) ?? '';
  const people = page.getByRole('region', { name: 'Connected people' });
  await expect(people).toContainText('No one has connected it');

  // An outsider gets what an unknown app gets.
  const outsiderContext = await browser.newContext();
  const outsider = await outsiderContext.newPage();
  await useOwnClientIp(outsider);
  await signIn(outsider, REQUESTS_CLIENT);
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    scope: 'read',
    code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    code_challenge_method: 'S256',
  });
  await outsider.goto(`/oauth/authorize?${query}`);
  await expect(outsider.getByRole('main')).not.toContainText(name);
  await expect(outsider.getByRole('button', { name: 'Allow' })).toHaveCount(0);
  await outsiderContext.close();

  // The colleague connects it, and it acts as them at the company.
  const colleagueContext = await browser.newContext();
  const theirs = await colleagueContext.newPage();
  await useOwnClientIp(theirs);
  await signIn(theirs, colleague);
  const { code, verifier } = await allow(theirs, clientId, '30 days');
  const { body } = await askToken(
    request,
    { grant_type: 'authorization_code', code, redirect_uri: REDIRECT_URI, code_verifier: verifier },
    clientId,
  );
  /**
   * Asks the API who the app acts as.
   *
   * @returns The answer.
   */
  const me = () =>
    request.get('/api/v1/me', { headers: { Authorization: `Bearer ${body.access_token}` } });
  expect((await me()).status()).toBe(200);
  await theirs.goto('/account/security');
  await expect(theirs.getByRole('region', { name: 'Apps' })).toContainText(
    'Adiutor Tests Apps’s own app',
  );
  await colleagueContext.close();

  // The Admin sees them by name, never their address, and disconnects them.
  await page.reload();
  await expect(people).toContainText(colleague.name);
  await expect(people).not.toContainText(colleague.email);
  await expectAccessible(page);
  // Confirming long ago, editing asks for it first, and comes back to the table as it was.
  await backdateMfaConfirmation(adminEmail, 20);
  await page.goto(`/companies/${slug}/apps/${clientId}?sort=connected&dir=asc`);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page).toHaveURL((url) =>
    (url.searchParams.get('callbackURL') ?? '').startsWith(
      `/companies/${slug}/apps/${clientId}?sort=connected`,
    ),
  );
  await page.goBack();

  await people.getByRole('button', { name: `Disconnect ${colleague.name}` }).click();
  await page
    .getByRole('alertdialog', { name: `Disconnect ${colleague.name}?` })
    .getByRole('button', { name: 'Disconnect' })
    .click();
  await expect(toasts(page)).toContainText(`${colleague.name} is disconnected.`);
  await expect(people).toContainText('No one has connected it');
  expect((await me()).status()).toBe(401);

  // Removing the app goes back to the list.
  await page.getByRole('button', { name: 'Remove app' }).click();
  await page
    .getByRole('alertdialog', { name: `Remove ${name}?` })
    .getByRole('button', { name: 'Remove app' })
    .click();
  await expect(toasts(page)).toContainText('App removed.');
  await expect(card).toContainText('No apps yet');
});
