/**
 * @file Integration tests for the Incoming mail card of Settings: what it
 * shows, saving a mailbox (tried with a login first, the password encrypted
 * and kept only for its server, refused while the environment chooses, with
 * a confirmation, a limit and an audit event), turning replies by email off,
 * telling every staff Admin of both, and the reply address in use.
 */
import { eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { queuedJob, requestReplyAddress, setting } from '@/db/schema';
import { defined } from '@/lib/defined';
import type { ImapConfig } from '@/lib/incoming-mail';

import {
  auditEvents,
  createStaffSettings,
  fillRateLimitBucket,
  queuedJobKinds,
  sendQueuedEmails,
  setupTestContext,
  staffActor,
  storeRequest,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { ServiceError } from '../errors';
import { RATE_LIMITS } from '../rate-limit';
import { createReplyAddress } from '../requests';
import { openSecret } from '../sealed-secrets';
import { readSettings, writeSettings } from '../settings';
import {
  activeReplyAddress,
  getIncomingMailSettings,
  removeIncomingMailSettings,
  saveIncomingMailSettings,
} from './settings';

const { ctx, db, sent } = setupTestContext();

/** An environment that chooses nothing, so Settings decides. */
const SETTINGS_DECIDE = {};

/** The mailbox form, as a browser sends it. */
const FORM = {
  host: 'imap.adiutor.test',
  port: '993',
  security: 'tls',
  username: 'replies@adiutor.test',
  password: 'secret-password',
  replyAddress: 'Support@Adiutor.test',
};

/** A staff Admin without a second step, so nothing needs a recent confirmation. */
let admin: Actor;

/** The mailboxes each test's fake test login was given. */
let tried: ImapConfig[];

/** Mailboxes the fake test login fails for, by host, with the error it throws. */
let failing: Map<string, Error>;

/**
 * A fake test login: keeps what it was given, and fails for the hosts in {@link failing}.
 *
 * @param config - The mailbox.
 */
async function tryMailbox(config: ImapConfig): Promise<void> {
  const failure = failing.get(config.host);
  if (failure) {
    throw failure;
  }
  tried.push(config);
}

beforeEach(async () => {
  await createStaffSettings(db);
  admin = await staffActor(db, 'platform_admin', 'jane@adiutor.test');
  tried = [];
  failing = new Map();
});

/**
 * The mailbox as Settings keeps it.
 *
 * @returns Its stored value.
 */
async function storedImap(): Promise<ImapConfig | null> {
  const [row] = await db.select().from(setting).where(eq(setting.key, 'email.imap'));
  return (row?.value as ImapConfig | undefined) ?? null;
}

/**
 * The service error a call fails with.
 *
 * @param work - The call.
 * @returns The error.
 */
async function refusal(work: () => Promise<unknown>): Promise<ServiceError> {
  const error = await work().then(
    () => null,
    (thrown: unknown) => thrown,
  );
  if (!(error instanceof ServiceError)) {
    throw new Error(`Expected a service error, got ${String(error)}.`);
  }
  return error;
}

describe('saveIncomingMailSettings', () => {
  it('tries the mailbox with a login, then saves it with its password encrypted', async () => {
    await saveIncomingMailSettings(ctx, admin, FORM, SETTINGS_DECIDE, tryMailbox);

    expect(tried).toEqual([
      {
        host: 'imap.adiutor.test',
        port: 993,
        security: 'tls',
        username: 'replies@adiutor.test',
        password: 'secret-password',
        replyAddress: 'support@adiutor.test',
      },
    ]);
    const stored = await storedImap();
    expect(stored).toMatchObject({
      host: 'imap.adiutor.test',
      replyAddress: 'support@adiutor.test',
    });
    expect(stored?.password).not.toBe('secret-password');
    expect(await openSecret(stored?.password ?? '')).toBe('secret-password');
    expect(JSON.stringify(stored)).not.toContain('secret-password');
  });

  it('records the change in the audit log with the reply address, without the username or password', async () => {
    await saveIncomingMailSettings(ctx, admin, FORM, SETTINGS_DECIDE, tryMailbox);

    const [event] = await auditEvents(db, { action: 'incoming_mail_changed' });
    expect(event).toMatchObject({
      actorUserId: admin.id,
      details: {
        staff: true,
        mailbox: 'imap.adiutor.test:993',
        replyAddress: 'support@adiutor.test',
        replyAddressChanged: false,
      },
    });
    expect(JSON.stringify(event)).not.toMatch(/secret-password|replies@/i);
  });

  it('names a change of only the reply address, in the audit log and to every staff Admin', async () => {
    await saveIncomingMailSettings(ctx, admin, FORM, SETTINGS_DECIDE, tryMailbox);
    // The same mailbox, so its password is kept; only where replies go changes.
    await saveIncomingMailSettings(
      ctx,
      admin,
      { ...FORM, password: '', replyAddress: 'elsewhere@adiutor.test' },
      SETTINGS_DECIDE,
      tryMailbox,
    );

    const events = await auditEvents(db, {
      action: 'incoming_mail_changed',
      fields: ['id', 'details'],
    });
    const changed = events.find(({ details }) => details?.replyAddressChanged === true);
    expect(changed?.details).toEqual({
      staff: true,
      mailbox: 'imap.adiutor.test:993',
      replyAddress: 'elsewhere@adiutor.test',
      replyAddressChanged: true,
    });
    const payloads = await db
      .select({ payload: queuedJob.payload })
      .from(queuedJob)
      .where(eq(queuedJob.kind, 'incoming-mail-changed'));
    // Each email reads its change's audit event: a payload never holds an address.
    expect(payloads.map(({ payload }) => payload)).toContainEqual(
      expect.objectContaining({ auditEventId: changed?.id }),
    );
    expect(JSON.stringify(payloads)).not.toMatch(/@adiutor/);
  });

  it('names each change’s own reply address, even one switched back before the emails go', async () => {
    await saveIncomingMailSettings(ctx, admin, FORM, SETTINGS_DECIDE, tryMailbox);
    const elsewhere = { ...FORM, password: '', replyAddress: 'elsewhere@adiutor.test' };
    await saveIncomingMailSettings(ctx, admin, elsewhere, SETTINGS_DECIDE, tryMailbox);
    await saveIncomingMailSettings(
      ctx,
      admin,
      { ...FORM, password: '' },
      SETTINGS_DECIDE,
      tryMailbox,
    );

    await sendQueuedEmails(ctx);

    const toJane = sent.filter(({ to }) => to === 'jane@adiutor.test').map(({ text }) => text);
    expect(toJane).toHaveLength(3);
    expect(toJane[0]).toContain('Replies by email go to support@adiutor.test.');
    expect(toJane[1]).toContain(
      'The reply address changed too: replies by email now go to elsewhere@adiutor.test.',
    );
    expect(toJane[2]).toContain(
      'The reply address changed too: replies by email now go to support@adiutor.test.',
    );
  });

  it('compares the reply address with the one saved when it saves, not before the test', async () => {
    await saveIncomingMailSettings(ctx, admin, FORM, SETTINGS_DECIDE, tryMailbox);
    const { 'email.imap': saved } = await readSettings(db, ['email.imap']);
    /**
     * A test login during which another staff Admin saves another reply address.
     *
     * @param config - The mailbox.
     */
    const savedMeanwhile = async (config: ImapConfig) => {
      tried.push(config);
      await db.transaction(async (tx) => {
        await writeSettings(tx, {
          'email.imap': {
            ...defined(saved, 'the saved mailbox'),
            replyAddress: 'other@adiutor.test',
          },
        });
      });
    };

    await saveIncomingMailSettings(
      ctx,
      admin,
      { ...FORM, password: '' },
      SETTINGS_DECIDE,
      savedMeanwhile,
    );

    const events = await auditEvents(db, { action: 'incoming_mail_changed', fields: ['details'] });
    // Pointing replies back from the other address is a change, though the form's address didn't.
    expect(events.map(({ details }) => details?.replyAddressChanged)).toEqual([false, true]);
  });

  it('saves nothing when the test fails, and names only the kind of failure', async () => {
    failing.set(
      'imap.adiutor.test',
      Object.assign(new Error('NO [AUTHENTICATIONFAILED] for replies@adiutor.test'), {
        authenticationFailed: true,
      }),
    );

    const error = await refusal(() =>
      saveIncomingMailSettings(ctx, admin, FORM, SETTINGS_DECIDE, tryMailbox),
    );

    expect(error).toMatchObject({ code: 'invalid', key: 'errors.incomingMail.check.loginRefused' });
    expect(await storedImap()).toBeNull();
    expect(await auditEvents(db, { action: 'incoming_mail_changed' })).toEqual([]);
    expect(await queuedJobKinds(db)).toEqual([]);
  });

  it('names a refused folder as its own kind of failure', async () => {
    failing.set(
      'imap.adiutor.test',
      Object.assign(new Error('refused'), { code: 'EPROCESSEDFOLDER' }),
    );

    const error = await refusal(() =>
      saveIncomingMailSettings(ctx, admin, FORM, SETTINGS_DECIDE, tryMailbox),
    );

    expect(error).toMatchObject({ code: 'invalid', key: 'errors.incomingMail.check.folder' });
  });

  it('keeps the saved password for the same server, port, security and username only', async () => {
    await saveIncomingMailSettings(ctx, admin, FORM, SETTINGS_DECIDE, tryMailbox);

    await saveIncomingMailSettings(
      ctx,
      admin,
      { ...FORM, password: '', replyAddress: 'help@adiutor.test' },
      SETTINGS_DECIDE,
      tryMailbox,
    );
    expect(tried.at(-1)).toMatchObject({
      password: 'secret-password',
      replyAddress: 'help@adiutor.test',
    });

    /**
     * Saves with the password left empty and one field changed.
     *
     * @param changed - The changed field.
     * @returns The refusal.
     */
    const withoutPassword = (changed: Partial<typeof FORM>) =>
      refusal(() =>
        saveIncomingMailSettings(
          ctx,
          admin,
          { ...FORM, ...changed, password: '' },
          SETTINGS_DECIDE,
          tryMailbox,
        ),
      );
    const needed = { code: 'invalid', key: 'errors.incomingMail.passwordNeeded' };
    expect(await withoutPassword({ host: 'imap2.adiutor.test' })).toMatchObject(needed);
    // Another security, on the same port: a saved password is never sent without its encryption.
    expect(await withoutPassword({ security: 'none' })).toMatchObject(needed);
    expect(await withoutPassword({ port: '143' })).toMatchObject(needed);
    expect(await withoutPassword({ username: 'other@adiutor.test' })).toMatchObject(needed);
  });

  it('asks for a password when none is saved', async () => {
    const error = await refusal(() =>
      saveIncomingMailSettings(ctx, admin, { ...FORM, password: '' }, SETTINGS_DECIDE, tryMailbox),
    );

    expect(error).toMatchObject({ code: 'invalid', key: 'errors.incomingMail.passwordNeeded' });
    expect(tried).toEqual([]);
  });

  it('asks production for a secured connection, except to a server on this computer', async () => {
    const production = { NODE_ENV: 'production' };

    const error = await refusal(() =>
      saveIncomingMailSettings(ctx, admin, { ...FORM, security: 'none' }, production, tryMailbox),
    );
    expect(error).toMatchObject({
      code: 'invalid',
      key: 'errors.incomingMail.problem.tlsRequired',
    });
    expect(tried).toEqual([]);

    await saveIncomingMailSettings(
      ctx,
      admin,
      { ...FORM, host: 'localhost', port: '', security: 'none' },
      production,
      tryMailbox,
    );
    expect(await storedImap()).toMatchObject({ host: 'localhost', port: 143 });
  });

  it('is refused while the environment chooses the mailbox', async () => {
    const error = await refusal(() =>
      saveIncomingMailSettings(
        ctx,
        admin,
        FORM,
        {
          IMAP_URL: 'imaps://replies:secret@imap.adiutor.test',
          EMAIL_REPLY_ADDRESS: 'support@adiutor.test',
        },
        tryMailbox,
      ),
    );

    expect(error).toMatchObject({ code: 'conflict', key: 'errors.incomingMail.fromEnvironment' });
    expect(tried).toEqual([]);
  });

  it('needs a recent confirmation once the staff Admin has a second step', async () => {
    const unconfirmed = { ...admin, canConfirmSessions: true, mfaConfirmedUntil: null };

    const error = await refusal(() =>
      saveIncomingMailSettings(ctx, unconfirmed, FORM, SETTINGS_DECIDE, tryMailbox),
    );
    expect(error).toMatchObject({
      code: 'confirmation_required',
      key: 'errors.incomingMail.confirmationRequired',
    });
    expect(tried).toEqual([]);

    const confirmed = { ...unconfirmed, mfaConfirmedUntil: new Date(Date.now() + 60_000) };
    await saveIncomingMailSettings(ctx, confirmed, FORM, SETTINGS_DECIDE, tryMailbox);
    expect(tried).toHaveLength(1);
  });

  it('limits how many mailboxes a staff Admin tries', async () => {
    await fillRateLimitBucket(db, `imap-test:user:${admin.id}`, RATE_LIMITS.imapTestsPerUser.limit);

    const error = await refusal(() =>
      saveIncomingMailSettings(ctx, admin, FORM, SETTINGS_DECIDE, tryMailbox),
    );

    expect(error.code).toBe('rate_limited');
    expect(tried).toEqual([]);
  });

  it('refuses a form that doesn’t hold', async () => {
    await expect(
      saveIncomingMailSettings(
        ctx,
        admin,
        { ...FORM, replyAddress: 'not an address' },
        SETTINGS_DECIDE,
        tryMailbox,
      ),
    ).rejects.toBeInstanceOf(ZodError);
    await expect(
      saveIncomingMailSettings(ctx, admin, { ...FORM, username: '' }, SETTINGS_DECIDE, tryMailbox),
    ).rejects.toBeInstanceOf(ZodError);
  });

  it('tells every staff Admin, the one who saved too, and never the other staff', async () => {
    await staffActor(db, 'platform_admin', 'sam@adiutor.test');
    await staffActor(db, 'manager', 'max@adiutor.test');

    await saveIncomingMailSettings(ctx, admin, FORM, SETTINGS_DECIDE, tryMailbox);

    expect(await queuedJobKinds(db)).toEqual(['incoming-mail-changed', 'incoming-mail-changed']);
  });
});

describe('removeIncomingMailSettings', () => {
  it('removes the saved mailbox, ends every reply address, records it and tells every staff Admin', async () => {
    await saveIncomingMailSettings(ctx, admin, FORM, SETTINGS_DECIDE, tryMailbox);
    const { id: requestId } = await storeRequest(db, null);
    await createReplyAddress(db, { userId: admin.id, requestId, asNote: false });

    await removeIncomingMailSettings(ctx, admin, SETTINGS_DECIDE);

    expect(await storedImap()).toBeNull();
    // Turning it on again brings no reply address back.
    const [address] = await db
      .select({ ended: sql<boolean>`${requestReplyAddress.expiresAt} <= now()` })
      .from(requestReplyAddress);
    expect(address).toEqual({ ended: true });
    const [event] = await auditEvents(db, { action: 'incoming_mail_removed' });
    expect(event).toMatchObject({ actorUserId: admin.id, details: { staff: true } });
    expect(await queuedJobKinds(db)).toEqual(['incoming-mail-changed', 'incoming-mail-changed']);
  });

  it('does nothing when no mailbox is saved', async () => {
    await removeIncomingMailSettings(ctx, admin, SETTINGS_DECIDE);

    expect(await auditEvents(db, { action: 'incoming_mail_removed' })).toEqual([]);
    expect(await queuedJobKinds(db)).toEqual([]);
  });

  it('is refused while the environment chooses the mailbox', async () => {
    const error = await refusal(() =>
      removeIncomingMailSettings(ctx, admin, {
        IMAP_URL: 'imaps://replies:secret@imap.adiutor.test',
        EMAIL_REPLY_ADDRESS: 'support@adiutor.test',
      }),
    );

    expect(error).toMatchObject({ code: 'conflict', key: 'errors.incomingMail.fromEnvironment' });
  });
});

describe('getIncomingMailSettings', () => {
  it('shows the saved mailbox without its password', async () => {
    await saveIncomingMailSettings(ctx, admin, FORM, SETTINGS_DECIDE, tryMailbox);

    expect(await getIncomingMailSettings(ctx, admin, SETTINGS_DECIDE)).toEqual({
      mailbox: {
        source: 'settings',
        view: {
          host: 'imap.adiutor.test',
          port: 993,
          security: 'tls',
          username: 'replies@adiutor.test',
          replyAddress: 'support@adiutor.test',
          hasPassword: true,
        },
      },
      production: false,
    });
  });

  it('shows none while nothing is saved', async () => {
    expect(await getIncomingMailSettings(ctx, admin, SETTINGS_DECIDE)).toEqual({
      mailbox: { source: 'settings', view: null },
      production: false,
    });
  });

  it('shows the environment’s mailbox, never its password', async () => {
    await saveIncomingMailSettings(ctx, admin, FORM, SETTINGS_DECIDE, tryMailbox);

    const settings = await getIncomingMailSettings(ctx, admin, {
      IMAP_URL: 'imaps://replies%40adiutor.test:env-secret@imap.adiutor.test',
      EMAIL_REPLY_ADDRESS: 'help@adiutor.test',
      NODE_ENV: 'production',
    });

    expect(settings).toEqual({
      mailbox: {
        source: 'environment',
        view: {
          host: 'imap.adiutor.test',
          port: 993,
          security: 'tls',
          username: 'replies@adiutor.test',
          replyAddress: 'help@adiutor.test',
          hasPassword: true,
        },
      },
      production: true,
    });
    expect(JSON.stringify(settings)).not.toContain('env-secret');
  });

  it('says so when the environment’s address can’t be read', async () => {
    const settings = await getIncomingMailSettings(ctx, admin, {
      IMAP_URL: 'imaps://imap.adiutor.test',
      EMAIL_REPLY_ADDRESS: 'help@adiutor.test',
    });

    expect(settings.mailbox).toEqual({ source: 'environment', view: null });
  });
});

describe('activeReplyAddress', () => {
  it('is the saved mailbox’s reply address, and none once replies by email are off', async () => {
    await expect(activeReplyAddress(db, SETTINGS_DECIDE)).resolves.toBeNull();

    await saveIncomingMailSettings(ctx, admin, FORM, SETTINGS_DECIDE, tryMailbox);
    await expect(activeReplyAddress(db, SETTINGS_DECIDE)).resolves.toBe('support@adiutor.test');

    await removeIncomingMailSettings(ctx, admin, SETTINGS_DECIDE);
    await expect(activeReplyAddress(db, SETTINGS_DECIDE)).resolves.toBeNull();
  });

  it('is the environment’s while it chooses the mailbox, and none when its address can’t be read', async () => {
    await saveIncomingMailSettings(ctx, admin, FORM, SETTINGS_DECIDE, tryMailbox);

    await expect(
      activeReplyAddress(db, {
        IMAP_URL: 'imaps://replies%40adiutor.test:env-secret@imap.adiutor.test',
        EMAIL_REPLY_ADDRESS: 'help@adiutor.test',
      }),
    ).resolves.toBe('help@adiutor.test');
    await expect(
      activeReplyAddress(db, {
        IMAP_URL: 'imaps://imap.adiutor.test',
        EMAIL_REPLY_ADDRESS: 'help@adiutor.test',
      }),
    ).resolves.toBeNull();
  });
});
