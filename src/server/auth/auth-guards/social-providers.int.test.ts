/**
 * @file Runs Better Auth's real sign-in with GitHub (`auth.handler`, with
 * the app's guards and reactions, and GitHub itself faked) with credentials
 * from Settings: a change counts for the very next request, without a
 * restart, at the start of a sign-in and when GitHub sends the user back.
 * Also which of Better Auth's endpoints get the providers.
 */
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { session, user } from '@/db/schema';
import { auth } from '@/lib/auth';
import { env } from '@/lib/env';
import { BROWSER_AUTH_PATHS } from '@/lib/sign-in/auth-endpoints';

import {
  createUser,
  saveSettings,
  setupTestContext,
  turnOffGitHubSignIn,
} from '../../../../tests/integration/helpers';
import { sealSecret } from '../../sealed-secrets';
import { cookieJar, newBrowser } from '../test-helpers';
import { SOCIAL_PROVIDER_PATHS, socialProvidersFor } from './social-providers';
import { request } from './test-helpers';

vi.mock('@/lib/email', () => ({ sendEmail: vi.fn() }));

const { db } = setupTestContext();

/** What GitHub was asked to trade a code for a token with, by request. */
let traded: URLSearchParams[];

/** The address of the GitHub account that signs in. */
let githubEmail: string;

/**
 * Answers as GitHub does: a token for any code, and the account it belongs to.
 *
 * @param input - The address asked.
 * @param init - The request.
 * @returns GitHub's answer.
 */
async function fakeGitHub(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = input instanceof Request ? input.url : String(input);
  if (url === 'https://github.com/login/oauth/access_token') {
    traded.push(new URLSearchParams(String(init?.body)));
    return Response.json({ access_token: 'adiutor-tests-token', token_type: 'bearer' });
  }
  if (url === 'https://api.github.com/user/emails') {
    return Response.json([{ email: githubEmail, primary: true, verified: true }]);
  }
  if (url === 'https://api.github.com/user') {
    return Response.json({
      id: 4242,
      login: 'adiutor-tests',
      name: 'Adiutor Tests',
      email: githubEmail,
      two_factor_authentication: true,
    });
  }
  throw new Error(`Unexpected request to ${url}`);
}

beforeEach(() => {
  turnOffGitHubSignIn();
  traded = [];
  githubEmail = 'jane@adiutor.test';
  vi.stubGlobal('fetch', fakeGitHub);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/**
 * Saves GitHub's credentials in Settings.
 *
 * @param name - Tells them from others.
 */
async function saveGitHub(name: string): Promise<void> {
  await saveSettings(db, {
    'sign_in.github': {
      clientId: `${name}-client`,
      clientSecret: await sealSecret(`${name}-secret`),
    },
  });
}

/**
 * Starts signing in with GitHub, as the sign-in page does.
 *
 * @param browser - The browser.
 * @returns The response.
 */
const start = (browser: ReturnType<typeof newBrowser>) =>
  browser.post('sign-in/social', { provider: 'github', callbackURL: '/dashboard' });

/**
 * Comes back from GitHub with a code.
 *
 * @param jar - The browser's cookies.
 * @param state - The state the sign-in started with.
 * @returns The response.
 */
const comeBack = (jar: Pick<ReturnType<typeof cookieJar>, 'cookie'>, state: string) =>
  auth.handler(
    new Request(
      `${env.BETTER_AUTH_URL}/api/auth/callback/github?${new URLSearchParams({ code: 'adiutor-tests-code', state })}`,
      { headers: { cookie: jar.cookie() } },
    ),
  );

describe('signing in with GitHub from Settings', () => {
  it('is refused while it’s off, and works from the next request once it’s on', async () => {
    const userId = await createUser(db, 'jane@adiutor.test');
    const browser = newBrowser();
    expect((await start(browser)).status).toBe(404);

    await saveGitHub('first');
    const started = await start(browser);
    expect(started.status).toBe(200);
    const { url } = (await started.json()) as { url: string };
    const address = new URL(url);
    expect(address.origin).toBe('https://github.com');
    expect(address.searchParams.get('client_id')).toBe('first-client');

    // Changed while the user was at GitHub: the callback uses what's saved by then.
    await saveGitHub('second');
    const back = await comeBack(browser, address.searchParams.get('state') ?? '');

    expect(traded.map((body) => [body.get('client_id'), body.get('client_secret')])).toEqual([
      ['second-client', 'second-secret'],
    ]);
    expect(back.headers.get('location')).toBe('/dashboard');
    expect(await db.$count(session, eq(session.userId, userId))).toBe(1);
  });

  it('gives nobody a new account', async () => {
    await saveGitHub('first');
    githubEmail = 'stranger@adiutor.test';
    const browser = newBrowser();
    const { url } = (await (await start(browser)).json()) as { url: string };

    const back = await comeBack(browser, new URL(url).searchParams.get('state') ?? '');

    expect(back.headers.get('location')).toContain('error=');
    expect(await db.$count(user)).toBe(0);
    expect(await db.$count(session)).toBe(0);
  });

  it('takes no token from the browser', async () => {
    await createUser(db, 'jane@adiutor.test');
    await saveGitHub('first');

    const response = await newBrowser().post('sign-in/social', {
      provider: 'github',
      idToken: { token: 'adiutor-tests-token', accessToken: 'adiutor-tests-token' },
    });

    expect(response.ok).toBe(false);
    expect(await db.$count(session)).toBe(0);
  });

  it('stops a sign-in that was under way when it’s turned off', async () => {
    await createUser(db, 'jane@adiutor.test');
    await saveGitHub('first');
    const browser = newBrowser();
    const { url } = (await (await start(browser)).json()) as { url: string };

    await saveSettings(db, { 'sign_in.github': null });
    const back = await comeBack(browser, new URL(url).searchParams.get('state') ?? '');

    expect(back.headers.get('location')).toContain('error=');
    expect(traded).toEqual([]);
    expect(await db.$count(session)).toBe(0);
  });
});

describe('socialProvidersFor', () => {
  it('gives the providers to the open endpoints that use one, and asks nothing for the others', async () => {
    await saveGitHub('first');
    const given = await Promise.all(
      BROWSER_AUTH_PATHS.map(async (path) => [path, await socialProvidersFor(request(path))]),
    );

    expect(given.filter(([, providers]) => providers).map(([path]) => path)).toEqual([
      ...SOCIAL_PROVIDER_PATHS,
    ]);
    expect(await socialProvidersFor(request('/get-session'))).toBeUndefined();
  });
});
