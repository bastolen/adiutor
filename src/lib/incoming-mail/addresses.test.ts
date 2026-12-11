/**
 * @file Tests for reply addresses: the token after a plus in the saved
 * reply address's local part.
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest';

import { REPLY_TOKEN_PATTERN, replyAddressFor } from './addresses';

describe('replyAddressFor', () => {
  it('puts the token after a plus in the local part', () => {
    expect(replyAddressFor('support@adiutor.test', '0123456789abcdef0123456789abcdef')).toBe(
      'support+0123456789abcdef0123456789abcdef@adiutor.test',
    );
  });

  it('keeps a local part that has a plus already, putting the token after the last one', () => {
    expect(replyAddressFor('help+desk@adiutor.test', 'ab')).toBe('help+desk+ab@adiutor.test');
  });
});

describe('REPLY_TOKEN_PATTERN', () => {
  it('takes 32 lowercase hex characters only', () => {
    expect(REPLY_TOKEN_PATTERN.test('0123456789abcdef0123456789abcdef')).toBe(true);
    expect(REPLY_TOKEN_PATTERN.test('0123456789ABCDEF0123456789ABCDEF')).toBe(false);
    expect(REPLY_TOKEN_PATTERN.test('0123456789abcdef')).toBe(false);
    expect(REPLY_TOKEN_PATTERN.test('0123456789abcdef0123456789abcdefg')).toBe(false);
  });
});
