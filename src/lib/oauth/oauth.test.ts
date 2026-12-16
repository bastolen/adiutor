/**
 * @file Unit tests for the rules of OAuth for registered apps that the
 * forms and the server share (decision 0086): which redirect addresses an
 * app may register, which an authorization request may name, how the
 * `scope` parameter is read, and when a connection ends.
 */
import { describe, expect, it } from 'vitest';

import {
  connectionEnd,
  isConnectionLifetime,
  matchesAnyRedirectUri,
  parseScopeParam,
  redirectUriMatches,
  redirectUriProblem,
  scopeParam,
  scopesWithin,
} from '.';

describe('redirectUriProblem', () => {
  it('takes https, and http only on a loopback address', () => {
    expect(redirectUriProblem('https://adiutor.dev/callback', 'confidential')).toBeNull();
    expect(redirectUriProblem('http://127.0.0.1/callback', 'public')).toBeNull();
    expect(redirectUriProblem('http://[::1]:8080/callback', 'public')).toBeNull();
    expect(redirectUriProblem('http://adiutor.dev/callback', 'confidential')).toBe('insecure');
    expect(redirectUriProblem('http://localhost/callback', 'public')).toBe('insecure');
  });

  it('refuses a fragment, a name or password, and what is not a whole address', () => {
    expect(redirectUriProblem('https://adiutor.dev/callback#top', 'confidential')).toBe('fragment');
    expect(redirectUriProblem('https://pat:secret@adiutor.dev/callback', 'confidential')).toBe(
      'credentials',
    );
    expect(redirectUriProblem('/callback', 'confidential')).toBe('invalid');
    expect(redirectUriProblem('adiutor.dev', 'confidential')).toBe('invalid');
  });

  it('lets only an app on a device use a scheme of its own, with a dot', () => {
    expect(redirectUriProblem('dev.adiutor.sync:/callback', 'public')).toBeNull();
    expect(redirectUriProblem('dev.adiutor.sync:/callback', 'confidential')).toBe('scheme');
    expect(redirectUriProblem('adiutor:/callback', 'public')).toBe('scheme');
    // eslint-disable-next-line no-script-url -- the address an app must never register
    expect(redirectUriProblem('javascript:alert(1)', 'public')).toBe('scheme');
    expect(redirectUriProblem('data:text/html,hi', 'public')).toBe('scheme');
  });
});

describe('redirectUriMatches', () => {
  it('wants the very address registered', () => {
    expect(redirectUriMatches('https://adiutor.dev/callback', 'https://adiutor.dev/callback')).toBe(
      true,
    );
    expect(
      redirectUriMatches('https://adiutor.dev/callback', 'https://adiutor.dev/callback/'),
    ).toBe(false);
    expect(
      redirectUriMatches('https://adiutor.dev/callback', 'https://adiutor.dev/callback?next=x'),
    ).toBe(false);
    expect(redirectUriMatches('https://adiutor.dev/callback', 'https://ADIUTOR.dev/callback')).toBe(
      false,
    );
  });

  it('lets a loopback address take any port, nothing else', () => {
    expect(redirectUriMatches('http://127.0.0.1/callback', 'http://127.0.0.1:51234/callback')).toBe(
      true,
    );
    expect(redirectUriMatches('http://[::1]:80/callback', 'http://[::1]:9000/callback')).toBe(true);
    expect(redirectUriMatches('http://127.0.0.1/callback', 'http://127.0.0.1:5000/other')).toBe(
      false,
    );
    expect(redirectUriMatches('http://127.0.0.1/callback', 'http://[::1]:5000/callback')).toBe(
      false,
    );
    expect(
      redirectUriMatches('http://127.0.0.1/callback', 'http://127.0.0.1:5000/callback#x'),
    ).toBe(false);
    expect(
      redirectUriMatches('https://adiutor.dev/callback', 'https://adiutor.dev:8443/callback'),
    ).toBe(false);
  });

  it('matches any of an app’s addresses', () => {
    const registered = ['https://adiutor.dev/a', 'https://adiutor.dev/b'];

    expect(matchesAnyRedirectUri(registered, 'https://adiutor.dev/b')).toBe(true);
    expect(matchesAnyRedirectUri(registered, 'https://adiutor.dev/c')).toBe(false);
  });
});

describe('parseScopeParam', () => {
  it('reads the scopes in order, reading only without any', () => {
    expect(parseScopeParam(undefined)).toEqual(['read']);
    expect(parseScopeParam('  ')).toEqual(['read']);
    expect(parseScopeParam('write read')).toEqual(['read', 'write']);
    expect(parseScopeParam('read  read')).toEqual(['read']);
  });

  it('refuses a scope it does not know', () => {
    expect(parseScopeParam('read admin')).toBeNull();
    expect(parseScopeParam('openid')).toBeNull();
  });

  it('writes scopes back, and checks them against what is allowed', () => {
    expect(scopeParam(['read', 'write'])).toBe('read write');
    expect(scopesWithin(['read'], ['read', 'write'])).toBe(true);
    expect(scopesWithin(['read', 'write'], ['read'])).toBe(false);
  });
});

describe('connectionEnd', () => {
  it('ends after the days chosen, or never', () => {
    const now = new Date('2026-12-16T12:00:00Z');

    expect(connectionEnd('30', now)).toEqual(new Date('2027-01-15T12:00:00Z'));
    expect(connectionEnd('none', now)).toBeNull();
    expect(isConnectionLifetime('365')).toBe(true);
    expect(isConnectionLifetime('7')).toBe(false);
  });
});
