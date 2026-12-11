/**
 * @file The queued email that tells a staff Admin the mailbox emailed
 * replies are read from changed or was turned off (`incoming-mail-changed`),
 * one job per staff Admin (`tellStaffAdminsOfIncomingMailChange` in
 * `src/server/incoming-mail/`). Its payload holds IDs and the new mailbox's
 * host and port only; names and addresses are read when it's sent.
 */
import { z } from 'zod';

import { IMAP_FIELD_MAX_LENGTH } from '@/lib/incoming-mail';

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
  }),
});
