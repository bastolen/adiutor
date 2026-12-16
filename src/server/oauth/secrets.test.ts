/**
 * @file Unit tests for the secrets of OAuth for registered apps (decision
 * 0086): their form, and PKCE's S256 check of a verifier against its
 * challenge (RFC 7636).
 */
import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  isCodeChallenge,
  looksLikeSecret,
  newAuthorizationCode,
  newClientSecret,
  newRefreshToken,
  verifierAnswers,
} from './secrets';

/** A verifier, as an app makes one: 32 random bytes in base64url. */
const VERIFIER = 'dBjftJeZ4CVP-mJ92K27uhbUJU1p1r_wW1gFWFOEjXk';

/** Its challenge: the SHA-256 hash of its ASCII, in base64url. */
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');

describe('verifierAnswers', () => {
  it('takes the verifier of a challenge', () => {
    expect(verifierAnswers(VERIFIER, CHALLENGE)).toBe(true);
  });

  it('refuses another verifier, and one too short, too long or with other characters', () => {
    expect(verifierAnswers(`${VERIFIER.slice(0, -1)}A`, CHALLENGE)).toBe(false);
    expect(verifierAnswers('a'.repeat(42), CHALLENGE)).toBe(false);
    expect(verifierAnswers('a'.repeat(129), CHALLENGE)).toBe(false);
    expect(verifierAnswers(`${VERIFIER.slice(0, -1)}+`, CHALLENGE)).toBe(false);
    // The challenge itself, sent as the verifier (`plain`), never counts.
    expect(verifierAnswers(CHALLENGE, CHALLENGE)).toBe(false);
  });
});

describe('the secrets', () => {
  it('are random, with their prefix', () => {
    expect(newClientSecret()).toMatch(/^ads_[\w-]{43}$/);
    expect(newRefreshToken()).toMatch(/^adr_[\w-]{43}$/);
    expect(newAuthorizationCode()).toMatch(/^[\w-]{43}$/);
    expect(newRefreshToken()).not.toBe(newRefreshToken());
  });

  it('are looked up only when they could be ours', () => {
    expect(looksLikeSecret(newRefreshToken(), 'adr_')).toBe(true);
    expect(looksLikeSecret('adr_', 'adr_')).toBe(false);
    expect(looksLikeSecret('ads_x', 'adr_')).toBe(false);
    expect(looksLikeSecret(`adr_${'a'.repeat(200)}`, 'adr_')).toBe(false);
  });

  it('take a challenge only of SHA-256’s length in base64url', () => {
    expect(isCodeChallenge(CHALLENGE)).toBe(true);
    expect(isCodeChallenge(CHALLENGE.slice(1))).toBe(false);
    expect(isCodeChallenge(`${CHALLENGE.slice(1)}=`)).toBe(false);
  });
});
