/**
 * @file The Incoming mail card of Settings: the mailbox emailed replies are
 * read from and the address they go to, which staff Admins choose unless the
 * server's environment does (`IMAP_URL` with `EMAIL_REPLY_ADDRESS`). A mailbox
 * is tried before it's saved (a login that also creates the folder mails move
 * to), its password is encrypted (`sealSecret`) and never shown again, a
 * saved password only goes back to the server it was saved for, and every
 * staff Admin is told of every change (`./notice.ts`). The reply address in
 * use ({@link activeReplyAddress}) gives emails about requests theirs.
 */
import type { DatabaseOrTransaction } from '@/db';
import { needsRecentConfirmation } from '@/lib/authz/mfa';
import { env } from '@/lib/env';
import {
  type ImapConfig,
  imapFailureOf,
  imapProblems,
  imapUrlConfig,
  type ImapView,
  imapView,
} from '@/lib/incoming-mail';
import { imapFormSchema, type ImapFormInput } from '@/lib/validation';

import { assertNotSignedInAs, assertPermission, getGlobalPermissions } from '../access';
import type { Actor } from '../actor';
import { recordEvent } from '../audit';
import { endAllReplyAddresses } from '../auth/second-step-skips';
import checkBeforeSaving from '../check-before-save';
import type { ServiceContext } from '../context';
import { ServiceError } from '../errors';
import { assertRateLimit, RATE_LIMITS } from '../rate-limit';
import { openSecret, sealSecret, secretToSave } from '../sealed-secrets';
import { readSettings, writeSettings } from '../settings';
import { tryImapMailbox } from './imap-mailbox';
import { mailboxName, tellStaffAdminsOfIncomingMailChange } from './notice';

/** The server's environment, as these settings read it; the tests give their own. */
export interface IncomingMailEnvironment {
  /** The mailbox, when the environment chooses it. */
  IMAP_URL?: string;
  /** The address replies go to, which comes with `IMAP_URL`. */
  EMAIL_REPLY_ADDRESS?: string;
  /** `production` on a production server. */
  NODE_ENV?: string;
  /** A folder of `.eml` files the automated tests read replies from, instead of a mailbox. */
  EMAIL_INBOX_DIR?: string;
}

/** Tries a mailbox before it's saved (`tryImapMailbox`); the tests give their own. */
export type TryMailbox = (config: ImapConfig) => Promise<void>;

/** What the Incoming mail card shows. */
export interface IncomingMailSettings {
  /**
   * The mailbox: chosen by the server's environment (`IMAP_URL`, its view
   * `null` when the URL can't be read), which the card only shows, or by
   * Settings (`null` while there's none). Never a password.
   */
  mailbox:
    | { source: 'environment'; view: ImapView | null }
    | { source: 'settings'; view: ImapView | null };
  /** Whether Adiutor runs in production, where a connection must be secured. */
  production: boolean;
}

/**
 * A mailbox as Settings keeps it, with its password decrypted.
 *
 * @param stored - The setting.
 * @returns The mailbox, ready to read.
 */
export async function openImap(stored: ImapConfig): Promise<ImapConfig> {
  return { ...stored, password: await openSecret(stored.password) };
}

/**
 * The mailbox the environment chooses, its password decoded.
 *
 * @param environment - The server's environment.
 * @returns The mailbox, or `null` when the environment chooses none or its URL can't be read.
 */
export function environmentMailbox(environment: IncomingMailEnvironment): ImapConfig | null {
  const parsed = environment.IMAP_URL ? imapUrlConfig(environment.IMAP_URL) : null;
  if (!parsed || !environment.EMAIL_REPLY_ADDRESS) {
    return null;
  }
  return { ...parsed, replyAddress: environment.EMAIL_REPLY_ADDRESS };
}

/**
 * The reply address in use: the environment's while it chooses the mailbox,
 * else the saved mailbox's. Emails about requests get their reply addresses
 * from it, and none while it's `null` (no incoming mail set up). The saved
 * password isn't decrypted.
 *
 * @param db - Database client or transaction.
 * @param environment - The server's environment.
 * @returns The reply address, or `null` when incoming mail isn't set up.
 */
export async function activeReplyAddress(
  db: DatabaseOrTransaction,
  environment: IncomingMailEnvironment = env,
): Promise<string | null> {
  if (environment.IMAP_URL) {
    return environmentMailbox(environment)?.replyAddress ?? null;
  }
  const { 'email.imap': stored } = await readSettings(db, ['email.imap']);
  return stored?.replyAddress ?? null;
}

/**
 * Reads the Incoming mail card's settings.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param environment - The server's environment.
 * @returns What the card shows.
 */
export async function getIncomingMailSettings(
  ctx: ServiceContext,
  actor: Actor,
  environment: IncomingMailEnvironment = env,
): Promise<IncomingMailSettings> {
  assertPermission(getGlobalPermissions(actor), 'staff:manage');
  const production = environment.NODE_ENV === 'production';
  if (environment.IMAP_URL) {
    const chosen = environmentMailbox(environment);
    return {
      mailbox: { source: 'environment', view: chosen ? imapView(chosen) : null },
      production,
    };
  }
  const { 'email.imap': stored } = await readSettings(ctx.db, ['email.imap']);
  // Seen without its password, so it isn't decrypted.
  return { mailbox: { source: 'settings', view: stored ? imapView(stored) : null }, production };
}

/**
 * The mailbox to try and save from the form: the password typed, or the
 * saved one while the server, its port, its security and the user stay the
 * same (a changed place must be given it again, so it can't receive a saved
 * password, nor have it sent without the encryption it was saved for).
 *
 * @param form - The form, its empty password `undefined`.
 * @param saved - The saved mailbox, its password decrypted.
 * @returns The mailbox.
 * @throws {ServiceError} `invalid` when the password is needed.
 */
