/**
 * @file End-to-end tests for access tokens and the API (decision 0081): a
 * staff Admin turns the API on in Settings; a Client makes a token with the
 * keyboard alone, copies it from where it's shown once, reads the API with
 * it, and revokes it, after which the API refuses it; a token made to change
 * things raises a request and replies to it, which its page shows as made
 * "via the API" (decision 0082). The API is off again after each test, as on
 * a fresh install.
 */
import { randomUUID } from 'node:crypto';

import expectAccessible from './support/axe';
import { setApi } from './support/db';
import { PLATFORM_ADMIN, REQUESTS_CLIENT } from './support/fixtures';
import { signIn, toasts } from './support/helpers';
import { expect, test } from './support/test';

test.afterEach(async () => {
  await setApi(false);
});

test('a staff Admin turns access tokens on in Settings', async ({ page }) => {
  await signIn(page, PLATFORM_ADMIN);
  await page.goto('/admin/settings/integrations');
  const card = page.getByRole('region', { name: 'API' });
  const box = card.getByRole('checkbox', { name: 'Allow access tokens' });
  await expect(box).not.toBeChecked();

  await box.check();
  await card.getByRole('button', { name: 'Save API setting' }).click();

  await expect(toasts(page)).toContainText('API setting saved.');
  await expect(box).toBeChecked();
});

test('a Client makes a token with the keyboard, reads the API with it and revokes it', async ({
  page,
  request,
}) => {
  await setApi(true);
  const name = `Script ${randomUUID().slice(0, 8)}`;
  await signIn(page, REQUESTS_CLIENT);
  await page.goto('/account/security');
  const card = page.getByRole('region', { name: 'Access tokens' });
  const make = card.getByRole('button', { name: 'Make token' });

  // Opened, filled in and sent with the keyboard alone.
  await make.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Make an access token' });
  // Focus starts on the dialog's first control, its Close button.
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('textbox', { name: 'Name' })).toBeFocused();
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');

  // Shown once, to copy.
  const shown = dialog.getByRole('textbox', { name: 'Access token' });
  await expect(shown).toHaveValue(/^ad_[\w-]{43}$/);
  await expect(dialog.getByRole('button', { name: 'Copy token' })).toBeVisible();
  await expectAccessible(page);
  const token = await shown.inputValue();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(make).toBeFocused();
  await expect(toasts(page)).toContainText('Access token made.');
  await expect(card).toContainText(name);
  await expect(card).toContainText('Not used yet');

  // The API reads as the token's owner, never with a cookie.
  const me = await request.get('/api/v1/me', { headers: { Authorization: `Bearer ${token}` } });
  expect(me.status()).toBe(200);
  expect((await me.json()).data.user).toMatchObject({
    name: REQUESTS_CLIENT.name,
    staffRole: null,
  });
  const listed = await request.get('/api/v1/requests?status=all', {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(listed.status()).toBe(200);
  expect((await listed.json()).data.every((item: object) => !('priority' in item))).toBe(true);
  expect((await page.request.get('/api/v1/me')).status()).toBe(401);

  // Revoked: refused from then on.
  await card.getByRole('button', { name: `Revoke ${name}` }).click();
  const confirm = page.getByRole('alertdialog', { name: `Revoke ${name}?` });
  await confirm.getByRole('button', { name: 'Revoke' }).click();
  await expect(toasts(page)).toContainText(`${name} is revoked.`);
  await expect(card).not.toContainText(name);
  const refused = await request.get('/api/v1/me', {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(refused.status()).toBe(401);
  expect(refused.headers()['content-type']).toBe('application/problem+json');
});

test('a token made to change things raises a request and replies, marked via the API', async ({
  page,
  request,
}) => {
  await setApi(true);
  const name = `Changes ${randomUUID().slice(0, 8)}`;
  await signIn(page, REQUESTS_CLIENT);
  await page.goto('/account/security');
  const card = page.getByRole('region', { name: 'Access tokens' });
  await card.getByRole('button', { name: 'Make token' }).click();
  const dialog = page.getByRole('dialog', { name: 'Make an access token' });
  await dialog.getByRole('textbox', { name: 'Name' }).fill(name);
  const read = dialog.getByRole('radio', { name: 'Read', exact: true });
  await expect(read).toBeChecked();
  await dialog.getByRole('radio', { name: 'Read and change' }).check();
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Make token' }).click();
  const token = await dialog.getByRole('textbox', { name: 'Access token' }).inputValue();
  await page.keyboard.press('Escape');
  await expect(card).toContainText('Reads and changes');
  const headers = { Authorization: `Bearer ${token}` };

  try {
    const me = (await (await request.get('/api/v1/me', { headers })).json()).data;
    const types = (await (await request.get('/api/v1/request-types', { headers })).json()).data;
    const type = types.find((item: { archived: boolean }) => !item.archived);
    const raised = await request.post('/api/v1/requests', {
      headers: { ...headers, 'Idempotency-Key': randomUUID() },
      data: {
        company: me.user.companies[0].id,
        title: 'The monitor reports a full disk',
        description: 'Raised by the **monitor**.',
        type: type.key,
      },
    });
    expect(raised.status()).toBe(201);
    const { number } = (await raised.json()).data;
    const replied = await request.post(`/api/v1/requests/${number}/replies`, {
      headers,
      data: { body: 'The disk is full again.' },
    });
    expect(replied.status()).toBe(201);

    await page.goto(`/requests/${number}`);
    await expect(
      page.getByRole('heading', { name: 'The monitor reports a full disk' }),
    ).toBeVisible();
    await expect(page.getByRole('main')).toContainText('The disk is full again.');
    await expect(page.getByRole('main').getByText('via the API').first()).toBeVisible();
    await expectAccessible(page);
  } finally {
    await page.goto('/account/security');
    await card.getByRole('button', { name: `Revoke ${name}` }).click();
    await page
      .getByRole('alertdialog', { name: `Revoke ${name}?` })
      .getByRole('button', { name: 'Revoke' })
      .click();
    await expect(card).not.toContainText(name);
  }
});
