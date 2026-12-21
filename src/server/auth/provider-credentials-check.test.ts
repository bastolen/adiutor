/**
 * @file Tests for asking GitHub and Google whether a client ID and secret
 * are right: what's sent, and what each answer means.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  checkProviderCredentials,
  ProviderCheckError,
  providerCheckFailureOf,
} from './provider-credentials-check';

/** Credentials to check. */
const CREDENTIALS = { clientId: 'adiutor-tests-client', clientSecret: 'adiutor-tests-secret' };

/** Where the provider sends people back to. */
const CALLBACK = 'https://adiutor.test/api/auth/callback/github';

afterEach(() => {
  vi.restoreAllMocks();
});

/**
 * Has the provider answer.
 *
 * @param answer - Its answer.
 * @returns The spy on `fetch`.
 */
const answerWith = (answer: Response) =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(answer);

describe('checkProviderCredentials', () => {
  it('trades in a made-up code at the provider only, with a time limit', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const fetchSpy = answerWith(Response.json({ error: 'bad_verification_code' }));

    await checkProviderCredentials('github', CREDENTIALS, CALLBACK);

    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(url).toBe('https://github.com/login/oauth/access_token');
    expect(init).toMatchObject({ method: 'POST', redirect: 'error' });
    expect(Object.fromEntries(init?.body as URLSearchParams)).toMatchObject({
      client_id: 'adiutor-tests-client',
      client_secret: 'adiutor-tests-secret',
      redirect_uri: CALLBACK,
      grant_type: 'authorization_code',
    });
    expect(timeout).toHaveBeenCalledOnce();
  });

  it.each([
    ['github', 200, 'bad_verification_code'],
    ['google', 400, 'invalid_grant'],
  ] as const)('accepts them when %s only refuses the code', async (provider, status, error) => {
    answerWith(Response.json({ error }, { status }));

    await expect(checkProviderCredentials(provider, CREDENTIALS, CALLBACK)).resolves.toBe(
      undefined,
    );
  });

  it.each([
    ['github', 200, { error: 'incorrect_client_credentials' }, 'refused'],
    ['github', 404, { error: 'Not Found' }, 'refused'],
    ['google', 401, { error: 'invalid_client' }, 'refused'],
    ['github', 200, { error: 'redirect_uri_mismatch' }, 'callback'],
    ['google', 400, { error: 'redirect_uri_mismatch' }, 'callback'],
    ['google', 503, {}, 'unreachable'],
    ['github', 429, {}, 'unreachable'],
    // Never taken as right: not another provider's error, an error it doesn't know or a token.
    ['github', 200, { error: 'invalid_grant' }, 'unexpected'],
    ['google', 400, { error: 'invalid_request' }, 'unexpected'],
    ['github', 200, { access_token: 'adiutor-tests-token' }, 'unexpected'],
    ['github', 200, { error: ['bad_verification_code'] }, 'unexpected'],
  ] as const)('%s answering %i %j is %s', async (provider, status, body, failure) => {
    answerWith(Response.json(body, { status }));

    await expect(checkProviderCredentials(provider, CREDENTIALS, CALLBACK)).rejects.toMatchObject({
      failure,
    });
  });

  it('is unexpected when the answer isn’t JSON', async () => {
    answerWith(new Response('<html></html>'));

    await expect(checkProviderCredentials('github', CREDENTIALS, CALLBACK)).rejects.toMatchObject({
      failure: 'unexpected',
    });
  });

  it('is unreachable when there’s no answer, without saying what went wrong', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('adiutor-tests-secret'));

    const error: unknown = await checkProviderCredentials('github', CREDENTIALS, CALLBACK).catch(
      (thrown: unknown) => thrown,
    );

    expect(providerCheckFailureOf(error)).toBe('unreachable');
    expect(String(error)).not.toContain('adiutor-tests-secret');
    expect((error as Error).cause).toBeUndefined();
  });
});

describe('providerCheckFailureOf', () => {
  it('knows only the check’s own errors', () => {
    expect(providerCheckFailureOf(new ProviderCheckError('refused'))).toBe('refused');
    expect(providerCheckFailureOf(new Error('refused'))).toBeNull();
  });
});
