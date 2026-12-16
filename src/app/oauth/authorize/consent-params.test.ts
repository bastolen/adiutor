/**
 * @file Tests for reading an app's authorization request from the consent
 * page's address and form, and building the address back (decision 0086).
 */
import { describe, expect, it } from 'vitest';

import { consentPath, paramFields, paramsFromForm, paramsFromQuery } from './consent-params';

describe('the consent page’s parameters', () => {
  it('reads the ones OAuth defines, and counts one given twice as missing', () => {
    const params = paramsFromQuery({
      response_type: 'code',
      client_id: 'app-id',
      redirect_uri: 'https://adiutor.dev/callback',
      state: ['one', 'two'],
      extra: 'ignored',
    });

    expect(params).toEqual({
      responseType: 'code',
      clientId: 'app-id',
      redirectUri: 'https://adiutor.dev/callback',
      scope: undefined,
      state: undefined,
      codeChallenge: undefined,
      codeChallengeMethod: undefined,
    });
  });

  it('reads the form’s hidden fields, an empty one as missing', () => {
    const form = new FormData();
    form.set('client_id', 'app-id');
    form.set('scope', '');

    expect(paramsFromForm(form)).toMatchObject({ clientId: 'app-id', scope: undefined });
  });

  it('builds the page’s address back, encoded', () => {
    const params = { clientId: 'app-id', state: 'a&b=c#d', redirectUri: 'https://adiutor.dev/cb' };

    expect(paramFields(params)).toEqual([
      ['client_id', 'app-id'],
      ['redirect_uri', 'https://adiutor.dev/cb'],
      ['state', 'a&b=c#d'],
    ]);
    expect(consentPath(params)).toBe(
      '/oauth/authorize?client_id=app-id&redirect_uri=https%3A%2F%2Fadiutor.dev%2Fcb&state=a%26b%3Dc%23d',
    );
  });
});
