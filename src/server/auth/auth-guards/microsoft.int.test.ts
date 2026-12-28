/**
 * @file Runs Better Auth's real sign-in with Microsoft (`auth.handler`, with
 * the app's guards and reactions, and Microsoft itself faked), for which of
 * its addresses count (decision 0105): only one whose domain Microsoft
 * verified finds an account, every other one gets the same answer whether or
 * not it has an account, and a connected account signs in whatever its
 * address. Also what Microsoft is asked for, and connecting an account from
 * the Security page.
 */
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { account, session, user } from '@/db/schema';
import { auth } from '@/lib/auth';
import { firstRow } from '@/lib/defined';
import { env } from '@/lib/env';

import { createUser, saveSettings, setupTestContext } from '../../../../tests/integration/helpers';
import { sealSecret } from '../../sealed-secrets';
import { newBrowser } from '../test-helpers';

vi.mock('@/lib/email', () => ({ sendEmail: vi.fn() }));

const { db } = setupTestContext();

/** The directory Adiutor's app is registered in. */
const DIRECTORY = '00000000-aaaa-4bbb-8ccc-000000000001';

/** The Microsoft account that signs in. */
const OID = '00000000-aaaa-4bbb-8ccc-0000000000ff';

/** The claims of the ID token Microsoft sends, on top of who the account is. */
let claims: Record<string, unknown>;

/** The addresses Microsoft was asked at. */
let asked: string[];

/**
 * A JSON value as a part of a token.
 *
 * @param value - The value.
 * @returns Its base64url text.
 */
const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

/**
 * Answers as Microsoft does: an ID token for any code.
 *
 * @param input - The address asked.
 * @returns Microsoft's answer.
 */
async function fakeMicrosoft(input: string | URL | Request): Promise<Response> {
  const url = input instanceof Request ? input.url : String(input);
  asked.push(url);
  if (!url.endsWith('/oauth2/v2.0/token')) {
    throw new Error(`Unexpected request to ${url}`);
  }
  const token = { oid: OID, sub: 'pairwise', name: 'Jane', ...claims };
  return Response.json({
    token_type: 'Bearer',
    access_token: 'adiutor-tests-token',
    id_token: `${part({ alg: 'RS256' })}.${part(token)}.signature`,
  });
}

/**
 * Turns Microsoft sign-in on in Settings.
 *
 * @param only - Whether only accounts of {@link DIRECTORY} may sign in.
 */
async function turnOn(only = false): Promise<void> {
  await saveSettings(db, {
    'sign_in.microsoft': {
      clientId: 'adiutor-tests-client',
      clientSecret: await sealSecret('adiutor-tests-secret'),
      directory: { id: DIRECTORY, only },
    },
  });
}