function configFrom(form: ImapFormInput, saved: ImapConfig | null): ImapConfig {
  const password = secretToSave({
    typed: form.password,
    saved: saved?.password,
    samePlace:
      saved?.host === form.host &&
      saved.port === form.port &&
      saved.security === form.security &&
      saved.username === form.username,
  });
  if (password === undefined) {
    throw new ServiceError('invalid', 'errors.incomingMail.passwordNeeded');
  }
  return {
    host: form.host,
    port: form.port,
    security: form.security,
    username: form.username,
    password,
    replyAddress: form.replyAddress,
  };
}

/**
 * Refuses a change while the environment chooses the mailbox.
 *
 * @param environment - The server's environment.
 * @throws {ServiceError} `conflict` while `IMAP_URL` is set.
 */
function assertChosenInSettings(environment: IncomingMailEnvironment): void {
  if (environment.IMAP_URL) {
    throw new ServiceError('conflict', 'errors.incomingMail.fromEnvironment');
  }
}

/**
 * Saves the mailbox emailed replies are read from, once it has been tried:
 * a login that also creates the folder mails move to. Staff Admins only,
 * with their second step from the last 15 minutes (whoever controls the
 * mailbox reads every reply, and holds the address people reply to), while
 * the environment doesn't choose one. Recorded in the audit log, without the
 * password, and told to every staff Admin, the one saving it too.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param input - The form, as sent.
 * @param environment - The server's environment.
 * @param tryMailbox - Tries the mailbox (`tryImapMailbox`).
 * @throws {ServiceError} `conflict` when the environment chooses the
 *   mailbox, `confirmation_required` without a recent confirmation,
 *   `rate_limited`, or `invalid` for settings that don't hold or a mailbox
 *   that fails its test.
 * @throws {ZodError} When the form doesn't pass its schema.
 */
export async function saveIncomingMailSettings(
  ctx: ServiceContext,
  actor: Actor,
  input: unknown,
  environment: IncomingMailEnvironment = env,
  tryMailbox: TryMailbox = tryImapMailbox,
): Promise<void> {
  assertNotSignedInAs(actor);
  assertPermission(getGlobalPermissions(actor), 'staff:manage');
  assertChosenInSettings(environment);
  if (needsRecentConfirmation(actor)) {
    throw new ServiceError('confirmation_required', 'errors.incomingMail.confirmationRequired');
  }
  const form = imapFormSchema.parse(input);
  await assertRateLimit(ctx, `imap-test:user:${actor.id}`, RATE_LIMITS.imapTestsPerUser);
  const { 'email.imap': stored } = await readSettings(ctx.db, ['email.imap']);
  const config = configFrom(form, stored ? await openImap(stored) : null);
  const [problem] = imapProblems(config, { production: environment.NODE_ENV === 'production' });
  if (problem) {
    throw new ServiceError('invalid', `errors.incomingMail.problem.${problem}`);
  }

  await checkBeforeSaving(
    'A mailbox',
    () => tryMailbox(config),
    imapFailureOf,
    (failure) => `errors.incomingMail.check.${failure}`,
  );

  const sealed: ImapConfig = { ...config, password: await sealSecret(config.password) };
  await ctx.db.transaction(async (tx) => {
    const { 'email.imap': previous } = await writeSettings(tx, { 'email.imap': sealed });
    // A new reply address points every reply somewhere else, so it's named, never passed over;
    // compared with the mailbox as it was under the lock, so a save made meanwhile counts.
    const replyAddressChanged =
      previous !== null &&
      previous.replyAddress.toLowerCase() !== config.replyAddress.toLowerCase();
    const auditEventId = await recordEvent(
      ctx,
      {
        action: 'incoming_mail_changed',
        actorUserId: actor.id,
        details: {
          staff: true,
          mailbox: mailboxName(config),
          replyAddress: config.replyAddress,
          replyAddressChanged,
        },
      },
      tx,
    );
    await tellStaffAdminsOfIncomingMailChange(tx, {
      byUserId: actor.id,
      mailbox: mailboxName(config),
      auditEventId,
    });
  });
}

/**
 * Turns replies by email off: the saved mailbox goes, so emails about
 * requests no longer get a reply address and the mailbox is no longer read.
 * Reply addresses already sent are ended with it (`endAllReplyAddresses`), so
 * turning it on again brings none back: a reply to one is refused as expired.
 * Staff Admins only,
 * while the environment doesn't choose the mailbox; nothing happens when
 * none is saved. Recorded in the audit log and told to every staff Admin.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param environment - The server's environment.
 * @throws {ServiceError} `conflict` when the environment chooses the mailbox.
 */
export async function removeIncomingMailSettings(
  ctx: ServiceContext,
  actor: Actor,
  environment: IncomingMailEnvironment = env,
): Promise<void> {
  assertNotSignedInAs(actor);
  assertPermission(getGlobalPermissions(actor), 'staff:manage');
  assertChosenInSettings(environment);
  await ctx.db.transaction(async (tx) => {
    const before = await writeSettings(tx, { 'email.imap': null });
    if (!before['email.imap']) {
      return;
    }
    await endAllReplyAddresses(tx);
    const auditEventId = await recordEvent(
      ctx,
      { action: 'incoming_mail_removed', actorUserId: actor.id, details: { staff: true } },
      tx,
    );
    await tellStaffAdminsOfIncomingMailChange(tx, {
      byUserId: actor.id,
      mailbox: null,
      auditEventId,
    });
  });
}
