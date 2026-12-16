/**
 * @file The secrets of OAuth for registered apps (decision 0086): client
 * secrets, authorization codes and refresh tokens, each 32 random bytes in
 * base64url, kept only as a SHA-256 hash (they're random, so a slow hash adds
 * nothing), and PKCE's S256 check (RFC 7636).
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import { OAUTH_CLIENT_SECRET_PREFIX, OAUTH_REFRESH_TOKEN_PREFIX } from '@/lib/oauth';

/** A PKCE code verifier: 43 to 128 unreserved characters (RFC 7636 §4.1). */
const VERIFIER = /^[A-Za-z0-9\-._~]{43,128}$/;

/** An S256 code challenge: the verifier's SHA-256 hash in base64url, 43 characters. */
const CHALLENGE = /^[A-Za-z0-9\-_]{43}$/;

/** The longest secret, code or token looked up: ours are at most 47 characters. */
const MAX_SECRET_LENGTH = 100;

/**
 * The hash a secret, code or token is kept and looked up by.
 *
 * @param value - It, as sent.
 * @returns Its SHA-256 hash, in hex.
 */
export function hashOAuthSecret(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/**
 * Whether a value could be a secret, code or token of ours, before it's hashed.
 *
 * @param value - The value sent.
 * @param prefix - The prefix it must have, if any.
 * @returns Whether it's worth looking up.
 */
export function looksLikeSecret(value: string, prefix = ''): boolean {
  return (
    value.length > prefix.length && value.length <= MAX_SECRET_LENGTH && value.startsWith(prefix)
  );
}

/**
 * Makes a client secret.
 *
 * @returns The secret, shown to the staff Admin once.
 */
export function newClientSecret(): string {
  return `${OAUTH_CLIENT_SECRET_PREFIX}${randomBytes(32).toString('base64url')}`;
}

/**
 * Makes a refresh token.
 *
 * @returns The token, given to the app once.
 */
export function newRefreshToken(): string {
  return `${OAUTH_REFRESH_TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
}

/**
 * Makes an authorization code.
 *
 * @returns The code, sent to the app's redirect address once.
 */
export function newAuthorizationCode(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * Whether two hashes in hex are the same, in a time that doesn't tell how
 * much of them is.
 *
 * @param a - One hash.
 * @param b - The other.
 * @returns Whether they're equal.
 */
export function sameHash(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Whether a value is an S256 code challenge.
 *
 * @param value - The `code_challenge` sent.
 * @returns Whether it is one.
 */
export function isCodeChallenge(value: string): boolean {
  return CHALLENGE.test(value);
}

/**
 * Whether a code verifier answers a challenge (S256: its SHA-256 hash in
 * base64url, RFC 7636 §4.6).
 *
 * @param verifier - The `code_verifier` sent with the code.
 * @param challenge - The `code_challenge` the code was given for.
 * @returns Whether it does.
 */
export function verifierAnswers(verifier: string, challenge: string): boolean {
  if (!VERIFIER.test(verifier)) {
    return false;
  }
  const answer = Buffer.from(createHash('sha256').update(verifier, 'ascii').digest('base64url'));
  const expected = Buffer.from(challenge);
  return answer.length === expected.length && timingSafeEqual(answer, expected);
}