beforeEach(async () => {
  claims = { preferred_username: 'jane@adiutor.test' };
  asked = [];
  vi.stubGlobal('fetch', fakeMicrosoft);
  await turnOn();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A browser. */
type Browser = ReturnType<typeof newBrowser>;

/**
 * Comes back from Microsoft to where a sign-in or connection started.
 *
 * @param browser - The browser.
 * @param started - The response that sends the browser to Microsoft.
 * @returns Where the browser is sent next.
 */
async function comeBack(browser: Browser, started: Response): Promise<string> {
  const { url } = (await started.json()) as { url: string };
  const state = new URL(url).searchParams.get('state') ?? '';
  const back = await auth.handler(
    new Request(
      `${env.BETTER_AUTH_URL}/api/auth/callback/microsoft?${new URLSearchParams({ code: 'adiutor-tests-code', state })}`,
      { headers: { cookie: browser.cookie() } },
    ),
  );
  browser.keep(back);
  return back.headers.get('location') ?? '';
}

/**
 * Starts signing in with Microsoft, as the sign-in page does.
 *
 * @param browser - The browser.
 * @returns The response.
 */
const start = (browser: Browser) =>
  browser.post('sign-in/social', { provider: 'microsoft', callbackURL: '/dashboard' });

/**
 * Signs in with Microsoft.
 *
 * @returns Where the browser ends up.
 */
async function signIn(): Promise<string> {
  const browser = newBrowser();
  return comeBack(browser, await start(browser));
}

/**
 * Connects a Microsoft account to a user.
 *
 * @param userId - The user.
 * @param accountId - The account's ID at Microsoft.
 */
async function connect(userId: string, accountId = OID): Promise<void> {
  await db.insert(account).values({ userId, providerId: 'microsoft', accountId });
}

describe('signing in with Microsoft', () => {
  it.each([true, 1, '1', 'true'])(
    'connects the account with the same address when its domain is verified (%j)',
    async (verified) => {
      const userId = await createUser(db, 'jane@adiutor.test');
      claims = { ...claims, email: 'Jane@adiutor.test', xms_edov: verified };

      expect(await signIn()).toBe('/dashboard');

      const row = firstRow(
        await db.select().from(account).where(eq(account.userId, userId)),
        'the account',
      );
      expect(row).toMatchObject({
        providerId: 'microsoft',
        accountId: OID,
        accountName: 'jane@adiutor.test',
        accountImage: null,
        mfaVerified: false,
        accessToken: null,
        idToken: null,
        refreshToken: null,
      });
      const signedIn = firstRow(
        await db.select().from(session).where(eq(session.userId, userId)),
        'the session',
      );
      expect(signedIn.mfaVerified).toBe(false);
    },
  );

  it.each([
    ['nothing about it', {}],
    ['that it isn’t verified', { xms_edov: false }],
    ['"0"', { xms_edov: '0' }],
    ['a list', { xms_edov: [true] }],
    ['claims a directory’s admin could write', { email_verified: true }],
    [
      'other claims about addresses',
      {
        verified_primary_email: ['jane@adiutor.test'],
        verified_secondary_email: ['jane@adiutor.test'],
      },
    ],
  ])('gives nobody’s account away when Microsoft says %s', async (_said, said) => {
    const userId = await createUser(db, 'jane@adiutor.test');
    claims = { ...claims, email: 'jane@adiutor.test', ...said };

    const withAccount = await signIn();
    claims = { ...claims, email: 'nobody@adiutor.test' };
    const withoutAccount = await signIn();

    expect(withAccount).toContain('error=signup_disabled');
    expect(withAccount).toBe(withoutAccount);
    expect(await db.$count(account)).toBe(0);
    expect(await db.$count(session)).toBe(0);
    const row = firstRow(await db.select().from(user).where(eq(user.id, userId)), 'the user');
    expect(row.email).toBe('jane@adiutor.test');
  });

  it('signs a connected account in, without an address or with someone else’s', async () => {
    const userId = await createUser(db, 'jane@adiutor.test');
    const otherId = await createUser(db, 'kim@adiutor.test');
    await connect(userId);

    expect(await signIn()).toBe('/dashboard');
    claims = { ...claims, email: 'kim@adiutor.test', xms_edov: true };
    expect(await signIn()).toBe('/dashboard');

    expect(await db.$count(session, eq(session.userId, userId))).toBe(2);
    expect(await db.$count(session, eq(session.userId, otherId))).toBe(0);
    const row = firstRow(await db.select().from(user).where(eq(user.id, userId)), 'the user');
    expect(row.email).toBe('jane@adiutor.test');
  });

  it('gives a stranger no account', async () => {
    claims = { ...claims, email: 'stranger@adiutor.test', xms_edov: true };

    expect(await signIn()).toContain('error=signup_disabled');
    expect(await db.$count(user)).toBe(0);
  });

  it.each([
    [false, 'common'],
    [true, DIRECTORY],
  ])('asks only for who someone is (only one directory: %j)', async (only, tenant) => {
    await turnOn(only);
    claims = { ...claims, tid: DIRECTORY };
    const browser = newBrowser();
    const started = await start(browser);
    const { url } = (await started.clone().json()) as { url: string };

    const address = new URL(url);
    expect(address.origin).toBe('https://login.microsoftonline.com');
    expect(address.pathname).toBe(`/${tenant}/oauth2/v2.0/authorize`);
    expect(address.searchParams.get('scope')).toBe('openid profile email');

    await comeBack(browser, started);
    // Never the profile or its picture.
    expect(asked).toEqual([`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`]);
  });
});

describe('only accounts of one directory', () => {
  /**
   * Connects {@link OID} to a new user and signs in with it.
   *
   * @param tid - The directory Microsoft says the account is in.
   * @returns Where the browser ends up.
   */
  async function signInFrom(tid: unknown): Promise<string> {
    await turnOn(true);
    await connect(await createUser(db, 'jane@adiutor.test'));
    claims = { ...claims, ...(tid !== undefined && { tid }) };
    return signIn();
  }

  it.each([DIRECTORY, DIRECTORY.toUpperCase()])('lets one of it in (%s)', async (tid) => {
    expect(await signInFrom(tid)).toBe('/dashboard');
  });

  it.each([['00000000-aaaa-4bbb-8ccc-000000000002'], [undefined], [[DIRECTORY]]])(
    'refuses any other, also one that’s connected already (%j)',
    async (tid) => {
      expect(await signInFrom(tid)).toContain('error=unable_to_get_user_info');
      expect(await db.$count(session)).toBe(0);
    },
  );
});

describe('connecting Microsoft from the Security page', () => {
  it.each([
    ['the same address', { email: 'jane@adiutor.test' }],
    ['another address', { email: 'jane@elsewhere.test' }],
    ['no address', {}],
  ])('works with %s, which then isn’t taken as verified', async (_which, address) => {
    const userId = await createUser(db, 'jane@adiutor.test');
    await db.update(user).set({ emailVerified: false }).where(eq(user.id, userId));
    const browser = newBrowser();
    // Signed in with an account that's connected already, to connect another one.
    await connect(userId, 'connected-before');
    claims = { ...claims, oid: 'connected-before' };
    expect(await comeBack(browser, await start(browser))).toBe('/dashboard');
    claims = { preferred_username: 'jane@adiutor.test', ...address };

    const started = await browser.post('link-social', {
      provider: 'microsoft',
      callbackURL: '/account/security',
    });
    expect(started.status).toBe(200);
    expect(await comeBack(browser, started)).toBe('/account/security');

    expect(
      await db.$count(account, and(eq(account.userId, userId), eq(account.accountId, OID))),
    ).toBe(1);
    const row = firstRow(await db.select().from(user).where(eq(user.id, userId)), 'the user');
    expect(row.emailVerified).toBe(false);
  });
});
