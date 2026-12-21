/**
 * @file Tests for whether nobody gets an email yet.
 */
import { describe, expect, it } from 'vitest';

import { isMailServerMissing, type SmtpSettings } from './settings';

/** Production without a mail server. */
const NONE: SmtpSettings = {
  server: { source: 'settings', view: null },
  environmentSender: null,
  senderInUse: 'Adiutor <no-reply@adiutor.test>',
  production: true,
};

describe('isMailServerMissing', () => {
  it('is so in production without a mail server', () => {
    expect(isMailServerMissing(NONE)).toBe(true);
  });

  it('isn’t while the environment names one, even one that can’t be read', () => {
    expect(isMailServerMissing({ ...NONE, server: { source: 'environment', view: null } })).toBe(
      false,
    );
  });

  it('isn’t in development, where emails are printed', () => {
    expect(isMailServerMissing({ ...NONE, production: false })).toBe(false);
  });
});
