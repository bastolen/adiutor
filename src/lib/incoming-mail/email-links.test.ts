/**
 * @file Tests for finding the email's own sign-in and answer links in an
 * emailed reply, also when a link checker rewrote them.
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest';

import { holdsEmailLinks } from './email-links';

describe('holdsEmailLinks', () => {
  it('finds the link that signs the reader in, and the Approve and Deny links', () => {
    expect(
      holdsEmailLinks(
        'AD-142 https://adiutor.test/api/auth/request-link/sign-in?token=abc',
        'adiutor.test',
      ),
    ).toBe(true);
    expect(
      holdsEmailLinks('Approve: https://Adiutor.test/answer/abc/approve', 'adiutor.test'),
    ).toBe(true);
    expect(holdsEmailLinks('Review the mail: https://adiutor.test/mail/abc', 'adiutor.test')).toBe(
      true,
    );
  });

  it('finds them inside a link a mail app wrapped and encoded', () => {
    expect(
      holdsEmailLinks(
        'https://safelinks.adiutor.test/?url=https%3A%2F%2Fadiutor.test%2Fapi%2Fauth%2Frequest-link%2Fsign-in%3Ftoken%3Dabc',
        'adiutor.test',
      ),
    ).toBe(true);
  });

  it('finds them as Proofpoint’s older link checker rewrites them', () => {
    expect(
      holdsEmailLinks(
        'https://urldefense.proofpoint.com/v2/url?u=https-3A__adiutor.test_api_auth_request-2Dlink_sign-2Din-3Ftoken-3Dabc&d=DwMFaQ',
        'adiutor.test',
      ),
    ).toBe(true);
    expect(
      holdsEmailLinks(
        'https://urldefense.proofpoint.com/v2/url?u=https-3A__adiutor.test_answer_abc_approve&d=DwMFaQ',
        'adiutor.test',
      ),
    ).toBe(true);
  });

  it('leaves the request’s page and other hosts alone', () => {
    expect(holdsEmailLinks('See https://adiutor.test/requests/142', 'adiutor.test')).toBe(false);
    expect(holdsEmailLinks('https://other.test/answer/abc/approve', 'adiutor.test')).toBe(false);
    expect(holdsEmailLinks('My answer/question', 'adiutor.test')).toBe(false);
  });
});
