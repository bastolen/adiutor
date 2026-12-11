/**
 * @file Tells the staff Admins that the mailbox emailed replies are read
 * from changed, or that replies by email were turned off: whoever controls
 * that mailbox reads every reply, so a change made with a stolen session gets
 * noticed. Every active staff Admin is told, the one who made the change too,
 * whose account it may not have been. Unlike the mail server's notice, it's
 * queued in the change's transaction (`incoming-mail-changed`) and goes out
 * through the mail server in use, which the change doesn't touch. One email
 * per staff Admin, read when it's sent: names, addresses and the language
 * aren't kept anywhere else.
 */
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';

import type { DatabaseTransaction } from '@/db';
import { user } from '@/db/schema';
import { incomingMailChangedEmail } from '@/emails/incoming-mail-changed';
import { PLATFORM_ADMIN_ROLE } from '@/lib/authz/roles';
import displayName from '@/lib/display-name';
import type { Email } from '@/lib/email';
import type { ImapConfig } from '@/lib/incoming-mail';

import { loadEmailBrand } from '../branding';
import type { ServiceContext } from '../context';
import { incomingMailChangedJob, queueJobs } from '../queue';
import recipientLocale from '../recipient-locale';

/** What one staff Admin's email is about: who changed it, and the new mailbox. */
export interface IncomingMailChange {
  /** The staff Admin to tell. */
  recipientId: string;
  /** The staff Admin who changed it. */
  byUserId: string;
  /** The new mailbox, as `host:port`, or `null` when incoming mail was turned off. */
  mailbox: string | null;
}

/**
 * A mailbox's name in an email and the audit log: its host and port, never a
 * username, password or address.
 *
 * @param config - The mailbox.
 * @param config.host - Its host.
 * @param config.port - Its port.
 * @returns E.g. `imap.adiutor.dev:993`.
 */
export function mailboxName({ host, port }: Pick<ImapConfig, 'host' | 'port'>): string {
  return `${host}:${port}`;
}

/**
 * One staff Admin's email about the change, read now: the recipient in their
 * own language, who made it by name, in the brand colours (decision 0049).
 *
 * @param ctx - Service context (the database and the app's address).
 * @param change - Who to tell, who changed it, and the new mailbox.
 * @returns The email, or `null` when the recipient is no longer an active staff Admin.
 */
export async function incomingMailChangedEmailFor(
  ctx: Pick<ServiceContext, 'db' | 'baseUrl'>,
  change: IncomingMailChange,
): Promise<Email | null> {
  const { recipientId, byUserId, mailbox } = change;
  const people = await ctx.db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      locale: user.locale,
      role: user.platformRole,
      deactivatedAt: user.deactivatedAt,
    })
    .from(user)
    .where(inArray(user.id, [recipientId, byUserId]));
  const recipient = people.find((person) => person.id === recipientId);
  const by = people.find((person) => person.id === byUserId);
  if (!recipient || recipient.role !== PLATFORM_ADMIN_ROLE || recipient.deactivatedAt !== null) {
    return null;
  }
  return incomingMailChangedEmail(recipient.email, {
    appUrl: ctx.baseUrl,
    locale: await recipientLocale(ctx, recipient.locale),
    mailbox,
    byName: by ? displayName(by) : null,
    url: `${ctx.baseUrl}/admin/settings/integrations#incoming-mail`,
    brand: await loadEmailBrand(ctx.db),
  });
}

/**
 * Queues the email to every active staff Admin, the one who made the change
 * too, in the change's transaction, so it's sent once the change has
 * committed and never for one that rolled back.
 *
 * @param tx - The change's transaction.
 * @param change - The change.
 * @param change.byUserId - The staff Admin who made it.
 * @param change.mailbox - The new mailbox, as `host:port`, or `null` when it was turned off.
 * @returns How many staff Admins are told.
 */
export async function tellStaffAdminsOfIncomingMailChange(
  tx: DatabaseTransaction,
  { byUserId, mailbox }: { byUserId: string; mailbox: string | null },
): Promise<number> {
  const recipients = await tx
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.platformRole, PLATFORM_ADMIN_ROLE), isNull(user.deactivatedAt)))
    .orderBy(asc(user.id));
  await queueJobs(
    tx,
    incomingMailChangedJob,
    recipients.map(({ id: recipientId }) => ({ recipientId, byUserId, mailbox })),
  );
  return recipients.length;
}
