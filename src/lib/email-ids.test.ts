/**
 * @file Tests for the IDs that tie emails together: a fresh `Message-ID`
 * per email, one thread per request, and the ID of an email with a reply
 * address, all on the app's host.
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest';

import { newMessageId, replyMessageId, requestThreadId } from './email-ids';

describe('newMessageId', () => {
  it('makes a different ID on the app’s host for every email', () => {
    const first = newMessageId('https://adiutor.test');
    const second = newMessageId('https://adiutor.test');

    expect(first).toMatch(/^<[0-9a-f-]{36}@adiutor\.test>$/);
    expect(second).not.toBe(first);
  });
});

describe('requestThreadId', () => {
  it('gives every email about a request the same thread, on the app’s host without its port', () => {
    const requestId = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

    expect(requestThreadId(requestId, 'http://localhost:3100')).toBe(
      `<request.${requestId}@localhost>`,
    );
    expect(requestThreadId(requestId, 'https://adiutor.test/')).toBe(
      requestThreadId(requestId, 'https://adiutor.test'),
    );
  });
});

describe('replyMessageId', () => {
  it('names the reply address’s token on the app’s host', () => {
    expect(replyMessageId('0123456789abcdef0123456789abcdef', 'https://adiutor.test')).toBe(
      '<reply.0123456789abcdef0123456789abcdef@adiutor.test>',
    );
  });
});
