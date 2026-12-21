/**
 * @file Unit tests for how each state of the server check stands.
 */
import { describe, expect, it } from 'vitest';

import { checkStatuses, type ServerChecks } from './checks';

/** A server with nothing to fix. */
const FINE: ServerChecks = {
  address: { state: 'secure', origin: 'https://adiutor.test' },
  jobs: { state: 'fine', lastTickAt: new Date() },
  ip: { state: 'address', address: '203.0.113.7' },
  mail: { state: 'fine', host: 'smtp.adiutor.test', from: 'no-reply@adiutor.test' },
  storage: { state: 'fine', view: { driver: 'local', dir: '/files' } },
  checkedAt: new Date(),
};

describe('checkStatuses', () => {
  it('finds nothing to fix on a server that has everything', () => {
    expect(new Set(Object.values(checkStatuses(FINE)))).toEqual(new Set(['fine']));
  });

  it('tells what to fix from what is only not there yet', () => {
    expect(
      checkStatuses({
        ...FINE,
        address: { state: 'insecure', origin: 'http://adiutor.test' },
        jobs: { state: 'waiting', lastTickAt: null },
        ip: { state: 'private', address: '10.0.0.5' },
        mail: { state: 'missing', host: '', from: '' },
        storage: { state: 'unreachable', view: { driver: 'local', dir: '/files' } },
      }),
    ).toEqual({
      address: 'attention',
      jobs: 'notSetUp',
      ip: 'attention',
      mail: 'notSetUp',
      storage: 'attention',
    });
  });
});
