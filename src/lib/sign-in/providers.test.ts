/**
 * @file Tests for the sign-in providers' credentials from the server's
 * environment: a provider counts only with both of its values, and a
 * Microsoft directory lets in only its own accounts.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Reads the credentials from an environment.
 *
 * @param env - Its variables.
 * @returns Each provider's credentials.
 */
async function read(env: Record<string, string>) {
  vi.resetModules();
  vi.doMock('../env', () => ({ env }));
  return (await import('./providers')).environmentCredentials;
}

afterEach(() => {
  vi.doUnmock('../env');
});

describe('environmentCredentials', () => {
  const MICROSOFT = { MICROSOFT_CLIENT_ID: 'client', MICROSOFT_CLIENT_SECRET: 'secret' };
  const DIRECTORY = '00000000-aaaa-4bbb-8ccc-000000000001';

  it('needs a provider’s ID and secret both', async () => {
    expect(await read({ GITHUB_CLIENT_ID: 'client', GOOGLE_CLIENT_SECRET: 'secret' })).toEqual({
      github: null,
      google: null,
      microsoft: null,
    });
    expect((await read({ MICROSOFT_TENANT_ID: DIRECTORY })).microsoft).toBeNull();
  });

  it('lets any Microsoft account in without a directory', async () => {
    expect((await read(MICROSOFT)).microsoft).toEqual({
      clientId: 'client',
      clientSecret: 'secret',
    });
  });

  it('lets only a directory’s own accounts in with one', async () => {
    expect((await read({ ...MICROSOFT, MICROSOFT_TENANT_ID: DIRECTORY })).microsoft).toEqual({
      clientId: 'client',
      clientSecret: 'secret',
      directory: { id: DIRECTORY, only: true },
    });
  });
});
