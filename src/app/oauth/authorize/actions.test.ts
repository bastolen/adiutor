/**
 * @file Tests for allowing an app on the consent page (decision 0086): it
 * approves the request with the lifetime chosen and answers with the app's
 * address; a refusal stays on the page with its message, and one for lack of
 * a recent confirmation goes to the step-up page, which comes back to the
 * same request.
 */
import { redirect } from 'next/navigation';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import confirmChangeUrl from '@/lib/sign-in/confirm-url';
import { getActor } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import { approveApp } from '@/server/oauth';

import form from '../../../../tests/ui/form';
import { allowAppAction } from './actions';

vi.mock('next/navigation', () => ({
  redirect: vi.fn(() => {
    throw new Error('NEXT_REDIRECT');
  }),
}));
vi.mock('@/server/app-context', () => ({ default: { name: 'app context' } }));
vi.mock('@/server/authz', () => ({ getActor: vi.fn() }));
vi.mock('@/server/oauth', () => ({ approveApp: vi.fn() }));

/** The signed-in person. */
const ACTOR = { id: 'person-id' };

/** The request's hidden fields. */
const REQUEST = {
  response_type: 'code',
  client_id: 'app-id',
  redirect_uri: 'https://adiutor.dev/callback',
  code_challenge: 'challenge',
  code_challenge_method: 'S256',
};

beforeEach(() => {
  vi.mocked(redirect).mockClear();
  vi.mocked(approveApp).mockReset();
  vi.mocked(getActor).mockResolvedValue(ACTOR as never);
});

describe('allowAppAction', () => {
  it('approves the request for the lifetime chosen and answers with the app’s address', async () => {
    vi.mocked(approveApp).mockResolvedValue({ url: 'https://adiutor.dev/callback?code=x' });

    const result = await allowAppAction(null, form({ ...REQUEST, lifetime: '30' }));

    expect(result).toEqual({ ok: true, data: { url: 'https://adiutor.dev/callback?code=x' } });
    expect(approveApp).toHaveBeenCalledExactlyOnceWith(
      { name: 'app context' },
      ACTOR,
      {
        responseType: 'code',
        clientId: 'app-id',
        redirectUri: 'https://adiutor.dev/callback',
        scope: undefined,
        state: undefined,
        codeChallenge: 'challenge',
        codeChallengeMethod: 'S256',
      },
      '30',
    );
  });

  it('shows a refusal on the page', async () => {
    vi.mocked(approveApp).mockRejectedValue(
      new ServiceError('invalid', 'errors.oauth.tooManyConnections', { count: 25 }),
    );

    const result = await allowAppAction(null, form({ ...REQUEST, lifetime: '90' }));

    expect(result).toMatchObject({ ok: false });
    expect(redirect).not.toHaveBeenCalled();
  });

  it('sends the person to confirm first, back to the same request', async () => {
    vi.mocked(approveApp).mockRejectedValue(
      new ServiceError('confirmation_required', 'errors.oauth.confirmationRequired'),
    );

    await expect(allowAppAction(null, form({ ...REQUEST, lifetime: '90' }))).rejects.toThrow(
      'NEXT_REDIRECT',
    );

    expect(redirect).toHaveBeenCalledExactlyOnceWith(
      confirmChangeUrl(
        '/oauth/authorize?response_type=code&client_id=app-id&redirect_uri=https%3A%2F%2Fadiutor.dev%2Fcallback&code_challenge=challenge&code_challenge_method=S256',
      ),
    );
  });
});
