/**
 * @file Integration tests for the test email through the mail server in use:
 * who gets it, how a failure is told, and how many can be sent.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createStaffSettings,
  setupTestContext,
  staffActor,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { RATE_LIMITS } from '../rate-limit';
import sendTestEmail from './try-in-use';

const { ctx, db, sent } = setupTestContext();

/** A server whose environment names the mail server. */
const FROM_ENVIRONMENT = { SMTP_URL: 'smtps://mailer:env-secret@smtp.adiutor.test:465' };

/** The staff Admin who asks. */
let admin: Actor;

beforeEach(async () => {
  await createStaffSettings(db);
  admin = await staffActor(db, 'platform_admin', 'jane@adiutor.test');
});

describe('sendTestEmail', () => {
  it('sends one email, to the staff Admin’s own address, naming the server', async () => {
    await staffActor(db, 'platform_admin', 'alex@adiutor.test');

    expect(await sendTestEmail(ctx, admin, FROM_ENVIRONMENT)).toEqual({ to: 'jane@adiutor.test' });

    expect(sent.map(({ to }) => to)).toEqual(['jane@adiutor.test']);
    expect(sent[0]?.text).toContain('through smtp.adiutor.test:465, its mail server');
    expect(sent[0]?.text).not.toContain('env-secret');
  });

  it('names only the kind of failure', async () => {
    const warn = vi.spyOn(console, 'warn').mockReturnValue();
    /** Fails as nodemailer does, with the server's own words. */
    const refuse = async () => {
      throw Object.assign(new Error('535 no such user mailer'), { code: 'EAUTH' });
    };

    await expect(
      sendTestEmail({ ...ctx, sendEmail: refuse }, admin, FROM_ENVIRONMENT),
    ).rejects.toMatchObject({ code: 'invalid', key: 'errors.email.check.loginRefused' });

    expect(JSON.stringify(warn.mock.calls)).not.toContain('mailer');
    warn.mockRestore();
  });

  it('is refused without a mail server, or with one that cannot be read', async () => {
    await expect(sendTestEmail(ctx, admin, {})).rejects.toMatchObject({ code: 'conflict' });
    await expect(sendTestEmail(ctx, admin, { SMTP_URL: 'not a url' })).rejects.toMatchObject({
      code: 'conflict',
    });
    expect(sent).toEqual([]);
  });

  it('limits how many a staff Admin sends', async () => {
    const { limit } = RATE_LIMITS.smtpTestsPerUser;
    await Array.from({ length: limit }).reduce<Promise<unknown>>(
      (before) => before.then(() => sendTestEmail(ctx, admin, FROM_ENVIRONMENT)),
      Promise.resolve(),
    );

    await expect(sendTestEmail(ctx, admin, FROM_ENVIRONMENT)).rejects.toMatchObject({
      code: 'rate_limited',
    });
    expect(sent).toHaveLength(limit);
  });
});
