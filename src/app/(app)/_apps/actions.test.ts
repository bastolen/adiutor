/**
 * @file Tests for the Apps card's actions (decision 0086): adding an app
 * sends its fields and answers with the client ID and the secret shown once;
 * a change that needs the staff Admin's recent second step goes to the
 * step-up page and back to the app's page; removing goes to the list, which
 * says so.
 */
import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import confirmChangeUrl from '@/lib/sign-in/confirm-url';
import { getActor } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import { addApp, editApp, removeApp, renewAppSecret } from '@/server/oauth';

import form from '../../../../tests/ui/form';
import { addAppAction, editAppAction, removeAppAction, renewAppSecretAction } from './actions';

vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: vi.fn(() => {
    throw new Error('NEXT_REDIRECT');
  }),
}));
vi.mock('@/server/app-context', () => ({ default: { name: 'app context' } }));
vi.mock('@/server/authz', () => ({ getActor: vi.fn() }));
vi.mock('@/server/oauth', () => ({
  addApp: vi.fn(),
  editApp: vi.fn(),
  removeApp: vi.fn(),
  renewAppSecret: vi.fn(),
}));

/** The signed-in staff Admin. */
const ACTOR = { id: 'admin-id' };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getActor).mockResolvedValue(ACTOR as never);
});

describe('addAppAction', () => {
  it('adds the app from its fields and answers with its client ID and secret', async () => {
    vi.mocked(addApp).mockResolvedValue({ app: { id: 'app-id' }, secret: 'ads_secret' } as never);

    const result = await addAppAction(
      null,
      form({
        name: 'Adiutor Tests Sync',
        audience: 'staff',
        kind: 'confidential',
        access: 'write',
        redirectUris: 'https://adiutor.test/callback\r\nhttp://127.0.0.1/callback',
      }),
    );

    expect(result).toMatchObject({ ok: true, data: { clientId: 'app-id', secret: 'ads_secret' } });
    expect(addApp).toHaveBeenCalledExactlyOnceWith(
      { name: 'app context' },
      ACTOR,
      {
        name: 'Adiutor Tests Sync',
        audience: 'staff',
        kind: 'confidential',
        scopes: ['read', 'write'],
        redirectUris: ['https://adiutor.test/callback', 'http://127.0.0.1/callback'],
      },
      null,
    );
    expect(refresh).toHaveBeenCalled();
  });
});

describe('editAppAction', () => {
  it('sends the staff Admin to confirm first, back to the app’s page', async () => {
    vi.mocked(editApp).mockRejectedValue(
      new ServiceError('confirmation_required', 'errors.oauth.appConfirmationRequired'),
    );

    await expect(
      editAppAction(
        null,
        form({
          app: 'app-id',
          name: 'Sync',
          audience: 'everyone',
          access: 'read',
          redirectUris: 'https://adiutor.test/cb',
        }),
      ),
    ).rejects.toThrow('NEXT_REDIRECT');

    expect(editApp).toHaveBeenCalledWith(
      { name: 'app context' },
      ACTOR,
      'app-id',
      {
        name: 'Sync',
        audience: 'everyone',
        scopes: ['read'],
        redirectUris: ['https://adiutor.test/cb'],
      },
      null,
    );
    expect(redirect).toHaveBeenCalledExactlyOnceWith(
      confirmChangeUrl('/admin/settings/apps/app-id'),
    );
  });
});

describe('renewAppSecretAction', () => {
  it('sends a company’s Admin to confirm first, back to the app’s page there', async () => {
    vi.mocked(renewAppSecret).mockRejectedValue(
      new ServiceError('confirmation_required', 'errors.oauth.appConfirmationRequired'),
    );

    await expect(
      renewAppSecretAction(null, form({ company: 'adiutor-tests', app: 'app-id' })),
    ).rejects.toThrow('NEXT_REDIRECT');

    expect(renewAppSecret).toHaveBeenCalledWith(
      { name: 'app context' },
      ACTOR,
      'app-id',
      'adiutor-tests',
    );
    expect(redirect).toHaveBeenCalledExactlyOnceWith(
      confirmChangeUrl('/companies/adiutor-tests/apps/app-id'),
    );
  });
});

describe('removeAppAction', () => {
  it('removes the app and goes to the list, which says so', async () => {
    vi.mocked(removeApp).mockResolvedValue({ disconnected: 2 });

    await expect(removeAppAction(null, form({ app: 'app-id' }))).rejects.toThrow('NEXT_REDIRECT');

    expect(removeApp).toHaveBeenCalledWith({ name: 'app context' }, ACTOR, 'app-id', null);
    expect(redirect).toHaveBeenCalledExactlyOnceWith(
      '/admin/settings/integrations?appRemoved=1#oauth-apps',
    );
  });

  it('removes a company’s app and goes to the company’s list', async () => {
    vi.mocked(removeApp).mockResolvedValue({ disconnected: 0 });

    await expect(
      removeAppAction(null, form({ company: 'adiutor-tests', app: 'app-id' })),
    ).rejects.toThrow('NEXT_REDIRECT');

    expect(removeApp).toHaveBeenCalledWith(
      { name: 'app context' },
      ACTOR,
      'app-id',
      'adiutor-tests',
    );
    expect(redirect).toHaveBeenCalledExactlyOnceWith(
      '/companies/adiutor-tests/apps?appRemoved=1#company-apps',
    );
  });

  it('stays on the page with a refusal', async () => {
    vi.mocked(removeApp).mockRejectedValue(new ServiceError('not_found', 'errors.notFound'));

    expect(await removeAppAction(null, form({ app: 'app-id' }))).toMatchObject({ ok: false });
    expect(redirect).not.toHaveBeenCalled();
  });
});
