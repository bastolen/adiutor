/**
 * @file Unit tests for which IP addresses are on a private network.
 */
import { describe, expect, it } from 'vitest';

import { isPrivateAddress } from './private-networks';

describe('isPrivateAddress', () => {
  it.each([
    '10.1.2.3',
    '100.64.0.1',
    '127.0.0.1',
    '169.254.169.254',
    '172.17.0.1',
    '192.168.1.20',
    '::1',
    // Loopback as a visitor's address is kept: without its second half.
    '0000:0000:0000:0000:0000:0000:0000:0000',
    'fd00:ec2::254',
    'fe80::1',
  ])('knows %s as private', (address) => {
    expect(isPrivateAddress(address)).toBe(true);
  });

  it.each(['203.0.113.7', '172.32.0.1', '11.0.0.1', '2001:db8:1:2::', 'adiutor.test', ''])(
    'takes %j for no private address',
    (address) => {
      expect(isPrivateAddress(address)).toBe(false);
    },
  );
});
