/**
 * @file Tells the staff Admins that the mailbox emailed replies are read
 * from changed, or that replies by email were turned off: whoever controls
 * that mailbox reads every reply, so a change made with a stolen session gets
 * noticed. Every active staff Admin is told, the one who made the change too,
 * whose account it may not have been. Unlike the mail server's notice, it's
 * queued in the change's transaction (`incoming-mail-changed`) and goes out
 * through the mail server in use, which the change doesn't touch. One email
 * per staff Admin, read when it's sent: names, addresses and the language
 * aren't kept anywhere else. It names the address replies go to, read from
 * the change's audit event, so a change that points replies somewhere else
 * can't pass for none, and two quick changes each name their own.
 */
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';

import type { DatabaseTransaction } from '@/db';
import { auditEvent, user } from '@/db/schema';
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
  /** The change's audit event, which names the reply address and whether it changed. */
  auditEventId: string;
}

/**
 * A mailbox's name in an email and the audit log: its host and port, never a
 * username or password. The reply address is named on its own.
 *
 * @param config - The mailbox.
 * @param config.host - Its host.
 * @param config.port - Its port.
 * @returns E.g. `imap.adiutor.dev:993`.
 */
export function mailboxName({ host, port }: Pick<ImapConfig, 'host' | 'port'>): string {
  return `${host}:${port}`;
}

/** What a mailbox change's audit event says of the reply address. */
const replyAddressDetails = z.object({
  /** The address replies go to since the change. */
  replyAddress: z.string().min(1),
  /** Whether the change gave replies another address. */
  replyAddressChanged: z.boolean(),
});

/**
 * The reply address a change set, and whether it changed, from the change's
 * audit event (`incoming_mail_changed`), so the email names that change's
 * address even when another change came after it.
 *
 * @param ctx - Service context (the database).
 * @param auditEventId - The change's audit event.
 * @returns What it says, or `null` when the event is gone or names no address.
 */
async function replyAddressOfChange(
  ctx: Pick<ServiceContext, 'db'>,
  auditEventId: string,
): Promise<z.infer<typeof replyAddressDetails> | null> {
  const [event] = await ctx.db
    .select({ details: auditEvent.details })
    .from(auditEvent)
    .where(and(eq(auditEvent.id, auditEventId), eq(auditEvent.action, 'incoming_mail_changed')));
  const read = replyAddressDetails.safeParse(event?.details);
  return read.success ? read.data : null;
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
  const { recipientId, byUserId, mailbox, auditEventId } = change;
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
  const reply = mailbox === null ? null : await replyAddressOfChange(ctx, auditEventId);
  return incomingMailChangedEmail(recipient.email, {
    appUrl: ctx.baseUrl,
    locale: await recipientLocale(ctx, recipient.locale),
    mailbox,
    replyAddress: reply?.replyAddress ?? null,
    replyAddressChanged: reply?.replyAddressChanged ?? false,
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
 * @param change.auditEventId - Its audit event, which the email reads the reply address from.
 * @returns How many staff Admins are told.
 */
export async function tellStaffAdminsOfIncomingMailChange(
  tx: DatabaseTransaction,
  {
    byUserId,
    mailbox,
    auditEventId,
  }: { byUserId: string; mailbox: string | null; auditEventId: string },
): Promise<number> {
  const recipients = await tx
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.platformRole, PLATFORM_ADMIN_ROLE), isNull(user.deactivatedAt)))
    .orderBy(asc(user.id));
  await queueJobs(
    tx,
    incomingMailChangedJob,
    recipients.map(({ id: recipientId }) => ({
      recipientId,
      byUserId,
      mailbox,
      auditEventId,
    })),
  );
  return recipients.length;
}
