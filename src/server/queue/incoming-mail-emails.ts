/**
 * @file The queued emails of incoming mail: the one that tells a staff Admin
 * the mailbox emailed replies are read from changed or was turned off
 * (`incoming-mail-changed`), one job per staff Admin
 * (`tellStaffAdminsOfIncomingMailChange` in `src/server/incoming-mail/`),
 * and the one that tells someone their emailed reply wasn't added, or was
 * added without some of its files (`reply-notice`, from `takeMail`). Their
 * payloads hold IDs, the new mailbox's host and port and a reason only;
 * names, addresses and the names of files left out are read when they're
 * sent.
 */
import { z } from 'zod';

import { IMAP_FIELD_MAX_LENGTH, REPLY_REFUSALS } from '@/lib/incoming-mail';

import { defineQueuedKind } from './define';

/** The "the mailbox for replies changed" email to one staff Admin. */
export const incomingMailChangedJob = defineQueuedKind({
  name: 'incoming-mail-changed',
  // Tells the staff Admins who reads the replies, so nobody may silence it.
  pausable: false,
  payload: z.object({
    /** The staff Admin to tell. */
    recipientId: z.uuid(),
    /** The staff Admin who changed it. */
    byUserId: z.uuid(),
    /** The new mailbox, as `host:port`, or `null` when incoming mail was turned off. */
    mailbox: z
      .string()
      .min(1)
      .max(IMAP_FIELD_MAX_LENGTH + 6)
      .nullable(),
    /**
     * The change's audit event (`incoming_mail_changed` or
     * `incoming_mail_removed`), which the email reads the reply address from
     * when it's sent: a payload never holds an address.
     */
    auditEventId: z.uuid(),
  }),
});

/**
 * The "your reply wasn't added" email, or "your reply was added without some
 * files", to the person whose reply address a mail answered, at their
 * account's own address: never to whoever the mail says it's from.
 */
export const replyNoticeJob = defineQueuedKind({
  name: 'reply-notice',
  payload: z.union([
    z.object({
      /** The person whose reply address it was. */
      recipientId: z.uuid(),
      /** The request the reply was for. */
      requestId: z.uuid(),
      /** Why it wasn't added. */
      reason: z.enum(REPLY_REFUSALS),
    }),
    z.object({
      /** The person whose reply address it was. */
      recipientId: z.uuid(),
      /** The request the reply was added to. */
      requestId: z.uuid(),
      /** The mail's `incoming_mail` row, which holds the names of the files left out. */
      mailId: z.uuid(),
    }),
  ]),
});

/** What a `reply-notice` job is about. */
export type ReplyNoticePayload = z.infer<typeof replyNoticeJob.payload>;

/**
 * The "raise your mail as a request?" email (decision 0075), with the link to
 * the page that raises a held mail once its person presses its button: to
 * the held mail's person, at their account's own address, never to whoever
 * the mail says it's from. Its job makes the link when it sends the email.
 */
export const heldMailJob = defineQueuedKind({
  name: 'held-mail',
  payload: z.object({
    /** The held mail (`held_mail`). */
    heldMailId: z.uuid(),
  }),
});

/** What a `held-mail` job is about. */
export type HeldMailPayload = z.infer<typeof heldMailJob.payload>;
